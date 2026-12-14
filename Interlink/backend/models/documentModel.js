const db = require("../config/db.js");
const { secureDeleteVaultObject } = require("../services/vaultStorageService.js");

const safeJsonParse = (val, fallback = null) => {
    if (val === null || val === undefined) return fallback;
    if (typeof val !== "string") return val;
    try {
        return JSON.parse(val);
    } catch {
        return fallback;
    }
};

const DEFAULT_CLASSIFICATIONS = [
    {
        level_key: "public",
        display_name: "Public",
        rank_order: 1,
        badge_color: "#16A34A",
        description: "Approved for unrestricted general business communication."
    },
    {
        level_key: "internal",
        display_name: "Internal",
        rank_order: 2,
        badge_color: "#2878C7",
        description: "Default enterprise working documents for internal employees."
    },
    {
        level_key: "confidential",
        display_name: "Confidential",
        rank_order: 3,
        badge_color: "#D97706",
        description: "Sensitive business, HR, or financial records requiring access control."
    },
    {
        level_key: "highly_confidential",
        display_name: "Highly Confidential",
        rank_order: 4,
        badge_color: "#EA580C",
        description: "Executive, legal, or regulated records with strict download restrictions."
    },
    {
        level_key: "restricted",
        display_name: "Restricted",
        rank_order: 5,
        badge_color: "#DC2626",
        description: "Maximum-sensitivity assets; rendered preview & dynamic watermark enforced."
    }
];

