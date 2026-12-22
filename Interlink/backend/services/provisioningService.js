const crypto = require("crypto");
const mysql = require("mysql2/promise");
const bcrypt = require("bcryptjs");

const { getMasterDb } = require("../config/masterDb.js");
const { runWithTenantContext } = require("../config/tenantContext.js");
const { closeTenantPool } = require("../config/tenantPoolManager.js");
const { isMasterSlugAvailable, logPlatformAudit, upsertTenantStatsCache } = require("../models/masterModel.js");
const { ALL_MODULE_KEYS, normalizeModuleKeys } = require("../config/moduleRegistry.js");
const { setOrganizationModules } = require("./moduleService.js");
const { initTenantSchema, CURRENT_SCHEMA_VERSION } = require("./tenantSchemaService.js");
const cpanelApi = require("./cpanelApiService.js");
const { encryptText } = require("../utils/encryption.js");
const { validateExternalDbTarget, normalizeSslMode } = require("../utils/remoteDbGuard.js");
const { testExternalStorage } = require("./storageService.js");
const {
    validateTenantSlug,
    generateCandidateSlug,
    buildTenantUrl
} = require("../utils/tenantSlug.js");
const db = require("../config/db.js");

const CONNECT_TIMEOUT_MS = Math.max(2000, parseInt(process.env.TENANT_DB_CONNECT_TIMEOUT_MS, 10) || 12000);
const JOB_TTL_MS = 30 * 60 * 1000;
const provisioningJobs = new Map();

function pruneOldJobs() {
    const now = Date.now();
    for (const [id, job] of provisioningJobs.entries()) {
        if (now - job.updatedAt > JOB_TTL_MS) {
            provisioningJobs.delete(id);
        }
    }
}

function getProvisioningJob(jobId) {
    pruneOldJobs();
    return provisioningJobs.get(String(jobId || "")) || null;
}

function getSslConfigForMode(mode) {
    if (mode === "required") return { rejectUnauthorized: true };
    if (mode === "tls_no_verify") return { rejectUnauthorized: false };
    return undefined;
}

async function openCheckedExternalConnection({ dbHost, dbPort = 3306, dbName, dbUser, dbPassword, dbSslMode = "auto" }) {
    const cleanDbName = String(dbName || "").trim();
    const cleanDbUser = String(dbUser || "").trim();
    if (!cleanDbName || !cleanDbUser || !dbPassword) {
        const err = new Error("External database name, username, and password are required.");
        err.statusCode = 400;
        throw err;
    }

    const { host, port } = await validateExternalDbTarget({ dbHost, dbPort });
    const requestedMode = normalizeSslMode(dbSslMode);

    const attemptConnect = async (mode) => {
        const cfg = {
            host,
            port,
            user: cleanDbUser,
            password: String(dbPassword),
            database: cleanDbName,
            dateStrings: ["DATE"],
            connectTimeout: CONNECT_TIMEOUT_MS
        };
        const ssl = getSslConfigForMode(mode);
        if (ssl) cfg.ssl = ssl;
        return mysql.createConnection(cfg);
    };

    if (requestedMode === "auto") {
        try {
            const conn = await attemptConnect("tls_no_verify");
            return { conn, host, port, dbName: cleanDbName, dbUser: cleanDbUser, resolvedSslMode: "tls_no_verify" };
        } catch (tlsErr) {
            const msg = String(tlsErr.message || "").toLowerCase();
            if (msg.includes("does not support secure connection") || msg.includes("ssl") || tlsErr.code === "HANDSHAKE_NO_SSL_SUPPORT") {
                const conn = await attemptConnect("disabled");
                return { conn, host, port, dbName: cleanDbName, dbUser: cleanDbUser, resolvedSslMode: "disabled" };
            }
            throw tlsErr;
        }
    }

    const conn = await attemptConnect(requestedMode);
    return { conn, host, port, dbName: cleanDbName, dbUser: cleanDbUser, resolvedSslMode: requestedMode };
}

