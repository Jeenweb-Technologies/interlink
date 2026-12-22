const db = require("../config/db.js");
const bcrypt = require("bcryptjs");
const { generateCandidateSlug, normalizeSlugInput } = require("../utils/tenantSlug.js");
const { getCurrentTenant } = require("../config/tenantContext.js");

// Helper to safely add column if it doesn't already exist
const ensureColumn = async (tableName, columnName, columnDef) => {
    try {
        // First check if the table exists
        const [tables] = await db.execute(`
            SELECT TABLE_NAME 
            FROM INFORMATION_SCHEMA.TABLES 
            WHERE TABLE_SCHEMA = DATABASE() 
              AND TABLE_NAME = ?
        `, [tableName]);

        if (tables.length === 0) return;

        const [rows] = await db.execute(`
            SELECT COLUMN_NAME 
            FROM INFORMATION_SCHEMA.COLUMNS 
            WHERE TABLE_SCHEMA = DATABASE() 
              AND TABLE_NAME = ? 
              AND COLUMN_NAME = ?
        `, [tableName, columnName]);

        if (rows.length === 0) {
            await db.execute(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${columnDef}`);
            console.log(`[Auto-Schema] Added column ${columnName} to ${tableName}`);
        }
    } catch (err) {
        // Suppress notice
    }
};

const createOrganizationAndCompanyTables = async () => {
    // 1. Create organizations table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS organizations (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(150) NOT NULL,
            email VARCHAR(150) DEFAULT NULL,
            status VARCHAR(50) DEFAULT 'pending',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Create companies table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS companies (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL,
            name VARCHAR(150) NOT NULL,
            email VARCHAR(150) DEFAULT NULL,
            phone VARCHAR(50) DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_comp_org (organization_id),
            FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Insert default organization and default company if none exist (only in legacy / non-tenant-provisioned boot)
    const activeTenantCtx = getCurrentTenant();
    if (!activeTenantCtx && process.env.SKIP_DEFAULT_ORG_SEED !== "true") {
        try {
            const [orgs] = await db.execute("SELECT id FROM organizations LIMIT 1");
            if (orgs.length === 0) {
                await db.execute(
                    "INSERT INTO organizations (id, name, email) VALUES (1, 'Default Organization', 'admin@interlink.com')"
                );
                await db.execute(
                    "INSERT INTO companies (id, organization_id, name) VALUES (1, 1, 'Default Company')"
                );
                console.log("[Auto-Schema] Seeded default Organization and default Company (ID: 1)");
            }
        } catch (seedErr) {
            console.warn("[Auto-Schema] Notice seeding default org/company:", seedErr.message);
        }
    }

    // 4. Automatically ensure columns on existing tables
    await ensureColumn('organizations', 'email', 'VARCHAR(150) DEFAULT NULL');
    await ensureColumn('organizations', 'status', "VARCHAR(50) DEFAULT 'pending'");
    await ensureColumn('organizations', 'slug', 'VARCHAR(63) DEFAULT NULL');
    await ensureColumn('organizations', 'logo_url', 'VARCHAR(500) DEFAULT NULL');
    await ensureColumn('organizations', 'login_logo_url', 'VARCHAR(500) DEFAULT NULL');
    await ensureColumn('organizations', 'login_image_url', 'VARCHAR(500) DEFAULT NULL');
    await ensureColumn('organizations', 'theme_config', 'TEXT DEFAULT NULL');

    // Ensure unique index on organizations.slug and backfill existing organizations without a slug
    try {
        const [missingSlugOrgs] = await db.execute(
            "SELECT id, name FROM organizations WHERE slug IS NULL OR TRIM(slug) = '' ORDER BY id ASC"
        );
        if (missingSlugOrgs.length > 0) {
            const [existingSlugsRows] = await db.execute(
                "SELECT slug FROM organizations WHERE slug IS NOT NULL AND TRIM(slug) != ''"
            );
            const usedSlugs = new Set(existingSlugsRows.map((r) => String(r.slug).toLowerCase()));

            for (const org of missingSlugOrgs) {
                let candidate = org.id === 1 && String(org.name || "").toLowerCase().includes("default")
                    ? "default"
                    : generateCandidateSlug(org.name, org.id);

                if (usedSlugs.has(candidate)) {
                    candidate = `${candidate.slice(0, 52)}-${org.id}`;
                }
                let counter = 1;
                while (usedSlugs.has(candidate)) {
                    candidate = `${candidate.slice(0, 50)}-${org.id}-${counter++}`;
                }
                usedSlugs.add(candidate);
                await db.execute("UPDATE organizations SET slug = ? WHERE id = ?", [candidate, org.id]);
            }
        }

        const [idxRows] = await db.execute(`
            SELECT INDEX_NAME
            FROM INFORMATION_SCHEMA.STATISTICS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = 'organizations'
              AND INDEX_NAME = 'uniq_org_slug'
        `);
        if (idxRows.length === 0) {
            await db.execute("ALTER TABLE organizations ADD UNIQUE INDEX uniq_org_slug (slug)");
        }
    } catch (slugErr) {
        console.warn("[Auto-Schema] Notice configuring organizations.slug:", slugErr.message);
    }
    await ensureColumn('companies', 'name', 'VARCHAR(150) DEFAULT NULL');
    await ensureColumn('companies', 'email', 'VARCHAR(150) DEFAULT NULL');
    await ensureColumn('companies', 'phone', 'VARCHAR(50) DEFAULT NULL');
    await ensureColumn('companies', 'default_currency', "VARCHAR(10) DEFAULT 'INR'");
    try {
        await db.execute("ALTER TABLE companies MODIFY COLUMN default_currency VARCHAR(10) DEFAULT 'INR'");
    } catch (_) {}

    // Backward-compatibility: if legacy company_name or company_code columns exist from previous schema migrations,
    // ensure they don't block inserts if they have NOT NULL constraints
    try {
        await db.execute("ALTER TABLE companies MODIFY COLUMN company_name VARCHAR(150) NULL");
    } catch (_) {}
    try {
        await db.execute("ALTER TABLE companies MODIFY COLUMN company_code VARCHAR(50) NULL");
    } catch (_) {}

    await ensureColumn('users', 'organization_id', 'INT DEFAULT 1');
    await ensureColumn('users', 'company_id', 'INT DEFAULT 1');

    await ensureColumn('projects', 'company_id', 'INT DEFAULT 1');

    await ensureColumn('tasks', 'company_id', 'INT DEFAULT 1');

    await ensureColumn('user_types', 'organization_id', 'INT DEFAULT 1');
    await ensureColumn('user_types', 'company_id', 'INT DEFAULT NULL');

    await ensureColumn('audit_logs', 'organization_id', 'INT DEFAULT 1');
    await ensureColumn('audit_logs', 'company_id', 'INT DEFAULT NULL');

    // 5. Backfill any existing NULL rows to default 1 so nothing breaks
    try {
        await db.execute("UPDATE organizations SET status = 'approved' WHERE id = 1");
        await db.execute("UPDATE users SET organization_id = 1, company_id = 1 WHERE organization_id IS NULL OR company_id IS NULL");
        await db.execute("UPDATE projects SET company_id = 1 WHERE company_id IS NULL");
        await db.execute("UPDATE tasks SET company_id = 1 WHERE company_id IS NULL");

        // Seed Platform Developer / Superadmin account only in legacy single-DB mode (multi-tenant stores developers in master.platform_users)
        if (!activeTenantCtx && process.env.SKIP_DEFAULT_ORG_SEED !== "true") {
            const [devUsers] = await db.execute("SELECT id FROM users WHERE role = 'super_admin' OR username = 'developer'");
            if (devUsers.length === 0) {
                const hashedDevPassword = await bcrypt.hash("developer123", 10);
                await db.execute(`
                    INSERT INTO users (name, username, email, password, role, organization_id, company_id, device_verification_required, active)
                    VALUES ('Platform Developer', 'developer', 'developer@interlink.com', ?, 'super_admin', 1, 1, 0, 1)
                `, [hashedDevPassword]);
                console.log("[Auto-Schema] Seeded default Developer account (Username: developer, Password: developer123)");
            }
        }
    } catch (backfillErr) {
        // Suppress backfill errors if tables do not exist yet (they will be created sequentially)
    }

    // 6. User-Companies Junction Table (controls which companies each user can access/switch to)
    try {
        await db.execute(`
            CREATE TABLE IF NOT EXISTS user_companies (
                id INT AUTO_INCREMENT PRIMARY KEY,
                user_id INT NOT NULL,
                company_id INT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_user_comp (user_id, company_id),
                INDEX idx_uc_user (user_id),
                INDEX idx_uc_comp (company_id),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
        `);

        // Backfill user_companies from existing users table
        await db.execute(`
            INSERT IGNORE INTO user_companies (user_id, company_id)
            SELECT id, company_id FROM users WHERE company_id IS NOT NULL AND company_id > 0
        `);
    } catch (ucErr) {
        console.warn("[Auto-Schema] Notice initializing user_companies table:", ucErr.message);
    }

    // 7. Organization-Modules Table (developer-assigned module entitlements per tenant)
    try {
        await db.execute(`
            CREATE TABLE IF NOT EXISTS organization_modules (
                id INT AUTO_INCREMENT PRIMARY KEY,
                organization_id INT NOT NULL,
                module_key VARCHAR(64) NOT NULL,
                is_enabled TINYINT(1) NOT NULL DEFAULT 1,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_org_module (organization_id, module_key),
                INDEX idx_org_mod_org (organization_id),
                FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
        `);

        // Backfill any organization missing rows for canonical module keys (without overriding explicit is_enabled=0)
        const { ALL_MODULE_KEYS } = require("../config/moduleRegistry.js");
        for (const mKey of ALL_MODULE_KEYS) {
            await db.execute(
                `INSERT IGNORE INTO organization_modules (organization_id, module_key, is_enabled)
                 SELECT o.id, ?, 1
                 FROM organizations o
                 WHERE NOT EXISTS (
                     SELECT 1 FROM organization_modules om
                     WHERE om.organization_id = o.id AND om.module_key = ?
                 )`,
                [mKey, mKey]
            );
        }
    } catch (omErr) {
        console.warn("[Auto-Schema] Notice initializing organization_modules table:", omErr.message);
    }

    console.log("[Auto-Schema] Organizations, Companies, User-Companies, and Organization-Modules tables ready.");
};

const initCompanyModel = async () => {
    await createOrganizationAndCompanyTables();
};

// Model helper functions
const parseThemeConfig = (raw) => {
    if (!raw) return null;
    if (typeof raw === "object") return raw;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
};

const findOrganizationById = async (id) => {
    const [rows] = await db.execute("SELECT * FROM organizations WHERE id = ?", [id]);
    const org = rows[0] || null;
    if (org) {
        org.theme_config = parseThemeConfig(org.theme_config);
    }
    return org;
};

const findOrganizationBySlug = async (rawSlug) => {
    const slug = normalizeSlugInput(rawSlug);
    if (!slug) return null;
    const [rows] = await db.execute("SELECT * FROM organizations WHERE LOWER(slug) = ? LIMIT 1", [slug]);
    const org = rows[0] || null;
    if (org) {
        org.theme_config = parseThemeConfig(org.theme_config);
    }
    return org;
};

const isOrganizationSlugAvailable = async (rawSlug, excludeOrgId = null) => {
    const slug = normalizeSlugInput(rawSlug);
    if (!slug) return false;
    let query = "SELECT id FROM organizations WHERE LOWER(slug) = ?";
    const params = [slug];
    if (excludeOrgId !== null && excludeOrgId !== undefined) {
        query += " AND id != ?";
        params.push(Number(excludeOrgId));
    }
    query += " LIMIT 1";
    const [rows] = await db.execute(query, params);
    return rows.length === 0;
};

const updateOrganizationBranding = async (orgId, { name, logo_url, login_logo_url, login_image_url, theme_config }) => {
    // Self-heal: tenant databases created before these columns existed
    if (login_logo_url !== undefined || login_image_url !== undefined) {
        await ensureColumn('organizations', 'login_logo_url', 'VARCHAR(500) DEFAULT NULL');
        await ensureColumn('organizations', 'login_image_url', 'VARCHAR(500) DEFAULT NULL');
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

    if (fields.length === 0) {
        return findOrganizationById(orgId);
    }

    params.push(orgId);
    await db.execute(
        `UPDATE organizations SET ${fields.join(", ")} WHERE id = ?`,
        params
    );
    return findOrganizationById(orgId);
};

const findCompaniesByOrgId = async (orgId) => {
    const [rows] = await db.execute(
        "SELECT id, organization_id, name, email, phone, COALESCE(default_currency, 'INR') AS default_currency, created_at FROM companies WHERE organization_id = ? ORDER BY name ASC",
        [orgId]
    );
    return rows;
};

const findCompanyById = async (companyId) => {
    const [rows] = await db.execute("SELECT id, organization_id, name, email, phone, COALESCE(default_currency, 'INR') AS default_currency, created_at FROM companies WHERE id = ?", [companyId]);
    return rows[0] || null;
};

const createCompanyRecord = async (organizationId, name, email = null, phone = null, defaultCurrency = 'INR') => {
    try {
        const [result] = await db.execute(
            `INSERT INTO companies (organization_id, name, email, phone, default_currency) 
             VALUES (?, ?, ?, ?, ?)`,
            [organizationId, name, email, phone, (defaultCurrency || 'INR').toUpperCase().slice(0, 10)]
        );
        return {
            id: result.insertId,
            organization_id: organizationId,
            name,
            email,
            phone,
            default_currency: (defaultCurrency || 'INR').toUpperCase().slice(0, 10)
        };
    } catch (err) {
        if (err.code === 'ER_BAD_FIELD_ERROR' || err.code === 'ER_NO_DEFAULT_FOR_FIELD') {
            const [fallbackResult] = await db.execute(
                "INSERT INTO companies (organization_id, name) VALUES (?, ?)",
                [organizationId, name]
            );
            return {
                id: fallbackResult.insertId,
                organization_id: organizationId,
                name,
                email: null,
                phone: null
            };
        }
        throw err;
    }
};

const getUserCompanyIds = async (userId) => {
    if (!userId) return [];
    try {
        const [rows] = await db.execute(
            "SELECT company_id FROM user_companies WHERE user_id = ?",
            [userId]
        );
        return rows.map((r) => r.company_id);
    } catch (err) {
        console.error("getUserCompanyIds error:", err.message);
        return [];
    }
};

const getUserCompanies = async (userId) => {
    if (!userId) return [];
    try {
        const [rows] = await db.execute(`
            SELECT c.* 
            FROM companies c
            JOIN user_companies uc ON uc.company_id = c.id
            WHERE uc.user_id = ?
            ORDER BY c.name ASC
        `, [userId]);
        return rows;
    } catch (err) {
        console.error("getUserCompanies error:", err.message);
        return [];
    }
};

const assignUserCompanies = async (userId, companyIds) => {
    if (!userId) return;
    try {
        const ids = Array.isArray(companyIds)
            ? companyIds.map((id) => parseInt(id, 10)).filter((id) => !isNaN(id) && id > 0)
            : [];

        await db.execute("DELETE FROM user_companies WHERE user_id = ?", [userId]);

        if (ids.length > 0) {
            const placeholders = ids.map(() => "(?, ?)").join(", ");
            const params = [];
            ids.forEach((cId) => {
                params.push(userId, cId);
            });
            await db.execute(
                `INSERT IGNORE INTO user_companies (user_id, company_id) VALUES ${placeholders}`,
                params
            );
        }
    } catch (err) {
        console.error("assignUserCompanies error:", err.message);
    }
};

const checkUserCompanyAccess = async (userId, companyId) => {
    if (!userId || !companyId) return false;
    try {
        const [rows] = await db.execute(
            "SELECT id FROM user_companies WHERE user_id = ? AND company_id = ?",
            [userId, companyId]
        );
        return rows.length > 0;
    } catch (err) {
        console.error("checkUserCompanyAccess error:", err.message);
        return false;
    }
};

module.exports = {
    initCompanyModel,
    createOrganizationAndCompanyTables,
    findOrganizationById,
    findOrganizationBySlug,
    isOrganizationSlugAvailable,
    updateOrganizationBranding,
    findCompaniesByOrgId,
    findCompanyById,
    createCompanyRecord,
    getUserCompanyIds,
    getUserCompanies,
    assignUserCompanies,
    checkUserCompanyAccess,
    ensureColumn
};
