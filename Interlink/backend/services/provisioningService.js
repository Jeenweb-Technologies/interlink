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
const {
    validateTenantSlug,
    generateCandidateSlug,
    buildTenantUrl
} = require("../utils/tenantSlug.js");
const db = require("../config/db.js");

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
    actor = null,
    ipAddress = null
}) {
    const master = getMasterDb();
    const driver = resolveProvisionDriver();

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

    // 2. Insert provisioning placeholder in master DB
    const [insRes] = await master.execute(
        `INSERT INTO tenants (name, slug, status, contact_email, deployment_type)
         VALUES (?, ?, 'provisioning', ?, 'cloud')`,
        [orgName.trim(), finalSlug, email.trim()]
    );
    const tenantId = insRes.insertId;

    const dbPassword = crypto.randomBytes(18).toString("base64url");
    let dbMeta = null;
    let tempPool = null;

    try {
        // 3. Create physical MySQL DB + user
        dbMeta = await provisionDatabaseResource(driver, tenantId, dbPassword);

        // 4. Open pool to new DB, create all tables, seed org/company/admin
        tempPool = mysql.createPool({
            host: dbMeta.dbHost,
            port: dbMeta.dbPort,
            user: dbMeta.dbUser,
            password: dbPassword,
            database: dbMeta.dbName,
            dateStrings: ["DATE"],
            waitForConnections: true,
            connectionLimit: 4,
            queueLimit: 0
        });

        const tempTenant = {
            id: tenantId,
            name: orgName.trim(),
            slug: finalSlug,
            status: targetStatus
        };

        const compName = (companyName && companyName.trim()) ? companyName.trim() : `${orgName.trim()} Main`;
        const hashedPassword = await bcrypt.hash(password, 10);

        await runWithTenantContext({ tenant: tempTenant, pool: tempPool }, async () => {
            await initTenantSchema();

            await db.execute(
                "INSERT INTO organizations (id, name, slug, email, status) VALUES (?, ?, ?, ?, ?)",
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

        // 5. Persist encrypted DB credentials, modules, stats cache, and activate tenant
        await master.execute(
            `UPDATE tenants
             SET db_host = ?, db_port = ?, db_name = ?, db_user = ?, db_pass_encrypted = ?,
                 schema_version = ?, status = ?, last_error = NULL
             WHERE id = ?`,
            [
                dbMeta.dbHost,
                dbMeta.dbPort,
                dbMeta.dbName,
                dbMeta.dbUser,
                encryptText(dbPassword),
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

        return {
            organization: {
                id: tenantId,
                name: orgName.trim(),
                slug: finalSlug,
                tenant_url: tenantUrl,
                email: email.trim(),
                status: targetStatus,
                db_name: dbMeta.dbName,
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
        if (dbMeta) {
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

module.exports = {
    provisionMultiDbOrganization,
    resolveProvisionDriver
};
