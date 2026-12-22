const fs = require("fs");
const path = require("path");
const { getMasterDb, isMultiTenantDbEnabled } = require("../config/masterDb.js");
const { getActiveMasterTenants } = require("../models/masterModel.js");
const { runWithTenant } = require("../config/tenantPoolManager.js");
const { initTenantSchema, CURRENT_SCHEMA_VERSION } = require("./tenantSchemaService.js");
const db = require("../config/db.js");

const MIGRATIONS_DIR = path.resolve(__dirname, "..", "migrations");

function loadMigrationFiles() {
    if (!fs.existsSync(MIGRATIONS_DIR)) {
        return [];
    }
    return fs
        .readdirSync(MIGRATIONS_DIR)
        .filter((f) => f.endsWith(".js") && !f.startsWith("_"))
        .sort();
}

async function runMigrationsForTenant(tenant) {
    const master = getMasterDb();
    const files = loadMigrationFiles();

    return runWithTenant(tenant, async () => {
        await db.execute(`
            CREATE TABLE IF NOT EXISTS _migrations (
                id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(150) NOT NULL UNIQUE,
                applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        const [appliedRows] = await db.execute("SELECT name FROM _migrations");
        const appliedSet = new Set(appliedRows.map((r) => r.name));

        let appliedCount = 0;
        for (const file of files) {
            if (appliedSet.has(file)) continue;
            const mod = require(path.join(MIGRATIONS_DIR, file));
            if (typeof mod?.up === "function") {
                await mod.up(db, tenant);
            }
            await db.execute("INSERT IGNORE INTO _migrations (name) VALUES (?)", [file]);
            await master.execute(
                `INSERT INTO tenant_migrations (tenant_id, migration_name, status, error_message)
                 VALUES (?, ?, 'applied', NULL)
                 ON DUPLICATE KEY UPDATE status = 'applied', error_message = NULL, applied_at = CURRENT_TIMESTAMP`,
                [tenant.id, file]
            );
            appliedCount += 1;
        }

        await master.execute(
            "UPDATE tenants SET schema_version = ? WHERE id = ?",
            [CURRENT_SCHEMA_VERSION, tenant.id]
        );
        return { tenantId: tenant.id, slug: tenant.slug, appliedCount };
    });
}

async function migrateAllTenants({ concurrency = 3, ensureBaseSchema = false } = {}) {
    if (!isMultiTenantDbEnabled()) {
        return { skipped: true, results: [] };
    }

    const tenants = await getActiveMasterTenants();
    const master = getMasterDb();
    const results = [];

    for (let i = 0; i < tenants.length; i += concurrency) {
        const batch = tenants.slice(i, i + concurrency);
        const batchRes = await Promise.all(
            batch.map(async (tenant) => {
                try {
                    if (ensureBaseSchema && tenant.schema_version !== CURRENT_SCHEMA_VERSION) {
                        await runWithTenant(tenant, initTenantSchema);
                    }
                    const res = await runMigrationsForTenant(tenant);
                    return { ...res, success: true };
                } catch (err) {
                    console.error(`[TenantMigration] Failed for tenant ${tenant.slug} (#${tenant.id}):`, err.message);
                    try {
                        await master.execute(
                            `INSERT INTO tenant_migrations (tenant_id, migration_name, status, error_message)
                             VALUES (?, ?, 'failed', ?)
                             ON DUPLICATE KEY UPDATE status = 'failed', error_message = VALUES(error_message), applied_at = CURRENT_TIMESTAMP`,
                            [tenant.id, `schema_${CURRENT_SCHEMA_VERSION}`, err.message]
                        );
                    } catch (_) {}
                    return { tenantId: tenant.id, slug: tenant.slug, success: false, error: err.message };
                }
            })
        );
        results.push(...batchRes);
    }

    return { skipped: false, results };
}

module.exports = {
    runMigrationsForTenant,
    migrateAllTenants,
    loadMigrationFiles,
    CURRENT_SCHEMA_VERSION
};
