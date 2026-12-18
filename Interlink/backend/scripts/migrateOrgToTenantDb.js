/**
 * Migrate one organization's data from the legacy single DB into its own dedicated tenant DB.
 *
 * Usage:
 *   node backend/scripts/migrateOrgToTenantDb.js --org=2 [--dry-run] [--verify]
 */
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const mysql = require("mysql2/promise");

const db = require("../config/db.js");
const { getLegacyPool } = require("../config/db.js");
const { getMasterDb, isMultiTenantDbEnabled } = require("../config/masterDb.js");
const { runWithTenantContext } = require("../config/tenantContext.js");
const { initTenantSchema, CURRENT_SCHEMA_VERSION } = require("../services/tenantSchemaService.js");
const { resolveProvisionDriver } = require("../services/provisioningService.js");
const cpanelApi = require("../services/cpanelApiService.js");
const { encryptText, decryptText } = require("../utils/encryption.js");
const { uploadDir, getTenantUploadDir } = require("../config/uploadConfig.js");

const args = process.argv.slice(2);
const DRY_RUN = args.includes("--dry-run");
const VERIFY_ONLY = args.includes("--verify");
const orgArg = args.find((a) => a.startsWith("--org="));
const ORG_ID = orgArg ? parseInt(orgArg.split("=")[1], 10) : null;

async function ensureProvisionedTargetDb(tenant) {
    const master = getMasterDb();
    if (tenant.db_name && tenant.db_user) {
        return {
            dbHost: tenant.db_host || "localhost",
            dbPort: tenant.db_port || 3306,
            dbName: tenant.db_name,
            dbUser: tenant.db_user,
            dbPass: decryptText(tenant.db_pass_encrypted)
        };
    }

    const driver = resolveProvisionDriver();
    const dbPass = crypto.randomBytes(18).toString("base64url");
    let dbHost = process.env.DB_ADMIN_HOST || process.env.MASTER_DB_HOST || "localhost";
    let dbPort = parseInt(process.env.DB_ADMIN_PORT || process.env.MASTER_DB_PORT || "3306", 10);
    let dbName;
    let dbUser;

    if (driver === "cpanel") {
        ({ dbName, dbUser } = cpanelApi.buildCpanelDbIdentifiers(tenant.id));
        await cpanelApi.createDatabase(dbName);
        await cpanelApi.createDatabaseUser(dbUser, dbPass);
        await cpanelApi.grantAllPrivileges(dbUser, dbName);
    } else {
        const prefix = String(process.env.TENANT_DB_PREFIX || "interlink_t").replace(/[^a-z0-9_]/gi, "");
        dbName = `${prefix}${tenant.id}`;
        dbUser = `il_u${tenant.id}`.slice(0, 32);
        const adminConn = await mysql.createConnection({
            host: dbHost,
            port: dbPort,
            user: process.env.DB_ADMIN_USER || process.env.DB_USER || "root",
            password: process.env.DB_ADMIN_PASSWORD !== undefined ? process.env.DB_ADMIN_PASSWORD : (process.env.DB_PASSWORD || "")
        });
        try {
            await adminConn.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
            await adminConn.query(`CREATE USER IF NOT EXISTS ?@'%' IDENTIFIED BY ?`, [dbUser, dbPass]);
            await adminConn.query(`CREATE USER IF NOT EXISTS ?@'localhost' IDENTIFIED BY ?`, [dbUser, dbPass]);
            await adminConn.query(`GRANT ALL PRIVILEGES ON \`${dbName}\`.* TO ?@'%'`, [dbUser]);
            await adminConn.query(`GRANT ALL PRIVILEGES ON \`${dbName}\`.* TO ?@'localhost'`, [dbUser]);
            await adminConn.query(`FLUSH PRIVILEGES`);
        } finally {
            await adminConn.end();
        }
    }

    await master.execute(
        `UPDATE tenants
         SET db_host = ?, db_port = ?, db_name = ?, db_user = ?, db_pass_encrypted = ?, schema_version = ?
         WHERE id = ?`,
        [dbHost, dbPort, dbName, dbUser, encryptText(dbPass), CURRENT_SCHEMA_VERSION, tenant.id]
    );

    return { dbHost, dbPort, dbName, dbUser, dbPass };
}