async function testExternalDatabase({ dbHost, dbPort = 3306, dbName, dbUser, dbPassword, dbSslMode = "auto" }) {
    const startedAt = Date.now();
    let conn = null;
    try {
        const opened = await openCheckedExternalConnection({ dbHost, dbPort, dbName, dbUser, dbPassword, dbSslMode });
        conn = opened.conn;

        const [[verRow]] = await conn.execute("SELECT VERSION() AS version");
        const probeTable = `_il_probe_${crypto.randomBytes(4).toString("hex")}`;
        await conn.execute(`CREATE TABLE \`${probeTable}\` (id INT PRIMARY KEY)`);
        await conn.execute(`INSERT INTO \`${probeTable}\` (id) VALUES (1)`);
        await conn.execute(`SELECT id FROM \`${probeTable}\` LIMIT 1`);
        await conn.execute(`DROP TABLE \`${probeTable}\``);

        return {
            success: true,
            host: opened.host,
            port: opened.port,
            dbName: opened.dbName,
            resolvedSslMode: opened.resolvedSslMode,
            serverVersion: verRow?.version || "MySQL",
            latencyMs: Date.now() - startedAt
        };
    } catch (err) {
        const wrapped = new Error(`Remote MySQL connection failed: ${err.message}`);
        wrapped.statusCode = err.statusCode || 400;
        throw wrapped;
    } finally {
        if (conn) {
            await conn.end().catch(() => {});
        }
    }
}

function resolveProvisionDriver() {
    const explicit = String(process.env.PROVISION_DRIVER || "").trim().toLowerCase();
    if (explicit === "cpanel" || explicit === "sql") return explicit;
    if (process.env.CPANEL_HOST && process.env.CPANEL_API_TOKEN) return "cpanel";
    return "sql";
}

function getSqlAdminConnectionConfig() {
    return {
        host: process.env.DB_ADMIN_HOST || process.env.MASTER_DB_HOST || process.env.DB_HOST || "localhost",
        port: parseInt(process.env.DB_ADMIN_PORT || process.env.MASTER_DB_PORT || process.env.DB_PORT, 10) || 3306,
        user: process.env.DB_ADMIN_USER || process.env.DB_USER || "root",
        password: process.env.DB_ADMIN_PASSWORD !== undefined
            ? process.env.DB_ADMIN_PASSWORD
            : (process.env.DB_PASSWORD || "")
    };
}

async function provisionDatabaseResource(driver, tenantId, dbPassword) {
    if (driver === "cpanel") {
        const { dbName, dbUser } = cpanelApi.buildCpanelDbIdentifiers(tenantId);
        await cpanelApi.createDatabase(dbName);
        try {
            await cpanelApi.createDatabaseUser(dbUser, dbPassword);
            await cpanelApi.grantAllPrivileges(dbUser, dbName);
        } catch (err) {
            await cpanelApi.deleteDatabaseUser(dbUser).catch(() => {});
            await cpanelApi.deleteDatabase(dbName).catch(() => {});
            throw err;
        }
        return {
            dbHost: process.env.TENANT_DB_HOST || process.env.MASTER_DB_HOST || "localhost",
            dbPort: parseInt(process.env.TENANT_DB_PORT || process.env.MASTER_DB_PORT, 10) || 3306,
            dbName,
            dbUser
        };
    }

    // Local / VPS SQL provisioning driver
    const prefix = String(process.env.TENANT_DB_PREFIX || "interlink_t").replace(/[^a-z0-9_]/gi, "");
    const dbName = `${prefix}${tenantId}`;
    const dbUser = `il_u${tenantId}`.slice(0, 32);
    const adminCfg = getSqlAdminConnectionConfig();
    const adminConn = await mysql.createConnection(adminCfg);
    try {
        await adminConn.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
        await adminConn.query(`CREATE USER IF NOT EXISTS ?@'%' IDENTIFIED BY ?`, [dbUser, dbPassword]);
        await adminConn.query(`CREATE USER IF NOT EXISTS ?@'localhost' IDENTIFIED BY ?`, [dbUser, dbPassword]);
        await adminConn.query(`GRANT ALL PRIVILEGES ON \`${dbName}\`.* TO ?@'%'`, [dbUser]);
        await adminConn.query(`GRANT ALL PRIVILEGES ON \`${dbName}\`.* TO ?@'localhost'`, [dbUser]);
        await adminConn.query(`FLUSH PRIVILEGES`);
    } finally {
        await adminConn.end();
    }

    return {
        dbHost: adminCfg.host,
        dbPort: adminCfg.port,
        dbName,
        dbUser
    };
}

