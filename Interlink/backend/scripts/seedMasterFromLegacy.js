/**
 * Seed the Master Control Plane DB (interlink_master) from the legacy single database.
 *
 * Usage:
 *   node backend/scripts/seedMasterFromLegacy.js [--dry-run] [--bind-legacy-org=1]
 */
require("dotenv").config();
const { getLegacyPool } = require("../config/db.js");
const { getMasterDb, isMultiTenantDbEnabled } = require("../config/masterDb.js");
const { initMasterTables, upsertTenantStatsCache } = require("../models/masterModel.js");
const { generateCandidateSlug } = require("../utils/tenantSlug.js");
const { encryptText } = require("../utils/encryption.js");
const { CURRENT_SCHEMA_VERSION } = require("../services/tenantSchemaService.js");

const args = process.argv.slice(2);
const DRY_RUN = args.includes("--dry-run");
const bindArg = args.find((a) => a.startsWith("--bind-legacy-org="));
const BIND_LEGACY_ORG_ID = bindArg ? parseInt(bindArg.split("=")[1], 10) : null;

async function main() {
    if (!isMultiTenantDbEnabled()) {
        console.error("Error: Set MASTER_DB_NAME (and MASTER_DB_* env vars) before running this script.");
        process.exit(1);
    }

    const legacy = getLegacyPool();
    const master = getMasterDb();

    console.log(`[SeedMaster] Mode: ${DRY_RUN ? "DRY RUN" : "LIVE"}`);
    if (!DRY_RUN) {
        await initMasterTables();
    }

    // 1. Copy organizations -> master.tenants
    const [orgs] = await legacy.execute("SELECT * FROM organizations ORDER BY id ASC");
    const usedSlugs = new Set();

    for (const org of orgs) {
        let slug = org.slug && String(org.slug).trim() ? String(org.slug).trim().toLowerCase() : null;
        if (!slug) {
            slug = org.id === 1 && String(org.name || "").toLowerCase().includes("default")
                ? "default"
                : generateCandidateSlug(org.name, org.id);
        }
        while (usedSlugs.has(slug)) {
            slug = `${slug.slice(0, 52)}-${org.id}`;
        }
        usedSlugs.add(slug);

        const bindLegacy = BIND_LEGACY_ORG_ID && Number(org.id) === BIND_LEGACY_ORG_ID;
        const dbHost = bindLegacy ? (process.env.DB_HOST || "localhost") : null;
        const dbPort = bindLegacy ? (parseInt(process.env.DB_PORT, 10) || 3306) : 3306;
        const dbName = bindLegacy ? process.env.DB_NAME : null;
        const dbUser = bindLegacy ? process.env.DB_USER : null;
        const dbPassEnc = bindLegacy ? encryptText(process.env.DB_PASSWORD || "") : null;

        console.log(` - Org #${org.id} "${org.name}" -> slug="${slug}", status="${org.status || "approved"}"${bindLegacy ? ` [bound to legacy DB ${dbName}]` : ""}`);

        if (!DRY_RUN) {
            await master.execute(
                `INSERT INTO tenants (
                    id, name, slug, status, deployment_type,
                    db_host, db_port, db_name, db_user, db_pass_encrypted,
                    schema_version, contact_email, logo_url, theme_config
                 ) VALUES (?, ?, ?, ?, 'cloud', ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                    name = VALUES(name),
                    slug = VALUES(slug),
                    status = VALUES(status),
                    contact_email = VALUES(contact_email),
                    logo_url = VALUES(logo_url),
                    theme_config = VALUES(theme_config),
                    db_host = COALESCE(VALUES(db_host), db_host),
                    db_name = COALESCE(VALUES(db_name), db_name),
                    db_user = COALESCE(VALUES(db_user), db_user),
                    db_pass_encrypted = COALESCE(VALUES(db_pass_encrypted), db_pass_encrypted)`,
                [
                    org.id,
                    org.name,
                    slug,
                    org.status || "approved",
                    dbHost || "localhost",
                    dbPort,
                    dbName,
                    dbUser,
                    dbPassEnc,
                    bindLegacy ? CURRENT_SCHEMA_VERSION : null,
                    org.email || null,
                    org.logo_url || null,
                    typeof org.theme_config === "object" && org.theme_config !== null
                        ? JSON.stringify(org.theme_config)
                        : (org.theme_config || null)
                ]
            );
        }
    }

    // 2. Copy organization_modules -> master.tenant_modules
    try {
        const [mods] = await legacy.execute("SELECT organization_id, module_key, is_enabled FROM organization_modules");
        console.log(` - Copying ${mods.length} organization_modules rows...`);
        if (!DRY_RUN) {
            for (const m of mods) {
                await master.execute(
                    `INSERT INTO tenant_modules (tenant_id, module_key, is_enabled)
                     VALUES (?, ?, ?)
                     ON DUPLICATE KEY UPDATE is_enabled = VALUES(is_enabled)`,
                    [m.organization_id, m.module_key, m.is_enabled ? 1 : 0]
                );
            }
        }
    } catch (err) {
        console.warn(" - Skipping organization_modules:", err.message);
    }

    // 3. Copy super_admin / developer accounts -> master.platform_users
    const [devs] = await legacy.execute(
        "SELECT id, name, username, email, password, role, active FROM users WHERE LOWER(role) IN ('super_admin', 'super admin', 'developer')"
    );
    console.log(` - Copying ${devs.length} platform developer accounts...`);
    if (!DRY_RUN) {
        for (const d of devs) {
            await master.execute(
                `INSERT INTO platform_users (name, username, email, password, role, active)
                 VALUES (?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                    name = VALUES(name),
                    password = VALUES(password),
                    role = VALUES(role),
                    active = VALUES(active)`,
                [d.name, d.username, d.email, d.password, d.role || "super_admin", d.active ? 1 : 0]
            );
        }
    }

    // 4. Populate tenant_stats_cache
    if (!DRY_RUN) {
        for (const org of orgs) {
            const [[compCnt]] = await legacy.execute("SELECT COUNT(*) AS cnt FROM companies WHERE organization_id = ?", [org.id]);
            const [[userCnt]] = await legacy.execute("SELECT COUNT(*) AS cnt FROM users WHERE organization_id = ? AND LOWER(role) NOT IN ('super_admin', 'super admin', 'developer')", [org.id]);
            const [[projCnt]] = await legacy.execute("SELECT COUNT(*) AS cnt FROM projects WHERE deleted_at IS NULL AND company_id IN (SELECT id FROM companies WHERE organization_id = ?)", [org.id]).catch(() => [[{ cnt: 0 }]]);
            const [[primComp]] = await legacy.execute("SELECT name FROM companies WHERE organization_id = ? ORDER BY id ASC LIMIT 1", [org.id]);
            const [[adminRow]] = await legacy.execute("SELECT name, username, email, mob_no, active FROM users WHERE organization_id = ? AND role = 'admin' ORDER BY active DESC, id ASC LIMIT 1", [org.id]);

            await upsertTenantStatsCache(org.id, {
                companies_count: compCnt?.cnt || 0,
                users_count: userCnt?.cnt || 0,
                projects_count: projCnt?.cnt || 0,
                primary_company_name: primComp?.name || null,
                admin_name: adminRow?.name || null,
                admin_username: adminRow?.username || null,
                admin_email: adminRow?.email || null,
                admin_phone: adminRow?.mob_no || null,
                admin_active: adminRow?.active
            });
        }
    }

    console.log("[SeedMaster] Completed successfully.");
    process.exit(0);
}

main().catch((err) => {
    console.error("[SeedMaster] Fatal error:", err);
    process.exit(1);
});