async function main() {
    if (!ORG_ID || isNaN(ORG_ID)) {
        console.error("Usage: node backend/scripts/migrateOrgToTenantDb.js --org=<id> [--dry-run] [--verify]");
        process.exit(1);
    }
    if (!isMultiTenantDbEnabled()) {
        console.error("Error: Set MASTER_DB_NAME before running this script.");
        process.exit(1);
    }

    const legacy = getLegacyPool();
    const master = getMasterDb();

    const [tRows] = await master.execute("SELECT * FROM tenants WHERE id = ? LIMIT 1", [ORG_ID]);
    if (tRows.length === 0) {
        console.error(`Tenant #${ORG_ID} not found in master.tenants. Run seedMasterFromLegacy.js first.`);
        process.exit(1);
    }
    const tenant = tRows[0];

    // Collect org companies and org users so child tables without organization_id can be scoped accurately
    const [compRows] = await legacy.execute("SELECT id FROM companies WHERE organization_id = ?", [ORG_ID]);
    const companyIds = compRows.map((r) => r.id);
    const [userRows] = await legacy.execute(
        "SELECT id FROM users WHERE organization_id = ? AND LOWER(role) NOT IN ('super_admin', 'super admin', 'developer')",
        [ORG_ID]
    );
    const userIds = userRows.map((r) => r.id);

    console.log(`[MigrateOrg] Tenant #${ORG_ID} (${tenant.slug}): ${companyIds.length} companies, ${userIds.length} users, dryRun=${DRY_RUN}`);

    const [tableRows] = await legacy.execute(
        `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'
         ORDER BY TABLE_NAME ASC`
    );

    const SKIP_TABLES = new Set([
        "organization_modules",
        "socket_cluster_events",
        "socket_user_presence",
        "_migrations"
    ]);

    const tableFilters = [];
    for (const { TABLE_NAME: tbl } of tableRows) {
        if (SKIP_TABLES.has(tbl)) continue;
        const [cols] = await legacy.execute(
            `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
            [tbl]
        );
        const colNames = cols.map((c) => c.COLUMN_NAME);

        let whereSql = null;
        let whereParams = [];
        if (tbl === "organizations") {
            whereSql = "id = ?";
            whereParams = [ORG_ID];
        } else if (colNames.includes("organization_id")) {
            whereSql = "organization_id = ?";
            whereParams = [ORG_ID];
        } else if (colNames.includes("company_id") && companyIds.length > 0) {
            whereSql = `company_id IN (${companyIds.map(() => "?").join(",")})`;
            whereParams = [...companyIds];
        } else if (colNames.includes("user_id") && userIds.length > 0) {
            whereSql = `user_id IN (${userIds.map(() => "?").join(",")})`;
            whereParams = [...userIds];
        }

        if (whereSql) {
            const [[cntRow]] = await legacy.execute(`SELECT COUNT(*) AS cnt FROM \`${tbl}\` WHERE ${whereSql}`, whereParams);
            tableFilters.push({ table: tbl, colNames, whereSql, whereParams, sourceCount: Number(cntRow?.cnt || 0) });
        }
    }

    if (DRY_RUN) {
        console.log("[MigrateOrg] Dry-run row counts to copy:");
        tableFilters.filter((t) => t.sourceCount > 0).forEach((t) => {
            console.log(`  - ${t.table}: ${t.sourceCount} row(s)`);
        });
        process.exit(0);
    }

    const targetCfg = await ensureProvisionedTargetDb(tenant);
    const targetPool = mysql.createPool({
        host: targetCfg.dbHost,
        port: targetCfg.dbPort,
        user: targetCfg.dbUser,
        password: targetCfg.dbPass,
        database: targetCfg.dbName,
        dateStrings: ["DATE"],
        waitForConnections: true,
        connectionLimit: 4
    });

    try {
        if (!VERIFY_ONLY) {
            await runWithTenantContext({ tenant, pool: targetPool }, initTenantSchema);

            await targetPool.execute("SET FOREIGN_KEY_CHECKS = 0");
            for (const item of tableFilters) {
                if (item.sourceCount === 0) continue;

                // Intersect with actual columns present on target table so schema deltas never fail INSERT
                const [targetCols] = await targetPool.execute(
                    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
                     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
                    [item.table]
                );
                const targetColSet = new Set(targetCols.map((c) => c.COLUMN_NAME));
                const sharedCols = item.colNames.filter((c) => targetColSet.has(c));
                if (sharedCols.length === 0) continue;

                const selectColsSql = sharedCols.map((c) => `\`${c}\``).join(", ");
                const [rows] = await legacy.query(
                    `SELECT ${selectColsSql} FROM \`${item.table}\` WHERE ${item.whereSql}`,
                    item.whereParams
                );
                if (rows.length === 0) continue;

                const colsSql = sharedCols.map((c) => `\`${c}\``).join(", ");
                const placeholders = `(${sharedCols.map(() => "?").join(", ")})`;
                const BATCH = 200;
                for (let i = 0; i < rows.length; i += BATCH) {
                    const chunk = rows.slice(i, i + BATCH);
                    const flatParams = [];
                    chunk.forEach((r) => {
                        sharedCols.forEach((c) => flatParams.push(r[c]));
                    });
                    await targetPool.query(
                        `INSERT IGNORE INTO \`${item.table}\` (${colsSql}) VALUES ${chunk.map(() => placeholders).join(", ")}`,
                        flatParams
                    );
                }
                console.log(`  [Copied] ${item.table}: ${rows.length} row(s)`);
            }
            await targetPool.execute("SET FOREIGN_KEY_CHECKS = 1");

            // Copy org logo to tenant upload folder if it exists in root uploadDir
            if (tenant.logo_url && tenant.logo_url.startsWith("/uploads/")) {
                const fname = path.basename(tenant.logo_url);
                const srcFile = path.join(uploadDir, fname);
                if (fs.existsSync(srcFile)) {
                    const destFile = path.join(getTenantUploadDir(ORG_ID), fname);
                    if (!fs.existsSync(destFile)) {
                        fs.copyFileSync(srcFile, destFile);
                    }
                }
            }
        }

        // Verify counts
        let mismatches = 0;
        for (const item of tableFilters) {
            if (item.sourceCount === 0) continue;
            const [[destRow]] = await targetPool.execute(`SELECT COUNT(*) AS cnt FROM \`${item.table}\``);
            const destCount = Number(destRow?.cnt || 0);
            if (destCount < item.sourceCount) {
                console.warn(`  [Mismatch] ${item.table}: legacy=${item.sourceCount}, target=${destCount}`);
                mismatches += 1;
            }
        }

        console.log(`[MigrateOrg] Verification complete. Mismatches: ${mismatches}`);
    } finally {
        await targetPool.end();
    }

    process.exit(0);
}

main().catch((err) => {
    console.error("[MigrateOrg] Fatal error:", err);
    process.exit(1);
});