async function rollbackDatabaseResource(driver, dbName, dbUser) {
    if (!dbName && !dbUser) return;
    if (driver === "cpanel") {
        if (dbUser) await cpanelApi.deleteDatabaseUser(dbUser).catch(() => {});
        if (dbName) await cpanelApi.deleteDatabase(dbName).catch(() => {});
        return;
    }

    const adminConn = await mysql.createConnection(getSqlAdminConnectionConfig());
    try {
        if (dbUser) {
            await adminConn.query(`DROP USER IF EXISTS ?@'%'`, [dbUser]).catch(() => {});
            await adminConn.query(`DROP USER IF EXISTS ?@'localhost'`, [dbUser]).catch(() => {});
        }
        if (dbName) {
            await adminConn.query(`DROP DATABASE IF EXISTS \`${dbName}\``).catch(() => {});
        }
        await adminConn.query(`FLUSH PRIVILEGES`).catch(() => {});
    } finally {
        await adminConn.end();
    }
}

async function provisionMultiDbOrganization({
    orgName,
    slug,
    companyName,
    name,
    username,
    email,
    password,
    mob_no,
    status = "approved",
    modules,
    dbMode = "managed",
    externalDb = null,
    storageMode = "local",
    externalStorage = null,
    actor = null,
    ipAddress = null,
    onProgress = null
}) {
    const report = (progress, stage, detail = "") => {
        if (typeof onProgress === "function") {
            onProgress({ progress, stage, detail });
        }
    };

    report(5, "Validating organization & subdomain", slug || orgName);
    const master = getMasterDb();
    const isExternal = String(dbMode || "managed").toLowerCase() === "external";
    const driver = isExternal ? "external_mysql" : resolveProvisionDriver();

    // 1. Validate or auto-generate unique slug
    let finalSlug;
    if (slug !== undefined && String(slug).trim() !== "") {
        const slugCheck = validateTenantSlug(slug);
        if (!slugCheck.valid) {
            const err = new Error(slugCheck.error);
            err.statusCode = 400;
            throw err;
        }
        const available = await isMasterSlugAvailable(slugCheck.slug);
        if (!available) {
            const err = new Error(`Subdomain "${slugCheck.slug}" is already taken.`);
            err.statusCode = 409;
            throw err;
        }
        finalSlug = slugCheck.slug;
    } else {
        const base = generateCandidateSlug(orgName);
        let candidate = base;
        let idx = 1;
        while (!(await isMasterSlugAvailable(candidate))) {
            candidate = `${base.slice(0, 56)}-${idx++}`;
        }
        finalSlug = candidate;
    }

    const finalUsername = (username && username.trim()) ? username.trim() : email.trim().split("@")[0];
    const cleanMobNo = mob_no ? String(mob_no).trim() : null;
    if (cleanMobNo && !/^\d{10}$/.test(cleanMobNo)) {
        const err = new Error("Mobile number must be exactly 10 digits");
        err.statusCode = 400;
        throw err;
    }

    const targetStatus = ["approved", "suspended"].includes(status) ? status : "approved";
    const assignedModules = Array.isArray(modules) ? normalizeModuleKeys(modules) : [...ALL_MODULE_KEYS];

    // Preflight external MySQL database BEFORE inserting a tenant row
    let preflightExternal = null;
    if (isExternal) {
        if (!externalDb || typeof externalDb !== "object") {
            const err = new Error("External MySQL configuration is required.");
            err.statusCode = 400;
            throw err;
        }
        report(12, "Connecting to remote cPanel MySQL", `${externalDb.dbHost}:${externalDb.dbPort || 3306}`);
        preflightExternal = await testExternalDatabase({
            dbHost: externalDb.dbHost,
            dbPort: externalDb.dbPort || 3306,
            dbName: externalDb.dbName,
            dbUser: externalDb.dbUser,
            dbPassword: externalDb.dbPassword,
            dbSslMode: externalDb.dbSslMode || "auto"
        });
    } else {
        report(12, "Creating database & user on server", finalSlug);
    }

    const isExternalStorage = String(storageMode || "local").toLowerCase() === "cpanel_php";
    let preflightStorage = null;
    if (isExternalStorage) {
        if (!externalStorage || typeof externalStorage !== "object") {
            const err = new Error("External cPanel storage configuration is required.");
            err.statusCode = 400;
            throw err;
        }
        report(15, "Verifying external cPanel storage bridge", externalStorage.endpointUrl || "");
        preflightStorage = await testExternalStorage({
            endpointUrl: externalStorage.endpointUrl,
            secret: externalStorage.secret
        });
    }

    // 2. Insert provisioning placeholder in master DB
    const [insRes] = await master.execute(
        `INSERT INTO tenants (name, slug, status, contact_email, deployment_type)
         VALUES (?, ?, 'provisioning', ?, ?)`,
        [orgName.trim(), finalSlug, email.trim(), isExternal ? "external_mysql" : "cloud"]
    );
    const tenantId = insRes.insertId;

    const dbPassword = isExternal ? String(externalDb.dbPassword) : crypto.randomBytes(18).toString("base64url");
    let dbMeta = null;
    let tempPool = null;

    try {
        // 3. Provision managed DB/user OR bind validated external MySQL details
        if (isExternal) {
            dbMeta = {
                dbHost: preflightExternal.host,
                dbPort: preflightExternal.port,
                dbName: preflightExternal.dbName,
                dbUser: String(externalDb.dbUser).trim(),
                dbSslMode: preflightExternal.resolvedSslMode || "disabled"
            };
        } else {
            dbMeta = await provisionDatabaseResource(driver, tenantId, dbPassword);
            dbMeta.dbSslMode = "disabled";
        }

        report(20, "Opening database pool & disabling FK checks", dbMeta.dbName);

        // 4. Open pool to target DB, create all tables, seed org/company/admin
        const tempPoolConfig = {
            host: dbMeta.dbHost,
            port: dbMeta.dbPort,
            user: dbMeta.dbUser,
            password: dbPassword,
            database: dbMeta.dbName,
            dateStrings: ["DATE"],
            waitForConnections: true,
            connectionLimit: 6,
            queueLimit: 0,
            connectTimeout: CONNECT_TIMEOUT_MS,
            enableKeepAlive: true
        };
        const sslOpt = getSslConfigForMode(dbMeta.dbSslMode);
        if (sslOpt) tempPoolConfig.ssl = sslOpt;
        tempPool = mysql.createPool(tempPoolConfig);
        tempPool.on("connection", (conn) => {
            conn.query("SET SESSION FOREIGN_KEY_CHECKS = 0");
        });

        const tempTenant = {
            id: tenantId,
            name: orgName.trim(),
            slug: finalSlug,
            status: targetStatus
        };

        const compName = (companyName && companyName.trim()) ? companyName.trim() : `${orgName.trim()} Main`;
        const hashedPassword = await bcrypt.hash(password, 10);

        let schemaVerification = { tableCount: 0, verified: false };
        await runWithTenantContext({ tenant: tempTenant, pool: tempPool }, async () => {
            schemaVerification = await initTenantSchema({
                parallel: true,
                onProgress: ({ completed, total, label }) => {
                    const mappedPct = 20 + Math.round((completed / Math.max(1, total)) * 66);
                    report(mappedPct, `Creating workspace tables (${completed}/${total})`, label);
                }
            });

            report(90, "Seeding organization, company & admin account", finalUsername);

            await db.execute(
                `INSERT INTO organizations (id, name, slug, email, status)
                 VALUES (?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE name = VALUES(name), slug = VALUES(slug), email = VALUES(email), status = VALUES(status)`,
                [tenantId, orgName.trim(), finalSlug, email.trim(), targetStatus]
            );

            const [compRes] = await db.execute(
                "INSERT INTO companies (organization_id, name, email, phone) VALUES (?, ?, ?, ?)",
                [tenantId, compName, email.trim(), cleanMobNo]
            );
            const companyId = compRes.insertId;

            const [userRes] = await db.execute(
                `INSERT INTO users (
                    name, username, email, password, role,
                    organization_id, company_id,
                    mob_no, device_verification_required, active
                ) VALUES (?, ?, ?, ?, 'admin', ?, ?, ?, 0, 1)`,
                [name.trim(), finalUsername, email.trim(), hashedPassword, tenantId, companyId, cleanMobNo]
            );

            await db.execute(
                "INSERT IGNORE INTO user_companies (user_id, company_id) VALUES (?, ?)",
                [userRes.insertId, companyId]
            );
        });

        await tempPool.end();
        tempPool = null;

        report(96, "Saving encrypted tenant configuration & modules", `${schemaVerification.tableCount} tables verified`);

        // 5. Persist encrypted DB credentials, storage config, modules, stats cache, and activate tenant
        await master.execute(
            `UPDATE tenants
             SET db_host = ?, db_port = ?, db_name = ?, db_user = ?, db_pass_encrypted = ?,
                 db_ssl_mode = ?, storage_mode = ?, storage_endpoint_url = ?,
                 storage_secret_encrypted = ?, storage_base_path = ?,
                 schema_version = ?, status = ?, last_error = NULL
             WHERE id = ?`,
            [
                dbMeta.dbHost,
                dbMeta.dbPort,
                dbMeta.dbName,
                dbMeta.dbUser,
                encryptText(dbPassword),
                dbMeta.dbSslMode || "disabled",
                isExternalStorage ? "cpanel_php" : "local",
                isExternalStorage ? preflightStorage.endpointUrl : null,
                isExternalStorage ? encryptText(String(externalStorage.secret).trim()) : null,
                isExternalStorage && externalStorage.storageRoot ? String(externalStorage.storageRoot).trim().slice(0, 255) : null,
                CURRENT_SCHEMA_VERSION,
                targetStatus,
                tenantId
            ]
        );

        await setOrganizationModules(tenantId, assignedModules);
        await upsertTenantStatsCache(tenantId, {
            companies_count: 1,
            users_count: 1,
            projects_count: 0,
            primary_company_name: compName,
            admin_name: name.trim(),
            admin_username: finalUsername,
            admin_email: email.trim(),
            admin_phone: cleanMobNo,
            admin_active: 1
        });

        const tenantUrl = buildTenantUrl(finalSlug);

        await logPlatformAudit({
            actorId: actor?.id || null,
            actorName: actor?.name || actor?.username || "Developer",
            action: "TENANT_PROVISIONED",
            targetTenantId: tenantId,
            details: { orgName: orgName.trim(), slug: finalSlug, dbName: dbMeta.dbName, driver, status: targetStatus },
            ipAddress
        });

        report(100, "Workspace provisioned!", `${schemaVerification.tableCount} tables ready`);

        return {
            tableCount: schemaVerification.tableCount,
            organization: {
                id: tenantId,
                name: orgName.trim(),
                slug: finalSlug,
                tenant_url: tenantUrl,
                email: email.trim(),
                status: targetStatus,
                deployment_type: isExternal ? "external_mysql" : "cloud",
                db_host: dbMeta.dbHost,
                db_port: dbMeta.dbPort,
                db_name: dbMeta.dbName,
                db_ssl_mode: dbMeta.dbSslMode || "disabled",
                storage_mode: isExternalStorage ? "cpanel_php" : "local",
                storage_endpoint_url: isExternalStorage ? preflightStorage.endpointUrl : null,
                schema_version: CURRENT_SCHEMA_VERSION,
                primary_company_name: compName,
                companies_count: 1,
                users_count: 1,
                admin_name: name.trim(),
                admin_username: finalUsername,
                admin_email: email.trim(),
                admin_phone: cleanMobNo,
                admin_active: 1,
                enabled_modules: assignedModules,
                enabled_modules_count: assignedModules.length,
                total_modules_count: ALL_MODULE_KEYS.length,
                created_at: new Date()
            },
            credentials: {
                orgName: orgName.trim(),
                slug: finalSlug,
                tenantUrl,
                adminName: name.trim(),
                email: email.trim(),
                username: finalUsername,
                password,
                status: targetStatus,
                modules: assignedModules
            }
        };
    } catch (err) {
        if (tempPool) {
            await tempPool.end().catch(() => {});
        }
        await closeTenantPool(tenantId).catch(() => {});
        if (dbMeta && !isExternal) {
            await rollbackDatabaseResource(driver, dbMeta.dbName, dbMeta.dbUser).catch(() => {});
        }
        await master.execute(
            "UPDATE tenants SET status = 'failed', last_error = ? WHERE id = ?",
            [String(err.message || "Provisioning failed").slice(0, 1000), tenantId]
        ).catch(() => {});

        await logPlatformAudit({
            actorId: actor?.id || null,
            actorName: actor?.name || actor?.username || "Developer",
            action: "TENANT_PROVISION_FAILED",
            targetTenantId: tenantId,
            details: { orgName: orgName.trim(), slug: finalSlug, error: err.message },
            ipAddress
        });

        throw err;
    }
}

