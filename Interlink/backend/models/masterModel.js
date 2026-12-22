const bcrypt = require("bcryptjs");
const { getMasterDb, isMultiTenantDbEnabled } = require("../config/masterDb.js");
const { normalizeSlugInput, buildTenantUrl } = require("../utils/tenantSlug.js");

const parseThemeConfig = (raw) => {
    if (!raw) return null;
    if (typeof raw === "object") return raw;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
};

async function initMasterTables() {
    if (!isMultiTenantDbEnabled()) return;
    const master = getMasterDb();

    await master.execute(`
        CREATE TABLE IF NOT EXISTS tenants (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(150) NOT NULL,
            slug VARCHAR(63) NOT NULL UNIQUE,
            status ENUM('pending', 'provisioning', 'approved', 'suspended', 'rejected', 'failed') DEFAULT 'pending',
            plan VARCHAR(50) DEFAULT 'standard',
            deployment_type ENUM('cloud', 'on_premise', 'external_mysql') DEFAULT 'cloud',
            db_host VARCHAR(255) NOT NULL DEFAULT 'localhost',
            db_port INT NOT NULL DEFAULT 3306,
            db_name VARCHAR(128) NULL,
            db_user VARCHAR(64) NULL,
            db_pass_encrypted TEXT NULL,
            db_ssl_mode ENUM('auto', 'disabled', 'tls_no_verify', 'required') DEFAULT 'disabled',
            storage_mode ENUM('local', 'cpanel_php') NOT NULL DEFAULT 'local',
            storage_endpoint_url VARCHAR(500) NULL,
            storage_secret_encrypted TEXT NULL,
            storage_base_path VARCHAR(255) NULL,
            schema_version VARCHAR(50) NULL,
            contact_email VARCHAR(150) NULL,
            logo_url VARCHAR(500) NULL,
            theme_config TEXT NULL,
            last_error TEXT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_tenants_status (status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // Ensure deployment_type enum and db_ssl_mode column on existing master databases
    try {
        await master.execute(
            "ALTER TABLE tenants MODIFY COLUMN deployment_type ENUM('cloud', 'on_premise', 'external_mysql') DEFAULT 'cloud'"
        );
    } catch (_) {}
    try {
        const [sslCols] = await master.execute(
            `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tenants' AND COLUMN_NAME = 'db_ssl_mode'`
        );
        if (sslCols.length === 0) {
            await master.execute(
                "ALTER TABLE tenants ADD COLUMN db_ssl_mode ENUM('auto', 'disabled', 'tls_no_verify', 'required') DEFAULT 'disabled' AFTER db_pass_encrypted"
            );
        }
    } catch (_) {}

    for (const col of ["login_logo_url", "login_image_url"]) {
        try {
            const [cols] = await master.execute(
                `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tenants' AND COLUMN_NAME = ?`,
                [col]
            );
            if (cols.length === 0) {
                await master.execute(`ALTER TABLE tenants ADD COLUMN ${col} VARCHAR(500) NULL AFTER logo_url`);
            }
        } catch (_) {}
    }

    const storageColumnDefs = [
        ["storage_mode", "ENUM('local', 'cpanel_php') NOT NULL DEFAULT 'local' AFTER db_ssl_mode"],
        ["storage_endpoint_url", "VARCHAR(500) NULL AFTER storage_mode"],
        ["storage_secret_encrypted", "TEXT NULL AFTER storage_endpoint_url"],
        ["storage_base_path", "VARCHAR(255) NULL AFTER storage_secret_encrypted"]
    ];
    for (const [col, def] of storageColumnDefs) {
        try {
            const [cols] = await master.execute(
                `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tenants' AND COLUMN_NAME = ?`,
                [col]
            );
            if (cols.length === 0) {
                await master.execute(`ALTER TABLE tenants ADD COLUMN ${col} ${def}`);
            }
        } catch (_) {}
    }

    await master.execute(`
        CREATE TABLE IF NOT EXISTS tenant_domains (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL,
            domain VARCHAR(255) NOT NULL UNIQUE,
            is_primary TINYINT(1) DEFAULT 0,
            verified TINYINT(1) DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_td_tenant (tenant_id),
            FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await master.execute(`
        CREATE TABLE IF NOT EXISTS tenant_modules (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL,
            module_key VARCHAR(64) NOT NULL,
            is_enabled TINYINT(1) NOT NULL DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_tm_tenant_mod (tenant_id, module_key),
            INDEX idx_tm_tenant (tenant_id),
            FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await master.execute(`
        CREATE TABLE IF NOT EXISTS platform_users (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100) NOT NULL,
            username VARCHAR(50) NOT NULL UNIQUE,
            email VARCHAR(150) NOT NULL UNIQUE,
            password VARCHAR(255) NOT NULL,
            role VARCHAR(50) DEFAULT 'super_admin',
            active TINYINT(1) DEFAULT 1,
            last_active_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await master.execute(`
        CREATE TABLE IF NOT EXISTS platform_audit_logs (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            actor_id INT NULL,
            actor_name VARCHAR(150) NULL,
            action VARCHAR(100) NOT NULL,
            target_tenant_id INT NULL,
            details_json LONGTEXT NULL,
            ip_address VARCHAR(64) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_pal_tenant (target_tenant_id),
            INDEX idx_pal_created (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await master.execute(`
        CREATE TABLE IF NOT EXISTS tenant_migrations (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL,
            migration_name VARCHAR(150) NOT NULL,
            status ENUM('applied', 'failed') DEFAULT 'applied',
            error_message TEXT NULL,
            applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_tenant_mig (tenant_id, migration_name),
            FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await master.execute(`
        CREATE TABLE IF NOT EXISTS tenant_slug_history (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL,
            old_slug VARCHAR(63) NOT NULL,
            changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_tsh_slug (old_slug),
            FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await master.execute(`
        CREATE TABLE IF NOT EXISTS tenant_stats_cache (
            tenant_id INT PRIMARY KEY,
            companies_count INT NOT NULL DEFAULT 0,
            users_count INT NOT NULL DEFAULT 0,
            projects_count INT NOT NULL DEFAULT 0,
            primary_company_name VARCHAR(150) NULL,
            admin_name VARCHAR(150) NULL,
            admin_username VARCHAR(64) NULL,
            admin_email VARCHAR(150) NULL,
            admin_phone VARCHAR(30) NULL,
            admin_active TINYINT(1) NULL,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // Seed default platform developer if none exist
    const [devRows] = await master.execute("SELECT id FROM platform_users LIMIT 1");
    if (devRows.length === 0) {
        const defaultPass = await bcrypt.hash(process.env.DEFAULT_DEVELOPER_PASSWORD || "developer123", 10);
        await master.execute(
            `INSERT INTO platform_users (name, username, email, password, role, active)
             VALUES ('Platform Developer', 'developer', 'developer@interlink.com', ?, 'super_admin', 1)`,
            [defaultPass]
        );
        console.log("[MasterDB] Seeded default platform developer account (username: developer)");
    }

    console.log("[MasterDB] Master registry tables ready.");
}

async function findMasterTenantBySlug(rawSlug) {
    const slug = normalizeSlugInput(rawSlug);
    if (!slug) return null;
    const master = getMasterDb();
    const [rows] = await master.execute(
        "SELECT * FROM tenants WHERE LOWER(slug) = ? LIMIT 1",
        [slug]
    );
    let tenant = rows[0] || null;
    if (!tenant) {
        // Check custom domain or slug history fallback
        const [histRows] = await master.execute(
            `SELECT t.* FROM tenant_slug_history h
             JOIN tenants t ON t.id = h.tenant_id
             WHERE LOWER(h.old_slug) = ?
             ORDER BY h.changed_at DESC LIMIT 1`,
            [slug]
        );
        tenant = histRows[0] || null;
    }
    if (tenant) {
        tenant.theme_config = parseThemeConfig(tenant.theme_config);
        tenant.url = buildTenantUrl(tenant.slug);
    }
    return tenant;
}

async function findMasterTenantByDomain(domain) {
    const clean = String(domain || "").trim().toLowerCase();
    if (!clean) return null;
    const master = getMasterDb();
    const [rows] = await master.execute(
        `SELECT t.* FROM tenant_domains td
         JOIN tenants t ON t.id = td.tenant_id
         WHERE LOWER(td.domain) = ? AND td.verified = 1
         LIMIT 1`,
        [clean]
    );
    const tenant = rows[0] || null;
    if (tenant) {
        tenant.theme_config = parseThemeConfig(tenant.theme_config);
        tenant.url = buildTenantUrl(tenant.slug);
    }
    return tenant;
}

async function findMasterTenantById(id) {
    const master = getMasterDb();
    const [rows] = await master.execute("SELECT * FROM tenants WHERE id = ? LIMIT 1", [id]);
    const tenant = rows[0] || null;
    if (tenant) {
        tenant.theme_config = parseThemeConfig(tenant.theme_config);
        tenant.url = buildTenantUrl(tenant.slug);
    }
    return tenant;
}

async function isMasterSlugAvailable(rawSlug, excludeId = null) {
    const slug = normalizeSlugInput(rawSlug);
    if (!slug) return false;
    const master = getMasterDb();
    let sql = "SELECT id FROM tenants WHERE LOWER(slug) = ?";
    const params = [slug];
    if (excludeId !== null && excludeId !== undefined) {
        sql += " AND id != ?";
        params.push(Number(excludeId));
    }
    sql += " LIMIT 1";
    const [rows] = await master.execute(sql, params);
    if (rows.length > 0) return false;

    const [hist] = await master.execute(
        "SELECT id FROM tenant_slug_history WHERE LOWER(old_slug) = ? LIMIT 1",
        [slug]
    );
    return hist.length === 0;
}

async function getActiveMasterTenants() {
    const master = getMasterDb();
    const [rows] = await master.execute(
        "SELECT * FROM tenants WHERE status = 'approved' AND db_name IS NOT NULL AND db_user IS NOT NULL ORDER BY id ASC"
    );
    return rows.map((t) => ({
        ...t,
        theme_config: parseThemeConfig(t.theme_config),
        url: buildTenantUrl(t.slug)
    }));
}

async function updateMasterTenantBranding(tenantId, { name, logo_url, login_logo_url, login_image_url, theme_config }) {
    const master = getMasterDb();
    // Self-heal: master DBs created before these columns existed
    if (login_logo_url !== undefined || login_image_url !== undefined) {
        for (const col of ["login_logo_url", "login_image_url"]) {
            try {
                const [cols] = await master.execute(
                    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
                     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tenants' AND COLUMN_NAME = ?`,
                    [col]
                );
                if (cols.length === 0) {
                    await master.execute(`ALTER TABLE tenants ADD COLUMN ${col} VARCHAR(500) NULL`);
                }
            } catch (_) {}
        }
    }
    const fields = [];
    const params = [];
    if (name !== undefined) {
        fields.push("name = ?");
        params.push(name);
    }
    if (logo_url !== undefined) {
        fields.push("logo_url = ?");
        params.push(logo_url);
    }
    if (login_logo_url !== undefined) {
        fields.push("login_logo_url = ?");
        params.push(login_logo_url);
    }
    if (login_image_url !== undefined) {
        fields.push("login_image_url = ?");
        params.push(login_image_url);
    }
    if (theme_config !== undefined) {
        fields.push("theme_config = ?");
        params.push(theme_config === null ? null : JSON.stringify(theme_config));
    }
    if (fields.length === 0) return findMasterTenantById(tenantId);
    params.push(tenantId);
    await master.execute(`UPDATE tenants SET ${fields.join(", ")} WHERE id = ?`, params);
    return findMasterTenantById(tenantId);
}

async function findPlatformUserByUsername(username) {
    const master = getMasterDb();
    const clean = String(username || "").trim();
    const [rows] = await master.execute(
        "SELECT * FROM platform_users WHERE username = ? OR email = ? LIMIT 1",
        [clean, clean]
    );
    return rows[0] || null;
}

async function findPlatformUserById(id) {
    const master = getMasterDb();
    const [rows] = await master.execute("SELECT * FROM platform_users WHERE id = ? LIMIT 1", [id]);
    return rows[0] || null;
}

async function logPlatformAudit({ actorId = null, actorName = null, action, targetTenantId = null, details = null, ipAddress = null }) {
    if (!isMultiTenantDbEnabled()) return;
    try {
        const master = getMasterDb();
        await master.execute(
            `INSERT INTO platform_audit_logs (actor_id, actor_name, action, target_tenant_id, details_json, ip_address)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
                actorId,
                actorName,
                action,
                targetTenantId,
                details ? (typeof details === "string" ? details : JSON.stringify(details)) : null,
                ipAddress
            ]
        );
    } catch (err) {
        console.warn("[MasterDB] Platform audit log notice:", err.message);
    }
}

async function upsertTenantStatsCache(tenantId, stats) {
    const master = getMasterDb();
    await master.execute(
        `INSERT INTO tenant_stats_cache (
            tenant_id, companies_count, users_count, projects_count,
            primary_company_name, admin_name, admin_username, admin_email, admin_phone, admin_active
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
            companies_count = VALUES(companies_count),
            users_count = VALUES(users_count),
            projects_count = VALUES(projects_count),
            primary_company_name = VALUES(primary_company_name),
            admin_name = VALUES(admin_name),
            admin_username = VALUES(admin_username),
            admin_email = VALUES(admin_email),
            admin_phone = VALUES(admin_phone),
            admin_active = VALUES(admin_active)`,
        [
            tenantId,
            Number(stats.companies_count || 0),
            Number(stats.users_count || 0),
            Number(stats.projects_count || 0),
            stats.primary_company_name || null,
            stats.admin_name || null,
            stats.admin_username || null,
            stats.admin_email || null,
            stats.admin_phone || null,
            stats.admin_active !== undefined ? (stats.admin_active ? 1 : 0) : null
        ]
    );
}

async function updateMasterTenantStorage(tenantId, { storage_mode, storage_endpoint_url, storage_secret_encrypted, storage_base_path }) {
    const master = getMasterDb();
    const fields = [];
    const params = [];
    if (storage_mode !== undefined) {
        fields.push("storage_mode = ?");
        params.push(storage_mode);
    }
    if (storage_endpoint_url !== undefined) {
        fields.push("storage_endpoint_url = ?");
        params.push(storage_endpoint_url);
    }
    if (storage_secret_encrypted !== undefined) {
        fields.push("storage_secret_encrypted = ?");
        params.push(storage_secret_encrypted);
    }
    if (storage_base_path !== undefined) {
        fields.push("storage_base_path = ?");
        params.push(storage_base_path);
    }
    if (fields.length === 0) return findMasterTenantById(tenantId);
    params.push(tenantId);
    await master.execute(`UPDATE tenants SET ${fields.join(", ")} WHERE id = ?`, params);
    return findMasterTenantById(tenantId);
}

module.exports = {
    initMasterTables,
    findMasterTenantBySlug,
    findMasterTenantByDomain,
    findMasterTenantById,
    isMasterSlugAvailable,
    getActiveMasterTenants,
    updateMasterTenantBranding,
    updateMasterTenantStorage,
    findPlatformUserByUsername,
    findPlatformUserById,
    logPlatformAudit,
    upsertTenantStatsCache
};