const ensureDefaultClassifications = async (organizationId = 1, companyId = 1) => {
    for (const c of DEFAULT_CLASSIFICATIONS) {
        await db.execute(
            `INSERT IGNORE INTO doc_classification_policies
                (organization_id, company_id, level_key, display_name, rank_order, badge_color, description,
                 require_watermark, allow_download_default, allow_print_default, allow_copy_default,
                 allow_external_share, require_mfa_view, require_mfa_download, force_rendered_preview_only)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                organizationId,
                companyId,
                c.level_key,
                c.display_name,
                c.rank_order,
                c.badge_color,
                c.description,
                c.rank_order >= 3 ? 1 : 0,
                c.rank_order <= 3 ? 1 : 0,
                c.rank_order <= 2 ? 1 : 0,
                c.rank_order <= 2 ? 1 : 0,
                c.rank_order <= 2 ? 1 : 0,
                c.rank_order >= 5 ? 1 : 0,
                c.rank_order >= 4 ? 1 : 0,
                c.rank_order >= 4 ? 1 : 0
            ]
        );
    }
};

const initDocumentTables = async () => {
    // 1. Teams & Team Members
    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_teams (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            name VARCHAR(120) NOT NULL,
            description VARCHAR(255) NULL,
            lead_user_id INT NULL,
            status ENUM('ACTIVE', 'INACTIVE') DEFAULT 'ACTIVE',
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_doc_teams_tenant (organization_id, company_id, status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_team_members (
            id INT AUTO_INCREMENT PRIMARY KEY,
            team_id INT NOT NULL,
            user_id INT NOT NULL,
            team_role ENUM('lead', 'member') DEFAULT 'member',
            joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_doc_team_user (team_id, user_id),
            FOREIGN KEY (team_id) REFERENCES doc_teams(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Classification Policies (seeded per tenant/company)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_classification_policies (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            level_key VARCHAR(40) NOT NULL,
            display_name VARCHAR(80) NOT NULL,
            rank_order INT NOT NULL DEFAULT 1,
            badge_color VARCHAR(24) DEFAULT '#2878C7',
            description VARCHAR(255) NULL,
            require_watermark TINYINT(1) DEFAULT 0,
            allow_download_default TINYINT(1) DEFAULT 1,
            allow_print_default TINYINT(1) DEFAULT 1,
            allow_copy_default TINYINT(1) DEFAULT 1,
            allow_external_share TINYINT(1) DEFAULT 0,
            require_mfa_view TINYINT(1) DEFAULT 0,
            require_mfa_download TINYINT(1) DEFAULT 0,
            require_managed_device TINYINT(1) DEFAULT 0,
            force_rendered_preview_only TINYINT(1) DEFAULT 0,
            session_ttl_seconds INT DEFAULT 900,
            updated_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_doc_class_comp_key (organization_id, company_id, level_key)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Repository Spaces
    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_spaces (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            space_type ENUM('personal', 'department', 'team', 'project') NOT NULL,
            owner_user_id INT NULL,
            department_id INT NULL,
            team_id INT NULL,
            project_id INT NULL,
            name VARCHAR(150) NOT NULL,
            description VARCHAR(255) NULL,
            quota_bytes BIGINT NOT NULL DEFAULT 5368709120,
            used_bytes BIGINT NOT NULL DEFAULT 0,
            is_active TINYINT(1) DEFAULT 1,
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_doc_space_scope (organization_id, company_id, space_type),
            INDEX idx_doc_space_owner (owner_user_id),
            INDEX idx_doc_space_dept (department_id),
            INDEX idx_doc_space_team (team_id),
            INDEX idx_doc_space_proj (project_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Nested Folders
    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_folders (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            space_id INT NOT NULL,
            parent_folder_id INT NULL,
            materialized_path VARCHAR(1024) NOT NULL DEFAULT '/',
            name VARCHAR(180) NOT NULL,
            created_by INT NULL,
            is_archived TINYINT(1) DEFAULT 0,
            archived_at TIMESTAMP NULL,
            deleted_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_doc_folder_space (space_id, parent_folder_id, deleted_at),
            INDEX idx_doc_folder_path (materialized_path(255)),
            FOREIGN KEY (space_id) REFERENCES doc_spaces(id) ON DELETE CASCADE,
            FOREIGN KEY (parent_folder_id) REFERENCES doc_folders(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. Documents Master Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS documents (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            space_id INT NOT NULL,
            folder_id INT NULL,
            doc_code VARCHAR(40) NOT NULL,
            title VARCHAR(255) NOT NULL,
            description TEXT NULL,
            current_version_id INT NULL,
            classification_key VARCHAR(40) NOT NULL DEFAULT 'internal',
            priority ENUM('low', 'medium', 'high', 'urgent') DEFAULT 'medium',
            labels_json JSON NULL,
            custom_metadata_json JSON NULL,
            owner_id INT NOT NULL,
            department_id INT NULL,
            team_id INT NULL,
            project_id INT NULL,
            status ENUM('scanning', 'active', 'pending_approval', 'rejected', 'archived', 'quarantined') DEFAULT 'scanning',
            is_archived TINYINT(1) DEFAULT 0,
            archived_at TIMESTAMP NULL,
            archived_by INT NULL,
            deleted_at TIMESTAMP NULL,
            deleted_by INT NULL,
            purge_after_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_doc_code_org (organization_id, doc_code),
            INDEX idx_doc_tenant_list (organization_id, company_id, space_id, folder_id, is_archived, deleted_at),
            INDEX idx_doc_owner (owner_id),
            INDEX idx_doc_class (classification_key),
            FOREIGN KEY (space_id) REFERENCES doc_spaces(id) ON DELETE CASCADE,
            FOREIGN KEY (folder_id) REFERENCES doc_folders(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 6. Document Versions (Immutable Revision Binaries in Private Vault)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS document_versions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            document_id INT NOT NULL,
            version_number VARCHAR(20) NOT NULL DEFAULT '1.0',
            storage_key VARCHAR(255) NOT NULL,
            original_filename VARCHAR(255) NOT NULL,
            mime_type VARCHAR(180) NOT NULL,
            extension VARCHAR(24) DEFAULT '',
            size_bytes BIGINT NOT NULL DEFAULT 0,
            sha256_hash VARCHAR(64) NOT NULL,
            is_encrypted TINYINT(1) DEFAULT 0,
            is_preview_supported TINYINT(1) DEFAULT 0,
            scan_status ENUM('pending', 'clean', 'infected', 'unsupported') DEFAULT 'pending',
            scan_detail VARCHAR(255) NULL,
            revision_notes TEXT NULL,
            uploaded_by INT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_doc_ver_doc (document_id, created_at),
            FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 7. Storage Quotas & File Type Policies
    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_storage_policies (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            scope_type ENUM('tenant', 'company', 'department', 'user') NOT NULL,
            scope_id INT NOT NULL DEFAULT 0,
            max_storage_bytes BIGINT NOT NULL DEFAULT 10737418240,
            max_file_size_bytes BIGINT NOT NULL DEFAULT 52428800,
            allowed_extensions_json JSON NULL,
            blocked_extensions_json JSON NULL,
            unsupported_handling_mode ENUM('store_no_preview', 'block_upload', 'quarantine') DEFAULT 'store_no_preview',
            updated_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_doc_policy_scope (organization_id, company_id, scope_type, scope_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await ensureDefaultClassifications(1, 1);

    // Default company policy if none exists
    await db.execute(
        `INSERT IGNORE INTO doc_storage_policies
            (organization_id, company_id, scope_type, scope_id, max_storage_bytes, max_file_size_bytes, blocked_extensions_json, unsupported_handling_mode)
         VALUES (1, 1, 'tenant', 1, 53687091200, 52428800, ?, 'store_no_preview')`,
        [JSON.stringify([".exe", ".dll", ".bat", ".cmd", ".sh", ".ps1", ".vbs", ".msi", ".jar"])]
    );

    console.log("Document Management Phase 1 tables ready.");
};

// ─── Helper Formatters ──────────────────────────────────────────────────────

const formatDocumentRow = (row) => {
    if (!row) return null;
    return {
        ...row,
        labels: safeJsonParse(row.labels_json, []),
        custom_metadata: safeJsonParse(row.custom_metadata_json, {}),
        is_archived: !!row.is_archived,
        is_encrypted: !!row.is_encrypted,
        is_preview_supported: !!row.is_preview_supported
    };
};

// ─── Spaces & Access Helpers ────────────────────────────────────────────────

const ensurePersonalSpace = async ({ organizationId, companyId, userId, userName }) => {
    const [existing] = await db.execute(
        `SELECT * FROM doc_spaces
         WHERE organization_id = ? AND company_id = ? AND space_type = 'personal' AND owner_user_id = ? AND is_active = 1
         LIMIT 1`,
        [organizationId, companyId, userId]
    );
    if (existing.length > 0) return existing[0];

    const spaceName = userName ? `${userName}'s Personal Space` : "My Personal Space";
    const [res] = await db.execute(
        `INSERT INTO doc_spaces
            (organization_id, company_id, space_type, owner_user_id, name, description, quota_bytes, created_by)
         VALUES (?, ?, 'personal', ?, ?, 'Private personal enterprise document space', 5368709120, ?)`,
        [organizationId, companyId, userId, spaceName, userId]
    );
    const [created] = await db.execute(`SELECT * FROM doc_spaces WHERE id = ?`, [res.insertId]);
    return created[0];
};

const syncDepartmentSpaces = async ({ organizationId, companyId, createdBy }) => {
    const [depts] = await db.execute(
        `SELECT id, department_name FROM departments WHERE company_id = ? AND status = 'ACTIVE'`,
        [companyId]
    );
    for (const d of depts) {
        const [exists] = await db.execute(
            `SELECT id FROM doc_spaces
             WHERE organization_id = ? AND company_id = ? AND space_type = 'department' AND department_id = ? LIMIT 1`,
            [organizationId, companyId, d.id]
        );
        if (exists.length === 0) {
            await db.execute(
                `INSERT INTO doc_spaces
                    (organization_id, company_id, space_type, department_id, name, description, quota_bytes, created_by)
                 VALUES (?, ?, 'department', ?, ?, ?, 21474836480, ?)`,
                [organizationId, companyId, d.id, `${d.department_name} Space`, `Department repository for ${d.department_name}`, createdBy || null]
            );
        }
    }
};

const syncProjectSpaces = async ({ organizationId, companyId, createdBy }) => {
    const [projs] = await db.execute(
        `SELECT id, name, owner_id FROM projects WHERE company_id = ? AND deleted_at IS NULL`,
        [companyId]
    );
    for (const p of projs) {
        const [exists] = await db.execute(
            `SELECT id FROM doc_spaces
             WHERE organization_id = ? AND company_id = ? AND space_type = 'project' AND project_id = ? LIMIT 1`,
            [organizationId, companyId, p.id]
        );
        if (exists.length === 0) {
            await db.execute(
                `INSERT INTO doc_spaces
                    (organization_id, company_id, space_type, project_id, owner_user_id, name, description, quota_bytes, created_by)
                 VALUES (?, ?, 'project', ?, ?, ?, ?, 21474836480, ?)`,
                [organizationId, companyId, p.id, p.owner_id, `${p.name} Files`, `Project files for ${p.name}`, createdBy || p.owner_id]
            );
        }
    }
};

const getAccessibleSpaces = async ({ organizationId, companyId, userId, userName, isPrivileged }) => {
    await ensurePersonalSpace({ organizationId, companyId, userId, userName });
    await syncDepartmentSpaces({ organizationId, companyId, createdBy: userId });
    await syncProjectSpaces({ organizationId, companyId, createdBy: userId });

    if (isPrivileged) {
        const [rows] = await db.execute(
            `SELECT s.*,
                    d.department_name,
                    t.name AS team_name,
                    p.name AS project_name,
                    (SELECT COUNT(*) FROM documents doc WHERE doc.space_id = s.id AND doc.deleted_at IS NULL AND doc.is_archived = 0) AS doc_count
             FROM doc_spaces s
             LEFT JOIN departments d ON d.id = s.department_id
             LEFT JOIN doc_teams t ON t.id = s.team_id
             LEFT JOIN projects p ON p.id = s.project_id
             WHERE s.organization_id = ? AND s.company_id = ? AND s.is_active = 1
             ORDER BY FIELD(s.space_type, 'personal', 'department', 'team', 'project'), s.name ASC`,
            [organizationId, companyId]
        );
        return rows;
    }

    const [rows] = await db.execute(
        `SELECT DISTINCT s.*,
                d.department_name,
                t.name AS team_name,
                p.name AS project_name,
                (SELECT COUNT(*) FROM documents doc WHERE doc.space_id = s.id AND doc.deleted_at IS NULL AND doc.is_archived = 0) AS doc_count
         FROM doc_spaces s
         LEFT JOIN departments d ON d.id = s.department_id
         LEFT JOIN doc_teams t ON t.id = s.team_id
         LEFT JOIN projects p ON p.id = s.project_id
         LEFT JOIN user_departments ud ON ud.department_id = s.department_id AND ud.user_id = ?
         LEFT JOIN users u ON u.id = ? AND u.department_id = s.department_id
         LEFT JOIN doc_team_members tm ON tm.team_id = s.team_id AND tm.user_id = ?
         LEFT JOIN project_members pm ON pm.project_id = s.project_id AND pm.user_id = ?
         WHERE s.organization_id = ? AND s.company_id = ? AND s.is_active = 1
           AND (
               (s.space_type = 'personal' AND s.owner_user_id = ?)
               OR (s.space_type = 'department' AND (ud.user_id IS NOT NULL OR u.id IS NOT NULL))
               OR (s.space_type = 'team' AND (tm.user_id IS NOT NULL OR t.lead_user_id = ?))
               OR (s.space_type = 'project' AND (pm.user_id IS NOT NULL OR p.owner_id = ?))
           )
         ORDER BY FIELD(s.space_type, 'personal', 'department', 'team', 'project'), s.name ASC`,
        [userId, userId, userId, userId, organizationId, companyId, userId, userId, userId]
    );
    return rows;
};

const canUserAccessSpace = async ({ organizationId, companyId, spaceId, userId, isPrivileged }) => {
    const [spaces] = await db.execute(
        `SELECT s.*, p.owner_id AS project_owner_id, t.lead_user_id AS team_lead_id
         FROM doc_spaces s
         LEFT JOIN projects p ON p.id = s.project_id
         LEFT JOIN doc_teams t ON t.id = s.team_id
         WHERE s.id = ? AND s.organization_id = ? AND s.company_id = ? AND s.is_active = 1
         LIMIT 1`,
        [spaceId, organizationId, companyId]
    );
    if (spaces.length === 0) return { allowed: false, space: null };
    const space = spaces[0];
    if (isPrivileged) return { allowed: true, space };

    if (space.space_type === "personal") {
        return { allowed: Number(space.owner_user_id) === Number(userId), space };
    }
    if (space.space_type === "department") {
        const [rows] = await db.execute(
            `SELECT 1 FROM user_departments WHERE user_id = ? AND department_id = ?
             UNION
             SELECT 1 FROM users WHERE id = ? AND department_id = ?
             LIMIT 1`,
            [userId, space.department_id, userId, space.department_id]
        );
        return { allowed: rows.length > 0, space };
    }
    if (space.space_type === "team") {
        if (Number(space.team_lead_id) === Number(userId)) return { allowed: true, space };
        const [rows] = await db.execute(
            `SELECT 1 FROM doc_team_members WHERE team_id = ? AND user_id = ? LIMIT 1`,
            [space.team_id, userId]
        );
        return { allowed: rows.length > 0, space };
    }
    if (space.space_type === "project") {
        if (Number(space.project_owner_id) === Number(userId)) return { allowed: true, space };
        const [rows] = await db.execute(
            `SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ? LIMIT 1`,
            [space.project_id, userId]
        );
        return { allowed: rows.length > 0, space };
    }
    return { allowed: false, space };
};

// ─── Teams Management ───────────────────────────────────────────────────────

const listTeams = async ({ organizationId, companyId }) => {
    const [teams] = await db.execute(
        `SELECT t.*,
                u.name AS lead_name,
                (SELECT COUNT(*) FROM doc_team_members tm WHERE tm.team_id = t.id) AS member_count,
                (SELECT s.id FROM doc_spaces s WHERE s.team_id = t.id AND s.space_type = 'team' LIMIT 1) AS space_id
         FROM doc_teams t
         LEFT JOIN users u ON u.id = t.lead_user_id
         WHERE t.organization_id = ? AND t.company_id = ? AND t.status = 'ACTIVE'
         ORDER BY t.name ASC`,
        [organizationId, companyId]
    );
    return teams;
};

const createTeamWithSpace = async ({ organizationId, companyId, name, description, leadUserId, memberIds = [], createdBy }) => {
    const [teamRes] = await db.execute(
        `INSERT INTO doc_teams (organization_id, company_id, name, description, lead_user_id, created_by)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [organizationId, companyId, name, description || null, leadUserId || createdBy, createdBy]
    );
    const teamId = teamRes.insertId;

    const allMembers = new Set(memberIds.map((id) => Number(id)).filter((id) => id > 0));
    if (leadUserId) allMembers.add(Number(leadUserId));
    if (createdBy) allMembers.add(Number(createdBy));

    for (const uid of allMembers) {
        const role = Number(uid) === Number(leadUserId || createdBy) ? "lead" : "member";
        await db.execute(
            `INSERT IGNORE INTO doc_team_members (team_id, user_id, team_role) VALUES (?, ?, ?)`,
            [teamId, uid, role]
        );
    }

    const [spaceRes] = await db.execute(
        `INSERT INTO doc_spaces
            (organization_id, company_id, space_type, team_id, owner_user_id, name, description, quota_bytes, created_by)
         VALUES (?, ?, 'team', ?, ?, ?, ?, 10737418240, ?)`,
        [organizationId, companyId, teamId, leadUserId || createdBy, `${name} Team Space`, description || `Team space for ${name}`, createdBy]
    );

    return { teamId, spaceId: spaceRes.insertId };
};

// ─── Storage Policies & Quota Enforcement ───────────────────────────────────

const getEffectiveStoragePolicy = async ({ organizationId, companyId, userId, departmentId }) => {
    await ensureDefaultClassifications(organizationId, companyId);

    const [rows] = await db.execute(
        `SELECT * FROM doc_storage_policies
         WHERE organization_id = ? AND (company_id = ? OR company_id = 0)
           AND (
               (scope_type = 'user' AND scope_id = ?)
               OR (scope_type = 'department' AND scope_id = ?)
               OR (scope_type = 'company' AND scope_id = ?)
               OR (scope_type = 'tenant' AND scope_id = ?)
           )
         ORDER BY FIELD(scope_type, 'user', 'department', 'company', 'tenant') ASC
         LIMIT 1`,
        [organizationId, companyId, userId || 0, departmentId || 0, companyId, organizationId]
    );

    const policy = rows[0] || {};
    return {
        scope_type: policy.scope_type || "tenant",
        max_storage_bytes: Number(policy.max_storage_bytes || 10 * 1024 * 1024 * 1024),
        max_file_size_bytes: Number(policy.max_file_size_bytes || 50 * 1024 * 1024),
        allowed_extensions: safeJsonParse(policy.allowed_extensions_json, []),
        blocked_extensions: safeJsonParse(policy.blocked_extensions_json, [".exe", ".dll", ".bat", ".cmd", ".sh", ".ps1", ".vbs", ".msi", ".jar"]),
        unsupported_handling_mode: policy.unsupported_handling_mode || "store_no_preview"
    };
};

const listStoragePolicies = async ({ organizationId, companyId }) => {
    const [rows] = await db.execute(
        `SELECT p.*,
                u.name AS scope_user_name,
                d.department_name AS scope_department_name
         FROM doc_storage_policies p
         LEFT JOIN users u ON p.scope_type = 'user' AND u.id = p.scope_id
         LEFT JOIN departments d ON p.scope_type = 'department' AND d.id = p.scope_id
         WHERE p.organization_id = ? AND (p.company_id = ? OR (p.scope_type = 'tenant' AND p.company_id = 0))
         ORDER BY FIELD(p.scope_type, 'tenant', 'company', 'department', 'user'), p.id ASC`,
        [organizationId, companyId]
    );
    return rows.map((r) => ({
        ...r,
        allowed_extensions: safeJsonParse(r.allowed_extensions_json, []),
        blocked_extensions: safeJsonParse(r.blocked_extensions_json, [])
    }));
};

const upsertStoragePolicy = async ({
    organizationId,
    companyId,
    scopeType,
    scopeId,
    maxStorageBytes,
    maxFileSizeBytes,
    allowedExtensions,
    blockedExtensions,
    unsupportedHandlingMode,
    updatedBy
}) => {
    await db.execute(
        `INSERT INTO doc_storage_policies
            (organization_id, company_id, scope_type, scope_id, max_storage_bytes, max_file_size_bytes,
             allowed_extensions_json, blocked_extensions_json, unsupported_handling_mode, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
            max_storage_bytes = VALUES(max_storage_bytes),
            max_file_size_bytes = VALUES(max_file_size_bytes),
            allowed_extensions_json = VALUES(allowed_extensions_json),
            blocked_extensions_json = VALUES(blocked_extensions_json),
            unsupported_handling_mode = VALUES(unsupported_handling_mode),
            updated_by = VALUES(updated_by)`,
        [
            organizationId,
            companyId,
            scopeType,
            scopeId || 0,
            Number(maxStorageBytes),
            Number(maxFileSizeBytes),
            JSON.stringify(allowedExtensions || []),
            JSON.stringify(blockedExtensions || []),
            unsupportedHandlingMode || "store_no_preview",
            updatedBy
        ]
    );
};

const getQuotaSummary = async ({ organizationId, companyId, userId, departmentId, spaceId }) => {
    const [tenantUsage] = await db.execute(
        `SELECT COALESCE(SUM(v.size_bytes), 0) AS used_bytes
         FROM document_versions v
         JOIN documents d ON d.id = v.document_id
         WHERE v.organization_id = ? AND v.company_id = ? AND d.deleted_at IS NULL`,
        [organizationId, companyId]
    );
    const [userUsage] = await db.execute(
        `SELECT COALESCE(SUM(v.size_bytes), 0) AS used_bytes
         FROM document_versions v
         JOIN documents d ON d.id = v.document_id
         WHERE v.organization_id = ? AND v.company_id = ? AND d.owner_id = ? AND d.deleted_at IS NULL`,
        [organizationId, companyId, userId]
    );

    let spaceUsageBytes = 0;
    let spaceQuotaBytes = 0;
    if (spaceId) {
        const [spaceRows] = await db.execute(
            `SELECT s.quota_bytes,
                    COALESCE((SELECT SUM(v.size_bytes)
                              FROM document_versions v
                              JOIN documents d ON d.id = v.document_id
                              WHERE d.space_id = s.id AND d.deleted_at IS NULL), 0) AS used_bytes
             FROM doc_spaces s WHERE s.id = ? LIMIT 1`,
            [spaceId]
        );
        if (spaceRows.length > 0) {
            spaceUsageBytes = Number(spaceRows[0].used_bytes || 0);
            spaceQuotaBytes = Number(spaceRows[0].quota_bytes || 0);
        }
    }

    const policy = await getEffectiveStoragePolicy({ organizationId, companyId, userId, departmentId });

    return {
        tenant_used_bytes: Number(tenantUsage[0]?.used_bytes || 0),
        user_used_bytes: Number(userUsage[0]?.used_bytes || 0),
        space_used_bytes: spaceUsageBytes,
        space_quota_bytes: spaceQuotaBytes,
        policy
    };
};

// ─── Folder Operations ──────────────────────────────────────────────────────

const createFolder = async ({ organizationId, companyId, spaceId, parentFolderId = null, name, createdBy }) => {
    let parentPath = "/";
    if (parentFolderId) {
        const [pRows] = await db.execute(
            `SELECT id, materialized_path FROM doc_folders WHERE id = ? AND space_id = ? AND deleted_at IS NULL LIMIT 1`,
            [parentFolderId, spaceId]
        );
        if (pRows.length === 0) {
            throw new Error("Parent folder not found in target space");
        }
        parentPath = pRows[0].materialized_path;
    }

    const [res] = await db.execute(
        `INSERT INTO doc_folders
            (organization_id, company_id, space_id, parent_folder_id, materialized_path, name, created_by)
         VALUES (?, ?, ?, ?, '/', ?, ?)`,
        [organizationId, companyId, spaceId, parentFolderId || null, name.trim(), createdBy]
    );
    const folderId = res.insertId;
    const newPath = `${parentPath}${folderId}/`;
    await db.execute(`UPDATE doc_folders SET materialized_path = ? WHERE id = ?`, [newPath, folderId]);

    const [rows] = await db.execute(`SELECT * FROM doc_folders WHERE id = ?`, [folderId]);
    return rows[0];
};

const getFolderBreadcrumbs = async (folderId) => {
    if (!folderId) return [];
    const [rows] = await db.execute(`SELECT materialized_path FROM doc_folders WHERE id = ? AND deleted_at IS NULL LIMIT 1`, [folderId]);
    if (rows.length === 0) return [];
    const ids = rows[0].materialized_path
        .split("/")
        .map((s) => Number(s))
        .filter((n) => n > 0);
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => "?").join(",");
    const [crumbs] = await db.execute(
        `SELECT id, name, parent_folder_id FROM doc_folders WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
        ids
    );
    const map = new Map(crumbs.map((c) => [c.id, c]));
    return ids.map((id) => map.get(id)).filter(Boolean);
};

const moveFolder = async ({ organizationId, companyId, folderId, targetParentFolderId }) => {
    const [srcRows] = await db.execute(
        `SELECT * FROM doc_folders WHERE id = ? AND organization_id = ? AND company_id = ? AND deleted_at IS NULL LIMIT 1`,
        [folderId, organizationId, companyId]
    );
    if (srcRows.length === 0) throw new Error("Folder not found");
    const src = srcRows[0];

    let targetPath = "/";
    if (targetParentFolderId) {
        if (Number(targetParentFolderId) === Number(folderId)) {
            throw new Error("Cannot move a folder into itself");
        }
        const [tgtRows] = await db.execute(
            `SELECT * FROM doc_folders WHERE id = ? AND space_id = ? AND deleted_at IS NULL LIMIT 1`,
            [targetParentFolderId, src.space_id]
        );
        if (tgtRows.length === 0) throw new Error("Target folder not found in this space");
        if (tgtRows[0].materialized_path.startsWith(src.materialized_path)) {
            throw new Error("Cannot move a folder into one of its descendants");
        }
        targetPath = tgtRows[0].materialized_path;
    }

    const oldPrefix = src.materialized_path;
    const newPrefix = `${targetPath}${src.id}/`;

    await db.execute(
        `UPDATE doc_folders SET parent_folder_id = ?, materialized_path = ? WHERE id = ?`,
        [targetParentFolderId || null, newPrefix, src.id]
    );

    const [descendants] = await db.execute(
        `SELECT id, materialized_path FROM doc_folders WHERE space_id = ? AND materialized_path LIKE ? AND id != ?`,
        [src.space_id, `${oldPrefix}%`, src.id]
    );
    for (const d of descendants) {
        const updatedPath = newPrefix + d.materialized_path.slice(oldPrefix.length);
        await db.execute(`UPDATE doc_folders SET materialized_path = ? WHERE id = ?`, [updatedPath, d.id]);
    }
};

// ─── Document CRUD, Versioning & Search ─────────────────────────────────────

const generateDocCode = async (organizationId) => {
    const year = new Date().getFullYear();
    for (let attempt = 0; attempt < 5; attempt++) {
        const rand = Math.floor(100000 + Math.random() * 900000);
        const code = `DOC-${year}-${organizationId}-${rand}`;
        const [existing] = await db.execute(
            `SELECT id FROM documents WHERE organization_id = ? AND doc_code = ? LIMIT 1`,
            [organizationId, code]
        );
        if (existing.length === 0) return code;
    }
    return `DOC-${year}-${organizationId}-${Date.now().toString().slice(-6)}`;
};

const createDocumentWithInitialVersion = async ({
    organizationId,
    companyId,
    spaceId,
    folderId,
    title,
    description,
    classificationKey = "internal",
    priority = "medium",
    labels = [],
    customMetadata = {},
    ownerId,
    departmentId = null,
    teamId = null,
    projectId = null,
    storageKey,
    originalFilename,
    mimeType,
    extension,
    sizeBytes,
    sha256Hash,
    isEncrypted = false,
    isPreviewSupported = false,
    status = "active",
    revisionNotes = "Initial upload"
}) => {
    const docCode = await generateDocCode(organizationId);
    const [docRes] = await db.execute(
        `INSERT INTO documents
            (organization_id, company_id, space_id, folder_id, doc_code, title, description,
             classification_key, priority, labels_json, custom_metadata_json, owner_id,
             department_id, team_id, project_id, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            organizationId,
            companyId,
            spaceId,
            folderId || null,
            docCode,
            title || originalFilename,
            description || null,
            classificationKey,
            priority,
            JSON.stringify(labels || []),
            JSON.stringify(customMetadata || {}),
            ownerId,
            departmentId,
            teamId,
            projectId,
            status
        ]
    );

    const documentId = docRes.insertId;
    const [verRes] = await db.execute(
        `INSERT INTO document_versions
            (organization_id, company_id, document_id, version_number, storage_key, original_filename,
             mime_type, extension, size_bytes, sha256_hash, is_encrypted, is_preview_supported,
             scan_status, revision_notes, uploaded_by)
         VALUES (?, ?, ?, '1.0', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            organizationId,
            companyId,
            documentId,
            storageKey,
            originalFilename,
            mimeType,
            extension,
            sizeBytes,
            sha256Hash,
            isEncrypted ? 1 : 0,
            isPreviewSupported ? 1 : 0,
            isPreviewSupported ? "clean" : "unsupported",
            revisionNotes,
            ownerId
        ]
    );

    const versionId = verRes.insertId;
    await db.execute(`UPDATE documents SET current_version_id = ? WHERE id = ?`, [versionId, documentId]);
    await db.execute(`UPDATE doc_spaces SET used_bytes = used_bytes + ? WHERE id = ?`, [sizeBytes, spaceId]);

    return { documentId, versionId, docCode };
};

const updateVersionScanResult = async ({ documentId, versionId, scanStatus, scanDetail }) => {
    await db.execute(
        `UPDATE document_versions SET scan_status = ?, scan_detail = ? WHERE id = ?`,
        [scanStatus, scanDetail || null, versionId]
    );
    const docStatus = scanStatus === "infected" ? "quarantined" : "active";
    await db.execute(`UPDATE documents SET status = ? WHERE id = ?`, [docStatus, documentId]);
};

const getDocumentById = async ({ organizationId, companyId, documentId }) => {
    const [rows] = await db.execute(
        `SELECT d.*,
                v.version_number,
                v.original_filename,
                v.mime_type,
                v.extension,
                v.size_bytes,
                v.is_encrypted,
                v.is_preview_supported,
                v.scan_status,
                v.scan_detail,
                v.created_at AS version_created_at,
                u.name AS owner_name,
                u.email AS owner_email,
                s.name AS space_name,
                s.space_type,
                f.name AS folder_name,
                cp.display_name AS classification_label,
                cp.badge_color AS classification_color
         FROM documents d
         LEFT JOIN document_versions v ON v.id = d.current_version_id
         LEFT JOIN users u ON u.id = d.owner_id
         LEFT JOIN doc_spaces s ON s.id = d.space_id
         LEFT JOIN doc_folders f ON f.id = d.folder_id
         LEFT JOIN doc_classification_policies cp
                ON cp.organization_id = d.organization_id
               AND cp.company_id = d.company_id
               AND cp.level_key = d.classification_key
         WHERE d.id = ? AND d.organization_id = ? AND d.company_id = ?
         LIMIT 1`,
        [documentId, organizationId, companyId]
    );
    return formatDocumentRow(rows[0]);
};

const buildUserDocAccessClause = (userId) => ({
    sql: `(
        d.owner_id = ?
        OR (s.space_type = 'personal' AND s.owner_user_id = ?)
        OR (s.space_type = 'department' AND (
            EXISTS (SELECT 1 FROM user_departments ud WHERE ud.department_id = s.department_id AND ud.user_id = ?)
            OR EXISTS (SELECT 1 FROM users u2 WHERE u2.id = ? AND u2.department_id = s.department_id)
        ))
        OR (s.space_type = 'team' AND (
            EXISTS (SELECT 1 FROM doc_team_members tm WHERE tm.team_id = s.team_id AND tm.user_id = ?)
            OR EXISTS (SELECT 1 FROM doc_teams dt WHERE dt.id = s.team_id AND dt.lead_user_id = ?)
        ))
        OR (s.space_type = 'project' AND (
            EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = s.project_id AND pm.user_id = ?)
            OR EXISTS (SELECT 1 FROM projects p2 WHERE p2.id = s.project_id AND p2.owner_id = ?)
        ))
        OR EXISTS (
            SELECT 1 FROM document_permissions dp
            LEFT JOIN users u_dp ON u_dp.id = ?
            WHERE dp.organization_id = d.organization_id AND dp.company_id = d.company_id
              AND dp.resource_type = 'document' AND dp.resource_id = d.id
              AND dp.revoked_at IS NULL AND (dp.expires_at IS NULL OR dp.expires_at > NOW())
              AND dp.can_view = 1
              AND (
                  (dp.principal_type = 'user' AND dp.principal_id = ?)
                  OR (dp.principal_type = 'user_type' AND dp.principal_id = u_dp.user_type_id)
                  OR (dp.principal_type = 'department' AND (
                      dp.principal_id = u_dp.department_id
                      OR EXISTS (SELECT 1 FROM user_departments ud2 WHERE ud2.user_id = ? AND ud2.department_id = dp.principal_id)
                  ))
                  OR (dp.principal_type = 'team' AND EXISTS (SELECT 1 FROM doc_team_members tm2 WHERE tm2.user_id = ? AND tm2.team_id = dp.principal_id))
                  OR (dp.principal_type = 'project' AND EXISTS (SELECT 1 FROM project_members pm2 WHERE pm2.user_id = ? AND pm2.project_id = dp.principal_id))
              )
        )
    )`,
    params: [userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, userId]
});

const listSpaceItems = async ({
    organizationId,
    companyId,
    spaceId,
    folderId = null,
    userId = null,
    isPrivileged = false,
    viewMode = "active", // active | archived | trash
    search = "",
    classificationKey = "",
    priority = "",
    label = "",
    mimeGroup = ""
}) => {
    const folders = [];
    if (viewMode === "active" && !search && !classificationKey && !priority && !label && !mimeGroup) {
        const [fRows] = await db.execute(
            `SELECT f.*, u.name AS created_by_name,
                    (SELECT COUNT(*) FROM documents d WHERE d.folder_id = f.id AND d.deleted_at IS NULL AND d.is_archived = 0) AS doc_count,
                    (SELECT COUNT(*) FROM doc_folders cf WHERE cf.parent_folder_id = f.id AND cf.deleted_at IS NULL) AS subfolder_count
             FROM doc_folders f
             LEFT JOIN users u ON u.id = f.created_by
             WHERE f.organization_id = ? AND f.company_id = ? AND f.space_id = ?
               AND ${folderId ? "f.parent_folder_id = ?" : "f.parent_folder_id IS NULL"}
               AND f.deleted_at IS NULL AND f.is_archived = 0
             ORDER BY f.name ASC`,
            folderId ? [organizationId, companyId, spaceId, folderId] : [organizationId, companyId, spaceId]
        );
        folders.push(...fRows);
    }

    const where = ["d.organization_id = ?", "d.company_id = ?"];
    const params = [organizationId, companyId];

    if (spaceId) {
        where.push("d.space_id = ?");
        params.push(spaceId);
    } else if (!isPrivileged && userId) {
        const accessClause = buildUserDocAccessClause(userId);
        where.push(accessClause.sql);
        params.push(...accessClause.params);
    }

    if (viewMode === "trash") {
        where.push("d.deleted_at IS NOT NULL");
    } else if (viewMode === "archived") {
        where.push("d.deleted_at IS NULL AND d.is_archived = 1");
    } else {
        where.push("d.deleted_at IS NULL AND d.is_archived = 0");
        if (!search && !classificationKey && !priority && !label && !mimeGroup) {
            if (folderId) {
                where.push("d.folder_id = ?");
                params.push(folderId);
            } else if (spaceId) {
                where.push("d.folder_id IS NULL");
            }
        }
    }

    if (search) {
        const term = `%${search.trim()}%`;
        where.push("(d.title LIKE ? OR d.doc_code LIKE ? OR d.description LIKE ? OR v.original_filename LIKE ? OR JSON_SEARCH(d.labels_json, 'one', ?) IS NOT NULL)");
        params.push(term, term, term, term, search.trim());
    }
    if (classificationKey) {
        where.push("d.classification_key = ?");
        params.push(classificationKey);
    }
    if (priority) {
        where.push("d.priority = ?");
        params.push(priority);
    }
    if (label) {
        where.push("JSON_CONTAINS(d.labels_json, JSON_QUOTE(?))");
        params.push(label);
    }
    if (mimeGroup === "pdf") {
        where.push("v.extension = '.pdf'");
    } else if (mimeGroup === "image") {
        where.push("v.mime_type LIKE 'image/%'");
    } else if (mimeGroup === "office") {
        where.push("v.extension IN ('.doc','.docx','.xls','.xlsx','.ppt','.pptx')");
    } else if (mimeGroup === "unsupported") {
        where.push("v.is_preview_supported = 0");
    }

    const [docRows] = await db.execute(
        `SELECT d.*,
                v.version_number,
                v.original_filename,
                v.mime_type,
                v.extension,
                v.size_bytes,
                v.is_preview_supported,
                v.scan_status,
                u.name AS owner_name,
                s.name AS space_name,
                s.space_type,
                cp.display_name AS classification_label,
                cp.badge_color AS classification_color
         FROM documents d
         LEFT JOIN document_versions v ON v.id = d.current_version_id
         LEFT JOIN users u ON u.id = d.owner_id
         LEFT JOIN doc_spaces s ON s.id = d.space_id
         LEFT JOIN doc_classification_policies cp
                ON cp.organization_id = d.organization_id
               AND cp.company_id = d.company_id
               AND cp.level_key = d.classification_key
         WHERE ${where.join(" AND ")}
         ORDER BY d.updated_at DESC
         LIMIT 200`,
        params
    );

    return {
        folders,
        documents: docRows.map(formatDocumentRow)
    };
};

const searchAllAccessibleDocuments = async ({
    organizationId,
    companyId,
    userId,
    isPrivileged,
    query = "",
    spaceType = "",
    classificationKey = "",
    priority = "",
    label = "",
    mimeGroup = "",
    viewMode = "active",
    dateFrom = "",
    dateTo = ""
}) => {
    const where = ["d.organization_id = ?", "d.company_id = ?"];
    const params = [organizationId, companyId];

    if (!isPrivileged) {
        const accessClause = buildUserDocAccessClause(userId);
        where.push(accessClause.sql);
        params.push(...accessClause.params);
    }

    if (viewMode === "trash") {
        where.push("d.deleted_at IS NOT NULL");
    } else if (viewMode === "archived") {
        where.push("d.deleted_at IS NULL AND d.is_archived = 1");
    } else if (viewMode === "all") {
        where.push("d.deleted_at IS NULL");
    } else {
        where.push("d.deleted_at IS NULL AND d.is_archived = 0");
    }

    if (query.trim()) {
        const term = `%${query.trim()}%`;
        where.push("(d.title LIKE ? OR d.doc_code LIKE ? OR d.description LIKE ? OR v.original_filename LIKE ?)");
        params.push(term, term, term, term);
    }
    if (spaceType) {
        where.push("s.space_type = ?");
        params.push(spaceType);
    }
    if (classificationKey) {
        where.push("d.classification_key = ?");
        params.push(classificationKey);
    }
    if (priority) {
        where.push("d.priority = ?");
        params.push(priority);
    }
    if (label) {
        where.push("JSON_CONTAINS(d.labels_json, JSON_QUOTE(?))");
        params.push(label);
    }
    if (mimeGroup === "pdf") where.push("v.extension = '.pdf'");
    if (mimeGroup === "image") where.push("v.mime_type LIKE 'image/%'");
    if (mimeGroup === "office") where.push("v.extension IN ('.doc','.docx','.xls','.xlsx','.ppt','.pptx')");
    if (mimeGroup === "unsupported") where.push("v.is_preview_supported = 0");
    if (dateFrom) {
        where.push("DATE(d.created_at) >= ?");
        params.push(dateFrom);
    }
    if (dateTo) {
        where.push("DATE(d.created_at) <= ?");
        params.push(dateTo);
    }

    const [rows] = await db.execute(
        `SELECT d.*,
                v.version_number,
                v.original_filename,
                v.mime_type,
                v.extension,
                v.size_bytes,
                v.is_preview_supported,
                v.scan_status,
                u.name AS owner_name,
                s.name AS space_name,
                s.space_type,
                cp.display_name AS classification_label,
                cp.badge_color AS classification_color
         FROM documents d
         JOIN doc_spaces s ON s.id = d.space_id
         LEFT JOIN document_versions v ON v.id = d.current_version_id
         LEFT JOIN users u ON u.id = d.owner_id
         LEFT JOIN doc_classification_policies cp
                ON cp.organization_id = d.organization_id
               AND cp.company_id = d.company_id
               AND cp.level_key = d.classification_key
         WHERE ${where.join(" AND ")}
         ORDER BY d.updated_at DESC
         LIMIT 200`,
        params
    );

    return rows.map(formatDocumentRow);
};

const updateDocumentMetadata = async ({
    organizationId,
    companyId,
    documentId,
    title,
    description,
    classificationKey,
    priority,
    labels,
    customMetadata
}) => {
    const sets = [];
    const params = [];
    if (title !== undefined) {
        sets.push("title = ?");
        params.push(String(title).trim());
    }
    if (description !== undefined) {
        sets.push("description = ?");
        params.push(description);
    }
    if (classificationKey !== undefined) {
        sets.push("classification_key = ?");
        params.push(classificationKey);
    }
    if (priority !== undefined) {
        sets.push("priority = ?");
        params.push(priority);
    }
    if (labels !== undefined) {
        sets.push("labels_json = ?");
        params.push(JSON.stringify(Array.isArray(labels) ? labels : []));
    }
    if (customMetadata !== undefined) {
        sets.push("custom_metadata_json = ?");
        params.push(JSON.stringify(customMetadata || {}));
    }
    if (sets.length === 0) return;

    params.push(documentId, organizationId, companyId);
    await db.execute(
        `UPDATE documents SET ${sets.join(", ")} WHERE id = ? AND organization_id = ? AND company_id = ?`,
        params
    );
};

const moveDocumentToFolder = async ({ organizationId, companyId, documentId, targetSpaceId, targetFolderId }) => {
    const [docRows] = await db.execute(
        `SELECT space_id FROM documents WHERE id = ? AND organization_id = ? AND company_id = ? LIMIT 1`,
        [documentId, organizationId, companyId]
    );
    const oldSpaceId = docRows[0]?.space_id;

    await db.execute(
        `UPDATE documents SET space_id = ?, folder_id = ? WHERE id = ? AND organization_id = ? AND company_id = ?`,
        [targetSpaceId, targetFolderId || null, documentId, organizationId, companyId]
    );

    if (oldSpaceId && Number(oldSpaceId) !== Number(targetSpaceId)) {
        const [szRows] = await db.execute(
            `SELECT COALESCE(SUM(size_bytes), 0) AS total_bytes FROM document_versions WHERE document_id = ?`,
            [documentId]
        );
        const bytes = Number(szRows[0]?.total_bytes || 0);
        if (bytes > 0) {
            await db.execute(`UPDATE doc_spaces SET used_bytes = GREATEST(0, used_bytes - ?) WHERE id = ?`, [bytes, oldSpaceId]);
            await db.execute(`UPDATE doc_spaces SET used_bytes = used_bytes + ? WHERE id = ?`, [bytes, targetSpaceId]);
        }
    }
};

const archiveDocument = async ({ organizationId, companyId, documentId, userId, archived = true }) => {
    await db.execute(
        `UPDATE documents
         SET is_archived = ?, archived_at = ?, archived_by = ?, status = ?
         WHERE id = ? AND organization_id = ? AND company_id = ? AND deleted_at IS NULL`,
        [archived ? 1 : 0, archived ? new Date() : null, archived ? userId : null, archived ? "archived" : "active", documentId, organizationId, companyId]
    );
};

const softDeleteDocument = async ({ organizationId, companyId, documentId, userId }) => {
    await db.execute(
        `UPDATE documents
         SET deleted_at = NOW(), deleted_by = ?, purge_after_at = DATE_ADD(NOW(), INTERVAL 30 DAY)
         WHERE id = ? AND organization_id = ? AND company_id = ?`,
        [userId, documentId, organizationId, companyId]
    );
};

const restoreDocument = async ({ organizationId, companyId, documentId }) => {
    await db.execute(
        `UPDATE documents
         SET deleted_at = NULL, deleted_by = NULL, purge_after_at = NULL, is_archived = 0, archived_at = NULL, status = 'active'
         WHERE id = ? AND organization_id = ? AND company_id = ?`,
        [documentId, organizationId, companyId]
    );
};

const permanentlyPurgeDocument = async ({ organizationId, companyId, documentId }) => {
    const [versions] = await db.execute(
        `SELECT storage_key, size_bytes FROM document_versions WHERE document_id = ?`,
        [documentId]
    );
    const [docRows] = await db.execute(
        `SELECT space_id FROM documents WHERE id = ? AND organization_id = ? AND company_id = ? LIMIT 1`,
        [documentId, organizationId, companyId]
    );
    if (docRows.length === 0) return;

    let reclaimed = 0;
    for (const v of versions) {
        await secureDeleteVaultObject(v.storage_key);
        reclaimed += Number(v.size_bytes || 0);
    }

    await db.execute(`DELETE FROM documents WHERE id = ? AND organization_id = ? AND company_id = ?`, [
        documentId,
        organizationId,
        companyId
    ]);
    await db.execute(`UPDATE doc_spaces SET used_bytes = GREATEST(0, used_bytes - ?) WHERE id = ?`, [
        reclaimed,
        docRows[0].space_id
    ]);
};

const listClassifications = async ({ organizationId, companyId }) => {
    await ensureDefaultClassifications(organizationId, companyId);
    const [rows] = await db.execute(
        `SELECT * FROM doc_classification_policies
         WHERE organization_id = ? AND company_id = ?
         ORDER BY rank_order ASC`,
        [organizationId, companyId]
    );
    return rows;
};

module.exports = {
    initDocumentTables,
    ensureDefaultClassifications,
    ensurePersonalSpace,
    getAccessibleSpaces,
    canUserAccessSpace,
    listTeams,
    createTeamWithSpace,
    getEffectiveStoragePolicy,
    listStoragePolicies,
    upsertStoragePolicy,
    getQuotaSummary,
    createFolder,
    getFolderBreadcrumbs,
    moveFolder,
    createDocumentWithInitialVersion,
    updateVersionScanResult,
    getDocumentById,
    listSpaceItems,
    searchAllAccessibleDocuments,
    buildUserDocAccessClause,
    updateDocumentMetadata,
    moveDocumentToFolder,
    archiveDocument,
    softDeleteDocument,
    restoreDocument,
    permanentlyPurgeDocument,
    listClassifications
};