function startProvisioningJob(params) {
    pruneOldJobs();
    const jobId = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString("hex");
    const job = {
        jobId,
        status: "running",
        progress: 2,
        stage: "Starting workspace provisioning...",
        detail: params.orgName || "",
        startedAt: Date.now(),
        updatedAt: Date.now(),
        result: null,
        error: null
    };
    provisioningJobs.set(jobId, job);

    (async () => {
        try {
            const result = await provisionMultiDbOrganization({
                ...params,
                onProgress: ({ progress, stage, detail }) => {
                    const current = provisioningJobs.get(jobId);
                    if (!current) return;
                    current.progress = Math.max(current.progress, Math.min(99, Number(progress) || 0));
                    current.stage = stage || current.stage;
                    current.detail = detail || "";
                    current.updatedAt = Date.now();
                }
            });
            const current = provisioningJobs.get(jobId);
            if (current) {
                current.status = "completed";
                current.progress = 100;
                current.stage = "Provisioning complete!";
                current.detail = `${result.tableCount || 0} tables verified`;
                current.result = result;
                current.updatedAt = Date.now();
            }
        } catch (err) {
            const current = provisioningJobs.get(jobId);
            if (current) {
                current.status = "failed";
                current.stage = "Provisioning failed";
                current.error = err.message || "Failed to provision organization";
                current.updatedAt = Date.now();
            }
        }
    })();

    return job;
}

module.exports = {
    provisionMultiDbOrganization,
    startProvisioningJob,
    getProvisioningJob,
    testExternalDatabase,
    resolveProvisionDriver
};
