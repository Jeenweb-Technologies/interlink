const db = require("../config/db.js");
const { getCurrentTenant } = require("../config/tenantContext.js");

// Safe column addition helper
const ensureColumn = async (tableName, columnName, columnDef) => {
    try {
        const [rows] = await db.execute(`
            SELECT COLUMN_NAME 
            FROM INFORMATION_SCHEMA.COLUMNS 
            WHERE TABLE_SCHEMA = DATABASE() 
              AND TABLE_NAME = ? 
              AND COLUMN_NAME = ?
        `, [tableName, columnName]);

        if (rows.length === 0) {
            await db.execute(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${columnDef}`);
            console.log(`Added column ${columnName} to ${tableName}`);
        }
    } catch (err) {
        if (!err.message.includes("Duplicate column name")) {
            console.error(`Error ensuring column ${columnName} in ${tableName}:`, err.message);
        }
    }
};

const isUserGlobalAdminRole = (role) => {
    const r = (role || "").toLowerCase();
    return r === "admin" || r === "super admin" || r === "super_admin" || r === "developer";
};

const ensuredPermissionSchemaPromises = new Map();

/**
 * Lazily ensure newly added chat permission columns exist on existing tenant DBs.
 * Cached per tenant per process so steady-state requests incur zero extra queries.
 */
const ensureChatPermissionColumns = async () => {
    const tenant = getCurrentTenant();
    const cacheKey = tenant ? `tenant_${tenant.id || tenant.slug || tenant.db_name}` : "default";
    if (!ensuredPermissionSchemaPromises.has(cacheKey)) {
        const promise = (async () => {
            await ensureColumn("chat_user_type_permissions", "can_send_messages", "BOOLEAN DEFAULT TRUE");
            await ensureColumn("chat_user_type_permissions", "can_download_files", "BOOLEAN DEFAULT TRUE");
            await ensureColumn("chat_user_department_permissions", "can_send_messages", "BOOLEAN DEFAULT NULL");
            await ensureColumn("chat_user_department_permissions", "can_download_files", "BOOLEAN DEFAULT NULL");
            await ensureColumn("chat_department_permissions", "can_send_messages", "BOOLEAN DEFAULT NULL");
            await ensureColumn("chat_department_permissions", "can_download_files", "BOOLEAN DEFAULT NULL");
        })().catch((err) => {
            ensuredPermissionSchemaPromises.delete(cacheKey);
            throw err;
        });
        ensuredPermissionSchemaPromises.set(cacheKey, promise);
    }
    return ensuredPermissionSchemaPromises.get(cacheKey);
};

/**
 * Initialize Chat Schema and Tables
 */
const createChatTables = async () => {
    // 1. Conversations Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS chat_conversations (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_id INT DEFAULT 1,
            type ENUM('DIRECT', 'GROUP', 'BROADCAST') NOT NULL DEFAULT 'DIRECT',
            title VARCHAR(150) NULL,
            description VARCHAR(255) NULL,
            avatar_url VARCHAR(255) NULL,
            is_admin_only BOOLEAN DEFAULT FALSE,
            broadcast_priority ENUM('NORMAL', 'URGENT', 'COMPANY_UPDATE', 'POLICY_CHANGE') DEFAULT 'NORMAL',
            target_department_id INT NULL,
            project_id INT NULL,
            historic_access_on_remove VARCHAR(50) DEFAULT 'VISIBLE',
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            last_message_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_cc_company (company_id),
            INDEX idx_cc_type (type)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Participants Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS chat_participants (
            id INT AUTO_INCREMENT PRIMARY KEY,
            conversation_id INT NOT NULL,
            user_id INT NOT NULL,
            role ENUM('ADMIN', 'MEMBER') DEFAULT 'MEMBER',
            status ENUM('ACTIVE', 'REMOVED') DEFAULT 'ACTIVE',
            removed_at TIMESTAMP NULL,
            last_read_message_id INT DEFAULT 0,
            last_read_at TIMESTAMP NULL,
            is_muted BOOLEAN DEFAULT FALSE,
            is_pinned BOOLEAN DEFAULT FALSE,
            joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_conv_user (conversation_id, user_id),
            INDEX idx_cp_user (user_id),
            INDEX idx_cp_conv (conversation_id),
            FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Messages Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS chat_messages (
            id INT AUTO_INCREMENT PRIMARY KEY,
            conversation_id INT NOT NULL,
            sender_id INT NOT NULL,
            message_text TEXT NULL,
            message_type ENUM('TEXT', 'IMAGE', 'FILE', 'SYSTEM', 'KB_ARTICLE') DEFAULT 'TEXT',
            file_url VARCHAR(255) NULL,
            file_name VARCHAR(255) NULL,
            file_size INT NULL,
            file_mime VARCHAR(100) NULL,
            parent_message_id INT NULL,
            is_pinned BOOLEAN DEFAULT FALSE,
            is_announcement BOOLEAN DEFAULT FALSE,
            announcement_title VARCHAR(200) NULL,
            announcement_priority ENUM('NORMAL', 'URGENT', 'COMPANY_UPDATE', 'POLICY_CHANGE') DEFAULT 'NORMAL',
            publish_at TIMESTAMP NULL,
            announcement_expiry TIMESTAMP NULL,
            mentions JSON DEFAULT NULL,
            is_edited BOOLEAN DEFAULT FALSE,
            edited_at TIMESTAMP NULL,
            is_deleted BOOLEAN DEFAULT FALSE,
            deleted_at TIMESTAMP NULL,
            reactions JSON DEFAULT NULL,
            metadata JSON DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_cm_conv (conversation_id),
            INDEX idx_cm_sender (sender_id),
            INDEX idx_cm_created (created_at),
            FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id) ON DELETE CASCADE,
            FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Ensure all modern columns exist on chat_messages
    await ensureColumn("chat_messages", "parent_message_id", "INT NULL");
    await ensureColumn("chat_messages", "is_pinned", "BOOLEAN DEFAULT FALSE");
    await ensureColumn("chat_messages", "is_announcement", "BOOLEAN DEFAULT FALSE");
    await ensureColumn("chat_messages", "announcement_title", "VARCHAR(200) NULL");
    await ensureColumn("chat_messages", "announcement_priority", "ENUM('NORMAL', 'URGENT', 'COMPANY_UPDATE', 'POLICY_CHANGE') DEFAULT 'NORMAL'");
    await ensureColumn("chat_messages", "publish_at", "TIMESTAMP NULL");
    await ensureColumn("chat_messages", "announcement_expiry", "TIMESTAMP NULL");
    await ensureColumn("chat_messages", "mentions", "JSON DEFAULT NULL");
    await ensureColumn("chat_messages", "is_edited", "BOOLEAN DEFAULT FALSE");
    await ensureColumn("chat_messages", "edited_at", "TIMESTAMP NULL");
    await ensureColumn("chat_messages", "is_deleted", "BOOLEAN DEFAULT FALSE");
    await ensureColumn("chat_messages", "deleted_at", "TIMESTAMP NULL");
    await ensureColumn("chat_messages", "reactions", "JSON DEFAULT NULL");
    await ensureColumn("chat_messages", "file_url", "VARCHAR(255) NULL");
    await ensureColumn("chat_messages", "file_name", "VARCHAR(255) NULL");
    await ensureColumn("chat_messages", "file_size", "INT NULL");
    await ensureColumn("chat_messages", "file_mime", "VARCHAR(100) NULL");
    await ensureColumn("chat_messages", "metadata", "JSON DEFAULT NULL");
    await ensureColumn("chat_messages", "synced_announcement_id", "INT NULL");
    try {
        await db.execute("ALTER TABLE chat_messages MODIFY COLUMN message_type ENUM('TEXT', 'IMAGE', 'FILE', 'SYSTEM', 'KB_ARTICLE') DEFAULT 'TEXT'");
    } catch (_) {}

    // Ensure columns on chat_conversations
    await ensureColumn("chat_conversations", "company_id", "INT DEFAULT 1");
    await ensureColumn("chat_conversations", "type", "ENUM('DIRECT', 'GROUP', 'BROADCAST') NOT NULL DEFAULT 'DIRECT'");
    await ensureColumn("chat_conversations", "title", "VARCHAR(150) NULL");
    await ensureColumn("chat_conversations", "description", "VARCHAR(255) NULL");
    await ensureColumn("chat_conversations", "avatar_url", "VARCHAR(255) NULL");
    await ensureColumn("chat_conversations", "is_admin_only", "BOOLEAN DEFAULT FALSE");
    await ensureColumn("chat_conversations", "broadcast_priority", "ENUM('NORMAL', 'URGENT', 'COMPANY_UPDATE', 'POLICY_CHANGE') DEFAULT 'NORMAL'");
    await ensureColumn("chat_conversations", "target_department_id", "INT NULL");
    await ensureColumn("chat_conversations", "project_id", "INT NULL");
    await ensureColumn("chat_conversations", "historic_access_on_remove", "VARCHAR(50) DEFAULT 'VISIBLE'");
    await ensureColumn("chat_conversations", "created_by", "INT NULL");
    await ensureColumn("chat_conversations", "last_message_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP");

    // Ensure columns on chat_participants
    await ensureColumn("chat_participants", "role", "ENUM('ADMIN', 'MEMBER') DEFAULT 'MEMBER'");
    await ensureColumn("chat_participants", "status", "ENUM('ACTIVE', 'REMOVED') DEFAULT 'ACTIVE'");
    await ensureColumn("chat_participants", "removed_at", "TIMESTAMP NULL");
    await ensureColumn("chat_participants", "last_read_message_id", "INT DEFAULT 0");
    await ensureColumn("chat_participants", "last_read_at", "TIMESTAMP NULL");
    await ensureColumn("chat_participants", "is_muted", "BOOLEAN DEFAULT FALSE");
    await ensureColumn("chat_participants", "is_pinned", "BOOLEAN DEFAULT FALSE");

    // 4. Chat Settings Table (Company Governance Master)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS chat_settings (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_id INT DEFAULT 1,
            allow_direct_messaging BOOLEAN DEFAULT TRUE,
            allow_group_creation VARCHAR(50) DEFAULT 'ALL',
            allow_broadcast_creation VARCHAR(50) DEFAULT 'ADMIN_ONLY',
            allow_file_sharing BOOLEAN DEFAULT TRUE,
            allow_file_downloads BOOLEAN DEFAULT TRUE,
            max_file_size_mb INT DEFAULT 25,
            cross_department_chat BOOLEAN DEFAULT TRUE,
            read_receipts_enabled BOOLEAN DEFAULT TRUE,
            typing_indicators_enabled BOOLEAN DEFAULT TRUE,
            presence_enabled BOOLEAN DEFAULT TRUE,
            chat_watermark_enabled BOOLEAN DEFAULT TRUE,
            default_historic_access VARCHAR(20) DEFAULT 'VISIBLE',
            message_retention_days INT DEFAULT 0,
            legal_hold_enabled BOOLEAN DEFAULT FALSE,
            allow_message_editing BOOLEAN DEFAULT TRUE,
            allow_message_deletion BOOLEAN DEFAULT TRUE,
            allow_chat_export BOOLEAN DEFAULT TRUE,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_cs_company (company_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Ensure columns on chat_settings
    await ensureColumn("chat_settings", "allow_file_downloads", "BOOLEAN DEFAULT TRUE");
    await ensureColumn("chat_settings", "presence_enabled", "BOOLEAN DEFAULT TRUE");
    await ensureColumn("chat_settings", "chat_watermark_enabled", "BOOLEAN DEFAULT TRUE");
    await ensureColumn("chat_settings", "default_historic_access", "VARCHAR(20) DEFAULT 'VISIBLE'");
    await ensureColumn("chat_settings", "message_retention_days", "INT DEFAULT 0");
    await ensureColumn("chat_settings", "legal_hold_enabled", "BOOLEAN DEFAULT FALSE");
    await ensureColumn("chat_settings", "allow_message_editing", "BOOLEAN DEFAULT TRUE");
    await ensureColumn("chat_settings", "allow_message_deletion", "BOOLEAN DEFAULT TRUE");
    await ensureColumn("chat_settings", "allow_chat_export", "BOOLEAN DEFAULT TRUE");

    // 5. Chat User Type Permissions Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS chat_user_type_permissions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_id INT DEFAULT 1,
            user_type_id INT NOT NULL,
            can_send_messages BOOLEAN DEFAULT TRUE,
            can_direct_chat BOOLEAN DEFAULT TRUE,
            can_create_group BOOLEAN DEFAULT TRUE,
            can_create_broadcast BOOLEAN DEFAULT FALSE,
            can_send_files BOOLEAN DEFAULT TRUE,
            can_download_files BOOLEAN DEFAULT TRUE,
            UNIQUE KEY uq_cutp (company_id, user_type_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    await ensureColumn("chat_user_type_permissions", "can_send_messages", "BOOLEAN DEFAULT TRUE");
    await ensureColumn("chat_user_type_permissions", "can_download_files", "BOOLEAN DEFAULT TRUE");

    // 6. User Specific Department Communication Permissions Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS chat_user_department_permissions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_id INT DEFAULT 1,
            user_id INT NOT NULL,
            chat_scope ENUM('INHERIT_DEPT', 'DEPARTMENT_ONLY', 'MULTI_DEPARTMENT', 'COMPANY_WIDE') NOT NULL DEFAULT 'INHERIT_DEPT',
            allowed_department_ids JSON DEFAULT NULL,
            can_send_messages BOOLEAN DEFAULT NULL,
            can_direct_chat BOOLEAN DEFAULT NULL,
            can_create_group BOOLEAN DEFAULT NULL,
            can_create_broadcast BOOLEAN DEFAULT NULL,
            can_send_files BOOLEAN DEFAULT NULL,
            can_download_files BOOLEAN DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_cudp_user (user_id),
            INDEX idx_cudp_company (company_id),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    await ensureColumn("chat_user_department_permissions", "can_send_messages", "BOOLEAN DEFAULT NULL");
    await ensureColumn("chat_user_department_permissions", "can_download_files", "BOOLEAN DEFAULT NULL");
    try {
        await db.execute(`
            ALTER TABLE chat_user_department_permissions
            MODIFY COLUMN chat_scope ENUM('INHERIT_DEPT', 'DEPARTMENT_ONLY', 'MULTI_DEPARTMENT', 'COMPANY_WIDE') NOT NULL DEFAULT 'INHERIT_DEPT',
            MODIFY COLUMN can_send_messages BOOLEAN NULL DEFAULT NULL,
            MODIFY COLUMN can_direct_chat BOOLEAN NULL DEFAULT NULL,
            MODIFY COLUMN can_create_group BOOLEAN NULL DEFAULT NULL,
            MODIFY COLUMN can_create_broadcast BOOLEAN NULL DEFAULT NULL,
            MODIFY COLUMN can_send_files BOOLEAN NULL DEFAULT NULL,
            MODIFY COLUMN can_download_files BOOLEAN NULL DEFAULT NULL
        `);
    } catch (_) {}

    // 6b. Department-Level Chat Rules & Cross-Department Matrix Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS chat_department_permissions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_id INT DEFAULT 1,
            department_id INT NOT NULL,
            allow_internal_chat BOOLEAN DEFAULT TRUE,
            cross_dept_scope ENUM('NONE', 'SELECTED', 'ALL') NOT NULL DEFAULT 'NONE',
            allowed_department_ids JSON DEFAULT NULL,
            can_send_messages BOOLEAN DEFAULT NULL,
            can_direct_chat BOOLEAN DEFAULT NULL,
            can_create_group BOOLEAN DEFAULT NULL,
            can_create_broadcast BOOLEAN DEFAULT NULL,
            can_send_files BOOLEAN DEFAULT NULL,
            can_download_files BOOLEAN DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_cdp_company_dept (company_id, department_id),
            INDEX idx_cdp_company (company_id),
            FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    await ensureColumn("chat_department_permissions", "can_send_messages", "BOOLEAN DEFAULT NULL");

    // 7. Announcement Acknowledgements Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS chat_announcement_acknowledgements (
            id INT AUTO_INCREMENT PRIMARY KEY,
            message_id INT NOT NULL,
            user_id INT NOT NULL,
            acknowledged_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_ack_msg_user (message_id, user_id),
            FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 8. Message Moderation & Abuse Reports Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS chat_message_reports (
            id INT AUTO_INCREMENT PRIMARY KEY,
            message_id INT NOT NULL,
            reporter_id INT NOT NULL,
            reason VARCHAR(255) NOT NULL,
            status ENUM('PENDING', 'REVIEWED', 'DISMISSED', 'DELETED') DEFAULT 'PENDING',
            moderator_id INT NULL,
            resolution_note VARCHAR(255) NULL,
            moderated_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_cmr_status (status),
            FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE,
            FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    await ensureColumn("chat_message_reports", "resolution_note", "VARCHAR(255) NULL");
    await ensureColumn("users", "last_active_at", "TIMESTAMP NULL");

    // 8b. Personal Message Bookmarks Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS chat_message_bookmarks (
            id INT AUTO_INCREMENT PRIMARY KEY,
            user_id INT NOT NULL,
            message_id INT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_cmb_user_msg (user_id, message_id),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Ensure default settings exist for company 1
    try {
        const [settingsRows] = await db.execute("SELECT id FROM chat_settings WHERE company_id = 1");
        if (settingsRows.length === 0) {
            await db.execute(`
                INSERT INTO chat_settings (company_id, allow_direct_messaging, allow_group_creation, allow_broadcast_creation, allow_file_sharing, allow_file_downloads, max_file_size_mb, cross_department_chat, read_receipts_enabled, typing_indicators_enabled, presence_enabled, chat_watermark_enabled, default_historic_access)
                VALUES (1, TRUE, 'ALL', 'ADMIN_ONLY', TRUE, TRUE, 25, TRUE, TRUE, TRUE, TRUE, TRUE, 'VISIBLE')
            `);
        }
    } catch (e) {
        console.warn("Could not seed default chat settings:", e.message);
    }

    // Ensure default Company Announcements broadcast channel exists
    try {
        const [annRows] = await db.execute("SELECT id FROM chat_conversations WHERE company_id = 1 AND type = 'BROADCAST' LIMIT 1");
        if (annRows.length === 0) {
            const [res] = await db.execute(`
                INSERT INTO chat_conversations (company_id, type, title, description, is_admin_only, broadcast_priority)
                VALUES (1, 'BROADCAST', 'Company Announcements', 'Official corporate updates, executive notices, and bulletins', TRUE, 'COMPANY_UPDATE')
            `);
            const convId = res.insertId;

            const [users] = await db.execute("SELECT id, role FROM users WHERE active = TRUE");
            for (const u of users) {
                const pRole = isUserGlobalAdminRole(u.role) ? 'ADMIN' : 'MEMBER';
                await db.execute(
                    "INSERT IGNORE INTO chat_participants (conversation_id, user_id, role, status) VALUES (?, ?, ?, 'ACTIVE')",
                    [convId, u.id, pRole]
                );
            }

            const adminUser = users.find(u => isUserGlobalAdminRole(u.role)) || users[0];
            if (adminUser) {
                await db.execute(`
                    INSERT INTO chat_messages (conversation_id, sender_id, message_text, message_type, is_announcement, announcement_title, announcement_priority)
                    VALUES (?, ?, 'Welcome to the official Interlink Company Announcements broadcast channel. High-visibility company updates and governance bulletins will be published here.', 'SYSTEM', TRUE, 'Welcome to Company Announcements', 'COMPANY_UPDATE')
                `, [convId, adminUser.id]);
            }
        }
    } catch (e) {
        console.warn("Could not seed announcement channel:", e.message);
    }

    console.log("Chat tables initialized and ready.");
};

/**
 * Get normalized global chat settings for a company
 */
const getChatSettings = async (companyId = 1) => {
    const [rows] = await db.execute("SELECT * FROM chat_settings WHERE company_id = ?", [companyId]);
    const row = rows[0] || {};
    return {
        company_id: companyId,
        allow_direct_messaging: row.allow_direct_messaging !== undefined ? Boolean(row.allow_direct_messaging) : true,
        allow_group_creation: row.allow_group_creation || 'ALL',
        allow_broadcast_creation: row.allow_broadcast_creation || 'ADMIN_ONLY',
        allow_file_sharing: row.allow_file_sharing !== undefined ? Boolean(row.allow_file_sharing) : true,
        allow_file_downloads: row.allow_file_downloads !== undefined ? Boolean(row.allow_file_downloads) : true,
        max_file_size_mb: Number(row.max_file_size_mb || 25),
        cross_department_chat: row.cross_department_chat !== undefined ? Boolean(row.cross_department_chat) : true,
        read_receipts_enabled: row.read_receipts_enabled !== undefined ? Boolean(row.read_receipts_enabled) : true,
        typing_indicators_enabled: row.typing_indicators_enabled !== undefined ? Boolean(row.typing_indicators_enabled) : true,
        presence_enabled: row.presence_enabled !== undefined ? Boolean(row.presence_enabled) : true,
        chat_watermark_enabled: row.chat_watermark_enabled !== undefined ? Boolean(row.chat_watermark_enabled) : true,
        default_historic_access: row.default_historic_access || 'VISIBLE',
        message_retention_days: Number(row.message_retention_days || 0),
        legal_hold_enabled: row.legal_hold_enabled !== undefined ? Boolean(row.legal_hold_enabled) : false,
        allow_message_editing: row.allow_message_editing !== undefined ? Boolean(row.allow_message_editing) : true,
        allow_message_deletion: row.allow_message_deletion !== undefined ? Boolean(row.allow_message_deletion) : true,
        allow_chat_export: row.allow_chat_export !== undefined ? Boolean(row.allow_chat_export) : true
    };
};

/**
 * Update chat settings for company (safe parameterized UPSERT)
 */
const updateChatSettings = async (companyId = 1, data) => {
    const current = await getChatSettings(companyId);
    const merged = {
        allow_direct_messaging: data.allow_direct_messaging !== undefined ? (data.allow_direct_messaging ? 1 : 0) : (current.allow_direct_messaging ? 1 : 0),
        allow_group_creation: data.allow_group_creation ?? current.allow_group_creation,
        allow_broadcast_creation: data.allow_broadcast_creation ?? current.allow_broadcast_creation,
        allow_file_sharing: data.allow_file_sharing !== undefined ? (data.allow_file_sharing ? 1 : 0) : (current.allow_file_sharing ? 1 : 0),
        allow_file_downloads: data.allow_file_downloads !== undefined ? (data.allow_file_downloads ? 1 : 0) : (current.allow_file_downloads ? 1 : 0),
        max_file_size_mb: Math.max(1, Math.min(100, parseInt(data.max_file_size_mb ?? current.max_file_size_mb, 10) || 25)),
        cross_department_chat: data.cross_department_chat !== undefined ? (data.cross_department_chat ? 1 : 0) : (current.cross_department_chat ? 1 : 0),
        read_receipts_enabled: data.read_receipts_enabled !== undefined ? (data.read_receipts_enabled ? 1 : 0) : (current.read_receipts_enabled ? 1 : 0),
        typing_indicators_enabled: data.typing_indicators_enabled !== undefined ? (data.typing_indicators_enabled ? 1 : 0) : (current.typing_indicators_enabled ? 1 : 0),
        presence_enabled: data.presence_enabled !== undefined ? (data.presence_enabled ? 1 : 0) : (current.presence_enabled ? 1 : 0),
        chat_watermark_enabled: data.chat_watermark_enabled !== undefined ? (data.chat_watermark_enabled ? 1 : 0) : (current.chat_watermark_enabled ? 1 : 0),
        default_historic_access: (data.default_historic_access === 'HIDDEN' ? 'HIDDEN' : 'VISIBLE'),
        message_retention_days: Math.max(0, Math.min(3650, parseInt(data.message_retention_days ?? current.message_retention_days, 10) || 0)),
        legal_hold_enabled: data.legal_hold_enabled !== undefined ? (data.legal_hold_enabled ? 1 : 0) : (current.legal_hold_enabled ? 1 : 0),
        allow_message_editing: data.allow_message_editing !== undefined ? (data.allow_message_editing ? 1 : 0) : (current.allow_message_editing ? 1 : 0),
        allow_message_deletion: data.allow_message_deletion !== undefined ? (data.allow_message_deletion ? 1 : 0) : (current.allow_message_deletion ? 1 : 0),
        allow_chat_export: data.allow_chat_export !== undefined ? (data.allow_chat_export ? 1 : 0) : (current.allow_chat_export ? 1 : 0)
    };

    const cols = Object.keys(merged);
    const placeholders = cols.map(() => '?').join(', ');
    const updateClause = cols.map(c => `${c} = VALUES(${c})`).join(', ');
    const vals = cols.map(c => merged[c]);

    await db.execute(
        `INSERT INTO chat_settings (company_id, ${cols.join(', ')}) VALUES (?, ${placeholders}) ON DUPLICATE KEY UPDATE ${updateClause}`,
        [companyId, ...vals]
    );

    return await getChatSettings(companyId);
};

const parseJsonIdList = (val) => {
    if (!val) return [];
    try {
        const arr = typeof val === "string" ? JSON.parse(val) : val;
        return Array.isArray(arr) ? [...new Set(arr.map(Number).filter((n) => Number.isFinite(n) && n > 0))] : [];
    } catch (_) {
        return [];
    }
};

/**
 * Resolve all assigned department IDs for a user (primary users.department_id + user_departments junction)
 */
const getUserEffectiveDepartmentIds = async (userId) => {
    const [uRows] = await db.execute("SELECT department_id FROM users WHERE id = ?", [userId]);
    const ids = new Set();
    if (uRows[0]?.department_id) ids.add(Number(uRows[0].department_id));
    try {
        const [udRows] = await db.execute("SELECT department_id FROM user_departments WHERE user_id = ?", [userId]);
        for (const r of udRows) {
            if (r.department_id) ids.add(Number(r.department_id));
        }
    } catch (_) {}
    return Array.from(ids);
};

/**
 * Compute active user effective chat permissions by merging:
 * Global Settings -> User Type Role -> Department Rules -> User Overrides
 */
const getMyUserChatPermissions = async (userId, companyId = null) => {
    await ensureChatPermissionColumns();
    const [userRows] = await db.execute(
        "SELECT id, role, user_type_id, company_id, department_id FROM users WHERE id = ?",
        [userId]
    );
    if (userRows.length === 0) {
        const globalSettings = await getChatSettings(Number(companyId || 1));
        return {
            is_admin: false,
            ...globalSettings,
            department_ids: [],
            allow_internal_chat: false,
            chat_scope: "DEPARTMENT_ONLY",
            raw_chat_scope: "INHERIT_DEPT",
            allowed_department_ids: [],
            can_send_messages: false,
            can_direct_chat: false,
            can_create_group: false,
            can_create_broadcast: false,
            can_send_files: false,
            can_download_files: false
        };
    }

    const u = userRows[0];
    const effectiveCompanyId = Number(companyId || u.company_id || 1);
    const userPrimaryCompanyId = Number(u.company_id || effectiveCompanyId || 1);
    const globalSettings = await getChatSettings(effectiveCompanyId);
    const isGlobalAdmin = isUserGlobalAdminRole(u.role);
    const deptIds = await getUserEffectiveDepartmentIds(userId);

    if (isGlobalAdmin) {
        return {
            is_admin: true,
            user_company_id: userPrimaryCompanyId,
            department_id: u.department_id || deptIds[0] || null,
            department_ids: deptIds,
            allow_internal_chat: true,
            chat_scope: "COMPANY_WIDE",
            raw_chat_scope: "COMPANY_WIDE",
            allowed_department_ids: [],
            can_send_messages: true,
            can_direct_chat: true,
            can_create_group: globalSettings.allow_group_creation !== "DISABLED",
            can_create_broadcast: globalSettings.allow_broadcast_creation !== "DISABLED",
            can_send_files: globalSettings.allow_file_sharing,
            can_download_files: globalSettings.allow_file_downloads,
            allow_file_sharing: globalSettings.allow_file_sharing,
            allow_file_downloads: globalSettings.allow_file_downloads,
            allow_direct_messaging: globalSettings.allow_direct_messaging,
            max_file_size_mb: globalSettings.max_file_size_mb,
            read_receipts_enabled: globalSettings.read_receipts_enabled,
            typing_indicators_enabled: globalSettings.typing_indicators_enabled,
            presence_enabled: globalSettings.presence_enabled,
            chat_watermark_enabled: globalSettings.chat_watermark_enabled,
            default_historic_access: globalSettings.default_historic_access,
            message_retention_days: globalSettings.message_retention_days,
            legal_hold_enabled: globalSettings.legal_hold_enabled,
            allow_message_editing: globalSettings.allow_message_editing,
            allow_message_deletion: globalSettings.allow_message_deletion,
            allow_chat_export: globalSettings.allow_chat_export
        };
    }

    let [udpRows] = await db.execute(
        "SELECT * FROM chat_user_department_permissions WHERE user_id = ? AND company_id = ?",
        [userId, effectiveCompanyId]
    );
    if (udpRows.length === 0) {
        // chat_user_department_permissions has UNIQUE(user_id), so look up user-level override safely
        [udpRows] = await db.execute(
            "SELECT * FROM chat_user_department_permissions WHERE user_id = ?",
            [userId]
        );
    }

    let utpRows = [];
    if (u.user_type_id) {
        const companyCandidates = [...new Set([effectiveCompanyId, userPrimaryCompanyId, 1])];
        for (const cid of companyCandidates) {
            const [rows] = await db.execute(
                "SELECT * FROM chat_user_type_permissions WHERE user_type_id = ? AND company_id = ? LIMIT 1",
                [u.user_type_id, cid]
            );
            if (rows.length > 0) {
                utpRows = rows;
                break;
            }
        }
    }

    // Respect coarse User Type Master `chat` module read/write permission when present
    let masterChatRead = true;
    let masterChatWrite = true;
    if (u.user_type_id) {
        try {
            const [utMasterRows] = await db.execute(
                "SELECT can_read, can_write FROM user_type_permissions WHERE user_type_id = ? AND master_name = 'chat' LIMIT 1",
                [u.user_type_id]
            );
            if (utMasterRows.length > 0) {
                masterChatRead = Boolean(utMasterRows[0].can_read);
                masterChatWrite = Boolean(utMasterRows[0].can_write);
            }
        } catch (_) {}
    }

    let cdpRows = [];
    if (deptIds.length > 0) {
        const ph = deptIds.map(() => "?").join(",");
        const [rows] = await db.execute(
            `SELECT * FROM chat_department_permissions WHERE company_id = ? AND department_id IN (${ph})`,
            [effectiveCompanyId, ...deptIds]
        );
        cdpRows = rows;
        if (cdpRows.length === 0) {
            const [fallbackRows] = await db.execute(
                `SELECT cdp.* FROM chat_department_permissions cdp
                 JOIN departments d ON d.id = cdp.department_id
                 WHERE cdp.department_id IN (${ph}) AND cdp.company_id = d.company_id`,
                [...deptIds]
            );
            cdpRows = fallbackRows;
        }
    }

    const udp = udpRows[0] || null;
    const utp = utpRows[0] || null;

    // Resolution order: User Override -> Department Rule (strictest when multi-dept) -> User Type Role -> Default
    const resolveCap = (field, defaultVal) => {
        if (udp && udp[field] !== undefined && udp[field] !== null) return Boolean(udp[field]);
        const deptOverrides = cdpRows.filter(d => d[field] !== undefined && d[field] !== null);
        if (deptOverrides.length > 0) {
            return deptOverrides.every(d => Boolean(d[field]));
        }
        if (utp && utp[field] !== undefined && utp[field] !== null) return Boolean(utp[field]);
        return defaultVal;
    };

    const userCanSendMessages = resolveCap("can_send_messages", true);
    const effectiveCanSendMessages = Boolean(masterChatRead && masterChatWrite && userCanSendMessages);
    const userCanDirect = resolveCap("can_direct_chat", true);
    const userCanGroup = resolveCap("can_create_group", true);
    const userCanBroadcast = resolveCap("can_create_broadcast", false);
    const userCanSendFiles = resolveCap("can_send_files", true);
    const userCanDownload = resolveCap("can_download_files", true);

    const rawScope = udp?.chat_scope || "INHERIT_DEPT";
    const cdpByDeptId = new Map(cdpRows.map(r => [Number(r.department_id), r]));

    // Internal within-own-department permission per assigned dept
    const internalAllowedDeptIds = deptIds.filter(did => {
        const rule = cdpByDeptId.get(did);
        if (rawScope === "COMPANY_WIDE") return true;
        return rule ? Boolean(rule.allow_internal_chat) : true;
    });

    let effectiveScope = "DEPARTMENT_ONLY";
    let effectiveAllowedCrossDepts = [];

    if (rawScope === "COMPANY_WIDE") {
        effectiveScope = "COMPANY_WIDE";
    } else if (rawScope === "MULTI_DEPARTMENT") {
        effectiveScope = "MULTI_DEPARTMENT";
        effectiveAllowedCrossDepts = parseJsonIdList(udp?.allowed_department_ids);
    } else if (rawScope === "DEPARTMENT_ONLY") {
        effectiveScope = "DEPARTMENT_ONLY";
    } else {
        // INHERIT_DEPT: evaluate Department Rules
        if (!globalSettings.cross_department_chat) {
            effectiveScope = "DEPARTMENT_ONLY";
        } else if (cdpRows.some(r => r.cross_dept_scope === "ALL")) {
            effectiveScope = "COMPANY_WIDE";
        } else {
            const crossSet = new Set();
            for (const r of cdpRows) {
                if (r.cross_dept_scope === "SELECTED") {
                    for (const tid of parseJsonIdList(r.allowed_department_ids)) crossSet.add(tid);
                }
            }
            if (crossSet.size > 0) {
                effectiveScope = "MULTI_DEPARTMENT";
                effectiveAllowedCrossDepts = Array.from(crossSet);
            } else {
                effectiveScope = "DEPARTMENT_ONLY";
            }
        }
    }

    return {
        is_admin: false,
        user_company_id: userPrimaryCompanyId,
        department_id: u.department_id || deptIds[0] || null,
        department_ids: deptIds,
        internal_allowed_department_ids: internalAllowedDeptIds,
        allow_internal_chat: deptIds.length === 0 ? true : internalAllowedDeptIds.length > 0,
        raw_chat_scope: rawScope,
        chat_scope: effectiveScope,
        allowed_department_ids: effectiveAllowedCrossDepts,
        can_send_messages: effectiveCanSendMessages,
        can_direct_chat: effectiveCanSendMessages && globalSettings.allow_direct_messaging && userCanDirect,
        can_create_group: effectiveCanSendMessages && globalSettings.allow_group_creation === "ALL" && userCanGroup,
        can_create_broadcast: effectiveCanSendMessages && globalSettings.allow_broadcast_creation === "ALL" && userCanBroadcast,
        can_send_files: effectiveCanSendMessages && globalSettings.allow_file_sharing && userCanSendFiles,
        can_download_files: masterChatRead && globalSettings.allow_file_downloads && userCanDownload,
        allow_file_sharing: globalSettings.allow_file_sharing,
        allow_file_downloads: globalSettings.allow_file_downloads,
        allow_direct_messaging: globalSettings.allow_direct_messaging,
        max_file_size_mb: globalSettings.max_file_size_mb,
        read_receipts_enabled: globalSettings.read_receipts_enabled,
        typing_indicators_enabled: globalSettings.typing_indicators_enabled,
        presence_enabled: globalSettings.presence_enabled,
        chat_watermark_enabled: globalSettings.chat_watermark_enabled,
        default_historic_access: globalSettings.default_historic_access,
        message_retention_days: globalSettings.message_retention_days,
        legal_hold_enabled: globalSettings.legal_hold_enabled,
        allow_message_editing: globalSettings.allow_message_editing,
        allow_message_deletion: globalSettings.allow_message_deletion,
        allow_chat_export: globalSettings.allow_chat_export
    };
};

/**
 * Evaluate whether sender is authorized to direct-chat target under Department Rules + User Overrides
 */
const assertCanDirectChatTarget = async (senderId, targetUserId, companyId = 1, senderEffectivePerms = null) => {
    const perms = senderEffectivePerms || await getMyUserChatPermissions(senderId, companyId);
    if (perms.is_admin) return true;
    if (perms.can_send_messages === false) {
        const err = new Error("Your account has Read-Only chat access. Sending messages is disabled by administrator policy.");
        err.statusCode = 403;
        throw err;
    }
    if (!perms.can_direct_chat) {
        const err = new Error("Direct 1-on-1 messaging is disabled by workspace policy or your account permissions.");
        err.statusCode = 403;
        throw err;
    }

    const [targetRows] = await db.execute("SELECT id FROM users WHERE id = ?", [targetUserId]);
    if (!targetRows.length) throw new Error("Target colleague not found");

    if (perms.chat_scope === "COMPANY_WIDE") return true;

    const senderDepts = Array.isArray(perms.department_ids) ? perms.department_ids.map(Number) : [];
    const targetDepts = await getUserEffectiveDepartmentIds(targetUserId);

    if (senderDepts.length === 0 || targetDepts.length === 0) {
        throw new Error("Department Policy: Unassigned department members cannot direct chat under restricted department scope.");
    }

    const sharedDepts = senderDepts.filter(d => targetDepts.includes(d));
    const internalAllowed = Array.isArray(perms.internal_allowed_department_ids)
        ? perms.internal_allowed_department_ids.map(Number)
        : senderDepts;

    if (sharedDepts.length > 0) {
        if (sharedDepts.some(d => internalAllowed.includes(d))) {
            return true;
        }
        throw new Error("Department Policy: Chat within your department is disabled by administrator policy.");
    }

    if (perms.chat_scope === "MULTI_DEPARTMENT") {
        const allowedCross = Array.isArray(perms.allowed_department_ids) ? perms.allowed_department_ids.map(Number) : [];
        if (targetDepts.some(d => allowedCross.includes(d))) {
            return true;
        }
        throw new Error("Department Policy: You are not authorized to message members outside your designated departments.");
    }

    throw new Error("Department Policy: You can only chat with permitted members in your own assigned department.");
};

/**
 * Get or create 1-to-1 direct conversation between two users with scope & policy enforcement
 */
const getOrCreateDirectConversation = async (currentUserId, targetUserId, companyId = 1) => {
    if (currentUserId === targetUserId) {
        throw new Error("Cannot create a direct conversation with yourself");
    }

    const effectivePerms = await getMyUserChatPermissions(currentUserId, companyId);
    await assertCanDirectChatTarget(currentUserId, targetUserId, companyId, effectivePerms);

    // Check if direct conversation already exists between these 2 users
    const [existing] = await db.execute(`
        SELECT c.id 
        FROM chat_conversations c
        JOIN chat_participants p1 ON p1.conversation_id = c.id AND p1.user_id = ?
        JOIN chat_participants p2 ON p2.conversation_id = c.id AND p2.user_id = ?
        WHERE c.type = 'DIRECT' AND c.company_id = ?
        LIMIT 1
    `, [currentUserId, targetUserId, companyId]);

    if (existing.length > 0) {
        // Reactivate participants if either had been marked removed
        await db.execute(
            "UPDATE chat_participants SET status = 'ACTIVE', removed_at = NULL WHERE conversation_id = ?",
            [existing[0].id]
        );
        return existing[0].id;
    }

    const [createRes] = await db.execute(
        "INSERT INTO chat_conversations (company_id, type, created_by) VALUES (?, 'DIRECT', ?)",
        [companyId, currentUserId]
    );
    const convId = createRes.insertId;

    await db.execute(
        "INSERT INTO chat_participants (conversation_id, user_id, role, status) VALUES (?, ?, 'ADMIN', 'ACTIVE'), (?, ?, 'MEMBER', 'ACTIVE')",
        [convId, currentUserId, convId, targetUserId]
    );

    return convId;
};

/**
 * Create a new group, department/team channel, project-linked channel, or broadcast channel
 */
const createGroupOrBroadcast = async ({
    companyId = 1,
    type = 'GROUP',
    title,
    description = null,
    isAdminOnly = false,
    broadcastPriority = 'NORMAL',
    targetDepartmentId = null,
    projectId = null,
    historicAccessOnRemove = null,
    creatorId,
    memberIds = []
}) => {
    const isBroadcast = type === 'BROADCAST';
    const effectivePerms = await getMyUserChatPermissions(creatorId, companyId);

    if (!effectivePerms.is_admin && effectivePerms.can_send_messages === false) {
        const err = new Error("Your account has Read-Only chat access. Creating channels is disabled by administrator policy.");
        err.statusCode = 403;
        throw err;
    }
    if (isBroadcast && !effectivePerms.can_create_broadcast) {
        throw new Error("You do not have permission to create broadcast announcement channels.");
    }
    if (!isBroadcast && !effectivePerms.can_create_group) {
        throw new Error("Group channel creation is restricted by workspace policy or your permissions.");
    }

    const adminOnlyPosting = isBroadcast ? true : !!isAdminOnly;
    const resolvedHistoric = historicAccessOnRemove || effectivePerms.default_historic_access || 'VISIBLE';

    const [res] = await db.execute(`
        INSERT INTO chat_conversations 
        (company_id, type, title, description, is_admin_only, broadcast_priority, target_department_id, project_id, historic_access_on_remove, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
        companyId,
        type,
        title,
        description,
        adminOnlyPosting ? 1 : 0,
        broadcastPriority,
        targetDepartmentId || null,
        projectId || null,
        resolvedHistoric,
        creatorId
    ]);

    const convId = res.insertId;

    await db.execute(
        "INSERT INTO chat_participants (conversation_id, user_id, role, status) VALUES (?, ?, 'ADMIN', 'ACTIVE')",
        [convId, creatorId]
    );

    if (isBroadcast && targetDepartmentId) {
        const [deptUsers] = await db.execute(
            "SELECT id, role FROM users WHERE (department_id = ? OR id IN (SELECT user_id FROM user_departments WHERE department_id = ?)) AND active = TRUE",
            [targetDepartmentId, targetDepartmentId]
        );
        for (const u of deptUsers) {
            if (u.id !== creatorId) {
                const pRole = isUserGlobalAdminRole(u.role) ? 'ADMIN' : 'MEMBER';
                await db.execute(
                    "INSERT IGNORE INTO chat_participants (conversation_id, user_id, role, status) VALUES (?, ?, ?, 'ACTIVE')",
                    [convId, u.id, pRole]
                );
            }
        }
    } else if (isBroadcast && (!memberIds || memberIds.length === 0)) {
        const [compUsers] = await db.execute(
            "SELECT id, role FROM users WHERE active = TRUE AND (company_id = ? OR id IN (SELECT user_id FROM user_companies WHERE company_id = ?))",
            [companyId, companyId]
        );
        for (const u of compUsers) {
            if (u.id !== creatorId) {
                const pRole = isUserGlobalAdminRole(u.role) ? 'ADMIN' : 'MEMBER';
                await db.execute(
                    "INSERT IGNORE INTO chat_participants (conversation_id, user_id, role, status) VALUES (?, ?, ?, 'ACTIVE')",
                    [convId, u.id, pRole]
                );
            }
        }
    } else if (Array.isArray(memberIds)) {
        for (const uid of memberIds) {
            const numUid = parseInt(uid, 10);
            if (numUid && numUid !== creatorId) {
                await db.execute(
                    "INSERT IGNORE INTO chat_participants (conversation_id, user_id, role, status) VALUES (?, ?, 'MEMBER', 'ACTIVE')",
                    [convId, numUid]
                );
            }
        }
    }

    return convId;
};

/**
 * Fetch all conversations for a specific user with unread counts, read receipts, and removal boundary
 */
const getUserConversations = async (userId, companyId = 1) => {
    try {
        await db.execute(`
            INSERT IGNORE INTO chat_participants (conversation_id, user_id, role, status)
            SELECT c.id, ?, IF(u.role IN ('admin', 'super admin', 'super_admin', 'developer'), 'ADMIN', 'MEMBER'), 'ACTIVE'
            FROM chat_conversations c
            JOIN users u ON u.id = ?
            WHERE c.type = 'BROADCAST' 
              AND (
                  (c.target_department_id IS NULL AND (c.company_id = u.company_id OR c.company_id = 1 OR ? = 1))
                  OR (c.target_department_id IS NOT NULL AND c.target_department_id = u.department_id)
              )
        `, [userId, userId, companyId]);
    } catch (enrollErr) {
        console.warn("Auto-enroll broadcast channels warning:", enrollErr.message);
    }

    const query = `
        SELECT 
            c.id,
            c.company_id,
            c.type,
            c.title,
            c.description,
            c.avatar_url,
            c.is_admin_only,
            c.broadcast_priority,
            c.target_department_id,
            c.project_id,
            c.historic_access_on_remove,
            c.created_by,
            c.created_at,
            c.last_message_at,
            cp.role AS user_role,
            cp.status AS participant_status,
            cp.removed_at,
            cp.is_pinned,
            cp.is_muted,
            cp.last_read_message_id,
            dept.department_name AS target_department_name,
            prj.name AS project_name,
            prj.code AS project_code,
            -- Direct message counterpart info
            other_u.id AS other_user_id,
            other_u.name AS other_user_name,
            other_u.username AS other_user_username,
            other_u.email AS other_user_email,
            other_u.role AS other_user_role,
            other_u.department_id AS other_user_department_id,
            other_u.last_active_at AS other_user_last_active,
            other_dept.department_name AS other_user_department,
            other_cp.last_read_message_id AS other_last_read_message_id,
            -- Last Visible Message Details (respecting removed_at and scheduled publish_at)
            (
                SELECT m.id FROM chat_messages m
                WHERE m.conversation_id = c.id
                  AND (cp.status = 'ACTIVE' OR m.created_at <= cp.removed_at)
                  AND (m.publish_at IS NULL OR m.publish_at <= NOW() OR m.sender_id = ?)
                ORDER BY m.id DESC LIMIT 1
            ) AS last_message_id,
            (
                SELECT CASE WHEN m.is_deleted = TRUE THEN 'This message was deleted' ELSE m.message_text END
                FROM chat_messages m
                WHERE m.conversation_id = c.id
                  AND (cp.status = 'ACTIVE' OR m.created_at <= cp.removed_at)
                  AND (m.publish_at IS NULL OR m.publish_at <= NOW() OR m.sender_id = ?)
                ORDER BY m.id DESC LIMIT 1
            ) AS last_message_text,
            (
                SELECT m.message_type FROM chat_messages m
                WHERE m.conversation_id = c.id
                  AND (cp.status = 'ACTIVE' OR m.created_at <= cp.removed_at)
                  AND (m.publish_at IS NULL OR m.publish_at <= NOW() OR m.sender_id = ?)
                ORDER BY m.id DESC LIMIT 1
            ) AS last_message_type,
            (
                SELECT m.created_at FROM chat_messages m
                WHERE m.conversation_id = c.id
                  AND (cp.status = 'ACTIVE' OR m.created_at <= cp.removed_at)
                  AND (m.publish_at IS NULL OR m.publish_at <= NOW() OR m.sender_id = ?)
                ORDER BY m.id DESC LIMIT 1
            ) AS last_message_time,
            (
                SELECT su.name FROM chat_messages m
                JOIN users su ON su.id = m.sender_id
                WHERE m.conversation_id = c.id
                  AND (cp.status = 'ACTIVE' OR m.created_at <= cp.removed_at)
                  AND (m.publish_at IS NULL OR m.publish_at <= NOW() OR m.sender_id = ?)
                ORDER BY m.id DESC LIMIT 1
            ) AS last_message_sender_name,
            -- Unread Messages Count
            (
                SELECT COUNT(*) 
                FROM chat_messages m 
                WHERE m.conversation_id = c.id 
                  AND m.id > COALESCE(cp.last_read_message_id, 0)
                  AND m.sender_id != ?
                  AND cp.status = 'ACTIVE'
                  AND (m.publish_at IS NULL OR m.publish_at <= NOW())
            ) AS unread_count,
            -- Unread @Mentions Count
            (
                SELECT COUNT(*)
                FROM chat_messages m
                WHERE m.conversation_id = c.id
                  AND m.id > COALESCE(cp.last_read_message_id, 0)
                  AND m.sender_id != ?
                  AND cp.status = 'ACTIVE'
                  AND m.is_deleted = FALSE
                  AND (m.publish_at IS NULL OR m.publish_at <= NOW())
                  AND m.mentions IS NOT NULL
                  AND (JSON_CONTAINS(m.mentions, ?) OR JSON_CONTAINS(m.mentions, '"all"'))
            ) AS unread_mentions_count,
            -- Active Participants Count
            (SELECT COUNT(*) FROM chat_participants p WHERE p.conversation_id = c.id AND p.status = 'ACTIVE') AS member_count,
            -- Max read watermark across other active participants
            (
                SELECT COALESCE(MAX(p2.last_read_message_id), 0)
                FROM chat_participants p2
                WHERE p2.conversation_id = c.id AND p2.user_id != ? AND p2.status = 'ACTIVE'
            ) AS max_other_read_message_id
        FROM chat_participants cp
        JOIN chat_conversations c ON c.id = cp.conversation_id
        LEFT JOIN departments dept ON dept.id = c.target_department_id
        LEFT JOIN projects prj ON prj.id = c.project_id
        LEFT JOIN chat_participants other_cp ON other_cp.conversation_id = c.id AND other_cp.user_id != ? AND c.type = 'DIRECT'
        LEFT JOIN users other_u ON other_u.id = other_cp.user_id
        LEFT JOIN departments other_dept ON other_dept.id = other_u.department_id
        WHERE cp.user_id = ?
          AND (cp.status = 'ACTIVE' OR c.historic_access_on_remove = 'VISIBLE')
        ORDER BY cp.is_pinned DESC, c.last_message_at DESC
    `;

    const [rows] = await db.execute(query, [
        userId, userId, userId, userId, userId, userId, userId, JSON.stringify(Number(userId)), userId, userId, userId
    ]);
    return rows.map(r => ({
        ...r,
        unread_count: Number(r.unread_count || 0),
        unread_mentions_count: Number(r.unread_mentions_count || 0),
        member_count: Number(r.member_count || 0),
        max_other_read_message_id: Number(r.max_other_read_message_id || 0),
        is_pinned: Boolean(r.is_pinned),
        is_muted: Boolean(r.is_muted),
        is_admin_only: Boolean(r.is_admin_only)
    }));
};

/**
 * Fetch messages for a conversation respecting membership removal policy, retention, and scheduled publish times
 */
const getConversationMessages = async (conversationId, userId, companyId = 1, limit = 100, beforeMessageId = null) => {
    const convId = parseInt(conversationId, 10);
    const safeLimit = Math.max(1, Math.min(parseInt(limit, 10) || 100, 500));

    // Verify membership & historical cutoff
    const [partRows] = await db.execute(`
        SELECT cp.status, cp.removed_at, c.historic_access_on_remove, c.company_id
        FROM chat_participants cp
        JOIN chat_conversations c ON c.id = cp.conversation_id
        WHERE cp.conversation_id = ? AND cp.user_id = ?
    `, [convId, userId]);

    if (partRows.length === 0) {
        throw new Error("You are not a member of this conversation.");
    }

    const part = partRows[0];
    if (part.status === 'REMOVED' && part.historic_access_on_remove === 'HIDDEN') {
        throw new Error("You no longer have access to historic messages in this channel.");
    }

    const settings = await getChatSettings(part.company_id || companyId);

    let whereClause = "WHERE m.conversation_id = ?";
    const params = [userId, userId, convId];

    // Enforce historic removal cutoff: removed user never sees messages after removal
    if (part.status === 'REMOVED' && part.removed_at) {
        whereClause += " AND m.created_at <= ?";
        params.push(part.removed_at);
    }

    // Enforce retention window when active and not under Legal Hold
    if (settings.message_retention_days > 0 && !settings.legal_hold_enabled) {
        whereClause += " AND m.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)";
        params.push(settings.message_retention_days);
    }

    // Enforce scheduled publish_at for announcements
    whereClause += " AND (m.publish_at IS NULL OR m.publish_at <= NOW() OR m.sender_id = ?)";
    params.push(userId);

    if (beforeMessageId) {
        whereClause += " AND m.id < ?";
        params.push(parseInt(beforeMessageId, 10));
    }

    const query = `
        SELECT 
            m.id,
            m.conversation_id,
            m.sender_id,
            CASE WHEN m.is_deleted = TRUE THEN 'This message was deleted' ELSE m.message_text END AS message_text,
            m.message_type,
            CASE WHEN m.is_deleted = TRUE THEN NULL ELSE m.file_url END AS file_url,
            CASE WHEN m.is_deleted = TRUE THEN NULL ELSE m.file_name END AS file_name,
            m.file_size,
            m.file_mime,
            m.parent_message_id,
            m.is_pinned,
            m.is_announcement,
            m.announcement_title,
            m.announcement_priority,
            m.publish_at,
            m.announcement_expiry,
            m.mentions,
            m.is_edited,
            m.edited_at,
            m.is_deleted,
            m.deleted_at,
            m.reactions,
            m.metadata,
            m.created_at,
            u.name AS sender_name,
            u.username AS sender_username,
            u.email AS sender_email,
            u.role AS sender_role,
            dept.department_name AS sender_department,
            pm.message_text AS parent_message_text,
            pm.is_deleted AS parent_is_deleted,
            pm.file_name AS parent_file_name,
            pu.name AS parent_sender_name,
            (SELECT COUNT(*) FROM chat_announcement_acknowledgements caa WHERE caa.message_id = m.id) AS ack_count,
            EXISTS(SELECT 1 FROM chat_announcement_acknowledgements caa2 WHERE caa2.message_id = m.id AND caa2.user_id = ?) AS acknowledged_by_me,
            EXISTS(SELECT 1 FROM chat_message_bookmarks cmb WHERE cmb.message_id = m.id AND cmb.user_id = ?) AS bookmarked_by_me
        FROM chat_messages m
        JOIN users u ON u.id = m.sender_id
        LEFT JOIN departments dept ON dept.id = u.department_id
        LEFT JOIN chat_messages pm ON pm.id = m.parent_message_id
        LEFT JOIN users pu ON pu.id = pm.sender_id
        ${whereClause}
        ORDER BY m.id DESC
        LIMIT ${safeLimit}
    `;

    const [rows] = await db.execute(query, params);
    return rows.reverse().map(r => ({
        ...r,
        is_pinned: Boolean(r.is_pinned),
        is_announcement: Boolean(r.is_announcement),
        is_edited: Boolean(r.is_edited),
        is_deleted: Boolean(r.is_deleted),
        parent_is_deleted: Boolean(r.parent_is_deleted),
        ack_count: Number(r.ack_count || 0),
        acknowledged_by_me: Boolean(r.acknowledged_by_me),
        bookmarked_by_me: Boolean(r.bookmarked_by_me)
    }));
};

/**
 * Post a new message (with server-side admin-only, membership, and attachment size/permission enforcement)
 */
const sendMessage = async ({
    conversationId,
    senderId,
    companyId = 1,
    messageText,
    messageType = 'TEXT',
    fileUrl = null,
    fileName = null,
    fileSize = null,
    fileMime = null,
    parentMessageId = null,
    isAnnouncement = false,
    announcementTitle = null,
    announcementPriority = 'COMPANY_UPDATE',
    publishAt = null,
    announcementExpiry = null,
    mentions = null,
    metadata = null
}) => {
    const [convRows] = await db.execute(
        "SELECT id, company_id, type, is_admin_only FROM chat_conversations WHERE id = ?",
        [conversationId]
    );
    if (convRows.length === 0) throw new Error("Conversation not found");

    const conv = convRows[0];
    const [partRows] = await db.execute(
        "SELECT role, status FROM chat_participants WHERE conversation_id = ? AND user_id = ?",
        [conversationId, senderId]
    );
    if (partRows.length === 0 || partRows[0].status === 'REMOVED') {
        throw new Error("You are not an active participant in this conversation");
    }

    const userPart = partRows[0];
    const [senderUser] = await db.execute("SELECT role, company_id FROM users WHERE id = ?", [senderId]);
    const isGlobalAdmin = isUserGlobalAdminRole(senderUser[0]?.role);

    if (conv.is_admin_only && userPart.role !== 'ADMIN' && !isGlobalAdmin) {
        throw new Error("Only administrators can send messages in this channel.");
    }

    const userCompanyId = Number(companyId || senderUser[0]?.company_id || conv.company_id || 1);
    const effectivePerms = await getMyUserChatPermissions(senderId, userCompanyId);
    const convSettings = Number(conv.company_id || userCompanyId) === userCompanyId
        ? null
        : await getChatSettings(conv.company_id || userCompanyId);

    if (!isGlobalAdmin && !effectivePerms.is_admin && effectivePerms.can_send_messages === false) {
        const err = new Error("Your account has Read-Only chat access. Sending messages is disabled by administrator policy.");
        err.statusCode = 403;
        throw err;
    }

    if (conv.type === 'DIRECT' && !isGlobalAdmin && !effectivePerms.is_admin) {
        const [otherRows] = await db.execute(
            "SELECT user_id FROM chat_participants WHERE conversation_id = ? AND user_id != ? LIMIT 1",
            [conversationId, senderId]
        );
        if (otherRows[0]?.user_id) {
            await assertCanDirectChatTarget(senderId, otherRows[0].user_id, userCompanyId, effectivePerms);
        }
    }
    if (fileUrl) {
        const convAllowsFiles = convSettings ? convSettings.allow_file_sharing : true;
        if (!convAllowsFiles || (!effectivePerms.is_admin && !effectivePerms.can_send_files) || (effectivePerms.is_admin && !effectivePerms.can_send_files)) {
            const err = new Error("File sharing is disabled by workspace policy or your User Type permissions.");
            err.statusCode = 403;
            throw err;
        }
        const effectiveMaxMb = Math.min(
            Number(effectivePerms.max_file_size_mb || 25),
            Number(convSettings?.max_file_size_mb || effectivePerms.max_file_size_mb || 25)
        );
        if (fileSize && effectiveMaxMb) {
            const maxBytes = effectiveMaxMb * 1024 * 1024;
            if (Number(fileSize) > maxBytes) {
                throw new Error(`File exceeds maximum allowed attachment size of ${effectiveMaxMb} MB.`);
            }
        }
    }

    const insertParams = [
        conversationId,
        senderId,
        messageText || '',
        messageType || 'TEXT',
        fileUrl || null,
        fileName || null,
        fileSize || null,
        fileMime || null,
        parentMessageId || null,
        isAnnouncement ? 1 : 0,
        announcementTitle || null,
        announcementPriority || 'COMPANY_UPDATE',
        publishAt || null,
        announcementExpiry || null,
        mentions ? JSON.stringify(mentions) : null,
        metadata ? JSON.stringify(metadata) : null
    ];

    const [msgRes] = await db.execute(`
        INSERT INTO chat_messages 
        (conversation_id, sender_id, message_text, message_type, file_url, file_name, file_size, file_mime, parent_message_id, is_announcement, announcement_title, announcement_priority, publish_at, announcement_expiry, mentions, metadata)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, insertParams);

    const messageId = msgRes.insertId;

    await db.execute(
        "UPDATE chat_conversations SET last_message_at = NOW(), updated_at = NOW() WHERE id = ?",
        [conversationId]
    );

    await db.execute(
        "UPDATE chat_participants SET last_read_message_id = ?, last_read_at = NOW() WHERE conversation_id = ? AND user_id = ?",
        [messageId, conversationId, senderId]
    );

    const [fullMsg] = await db.execute(`
        SELECT 
            m.id,
            m.conversation_id,
            m.sender_id,
            m.message_text,
            m.message_type,
            m.file_url,
            m.file_name,
            m.file_size,
            m.file_mime,
            m.parent_message_id,
            m.is_pinned,
            m.is_announcement,
            m.announcement_title,
            m.announcement_priority,
            m.publish_at,
            m.announcement_expiry,
            m.mentions,
            m.is_edited,
            m.edited_at,
            m.is_deleted,
            m.deleted_at,
            m.reactions,
            m.metadata,
            m.created_at,
            u.name AS sender_name,
            u.username AS sender_username,
            u.email AS sender_email,
            u.role AS sender_role,
            dept.department_name AS sender_department,
            pm.message_text AS parent_message_text,
            pm.is_deleted AS parent_is_deleted,
            pm.file_name AS parent_file_name,
            pu.name AS parent_sender_name,
            0 AS ack_count,
            0 AS acknowledged_by_me,
            0 AS bookmarked_by_me
        FROM chat_messages m
        JOIN users u ON u.id = m.sender_id
        LEFT JOIN departments dept ON dept.id = u.department_id
        LEFT JOIN chat_messages pm ON pm.id = m.parent_message_id
        LEFT JOIN users pu ON pu.id = pm.sender_id
        WHERE m.id = ?
    `, [messageId]);

    return {
        ...fullMsg[0],
        is_pinned: Boolean(fullMsg[0].is_pinned),
        is_announcement: Boolean(fullMsg[0].is_announcement),
        is_edited: Boolean(fullMsg[0].is_edited),
        is_deleted: Boolean(fullMsg[0].is_deleted),
        parent_is_deleted: Boolean(fullMsg[0].parent_is_deleted),
        ack_count: 0,
        acknowledged_by_me: false,
        bookmarked_by_me: false
    };
};

/**
 * Edit an existing message (respects allow_message_editing & legal_hold_enabled)
 */
const editMessage = async (messageId, senderId, newText, companyId = 1) => {
    const [rows] = await db.execute(`
        SELECT m.id, m.sender_id, m.conversation_id, m.is_deleted, m.synced_announcement_id, m.announcement_title, c.company_id
        FROM chat_messages m
        JOIN chat_conversations c ON c.id = m.conversation_id
        WHERE m.id = ?
    `, [messageId]);
    if (rows.length === 0) throw new Error("Message not found");
    if (rows[0].sender_id !== senderId) throw new Error("You can only edit your own messages");
    if (rows[0].is_deleted) throw new Error("Cannot edit a deleted message");

    const settings = await getChatSettings(rows[0].company_id || companyId);
    if (settings.legal_hold_enabled) {
        throw new Error("Corporate Legal Hold is enabled — messages cannot be modified.");
    }
    if (!settings.allow_message_editing) {
        throw new Error("Message editing is disabled by workspace policy.");
    }
    const effectivePerms = await getMyUserChatPermissions(senderId, companyId || rows[0].company_id);
    if (!effectivePerms.is_admin && effectivePerms.can_send_messages === false) {
        throw new Error("Your account has Read-Only chat access. Editing messages is disabled.");
    }

    await db.execute(
        "UPDATE chat_messages SET message_text = ?, is_edited = TRUE, edited_at = NOW() WHERE id = ?",
        [newText.trim(), messageId]
    );

    return {
        messageId: Number(messageId),
        conversationId: rows[0].conversation_id,
        companyId: rows[0].company_id || companyId,
        syncedAnnouncementId: rows[0].synced_announcement_id || null,
        announcementTitle: rows[0].announcement_title || null,
        messageText: newText.trim(),
        isEdited: true
    };
};

/**
 * Delete a message (soft delete; respects allow_message_deletion & legal_hold_enabled)
 */
const deleteMessage = async (messageId, userId, isGlobalAdmin = false, companyId = 1) => {
    const [rows] = await db.execute(`
        SELECT m.id, m.sender_id, m.conversation_id, m.synced_announcement_id, cp.role AS participant_role, c.company_id
        FROM chat_messages m
        JOIN chat_conversations c ON c.id = m.conversation_id
        LEFT JOIN chat_participants cp ON cp.conversation_id = m.conversation_id AND cp.user_id = ? AND cp.status = 'ACTIVE'
        WHERE m.id = ?
    `, [userId, messageId]);
    if (rows.length === 0) throw new Error("Message not found");

    const msg = rows[0];
    const canDelete = isGlobalAdmin || msg.sender_id === userId || msg.participant_role === 'ADMIN';
    if (!canDelete) throw new Error("You do not have permission to delete this message");

    const settings = await getChatSettings(msg.company_id || companyId);
    if (settings.legal_hold_enabled && !isGlobalAdmin) {
        throw new Error("Corporate Legal Hold is enabled — messages cannot be deleted.");
    }
    if (!settings.allow_message_deletion && !isGlobalAdmin) {
        throw new Error("Message deletion is disabled by workspace policy.");
    }

    await db.execute(
        "UPDATE chat_messages SET is_deleted = TRUE, deleted_at = NOW(), is_pinned = FALSE WHERE id = ?",
        [messageId]
    );

    return {
        messageId: Number(messageId),
        conversationId: msg.conversation_id,
        companyId: msg.company_id || companyId,
        syncedAnnouncementId: msg.synced_announcement_id || null,
        isDeleted: true
    };
};

/**
 * Pin or Unpin a message (restricted to active participants or global admin in same company)
 */
const togglePinMessage = async (messageId, userId, isGlobalAdmin = false, companyId = 1) => {
    const [rows] = await db.execute(`
        SELECT m.id, m.conversation_id, m.is_pinned, m.is_deleted, c.company_id,
               cp.status AS participant_status
        FROM chat_messages m
        JOIN chat_conversations c ON c.id = m.conversation_id
        LEFT JOIN chat_participants cp ON cp.conversation_id = m.conversation_id AND cp.user_id = ?
        WHERE m.id = ?
    `, [userId, messageId]);
    if (rows.length === 0) throw new Error("Message not found");
    const row = rows[0];
    if (row.is_deleted) throw new Error("Cannot pin a deleted message");

    const sameCompany = Number(row.company_id || 1) === Number(companyId || 1) || Number(companyId) === 1;
    const isActiveMember = row.participant_status === 'ACTIVE';
    if (!isActiveMember && !(isGlobalAdmin && sameCompany)) {
        const err = new Error("Access denied: You must be an active member of this conversation to pin messages.");
        err.statusCode = 403;
        throw err;
    }

    const nextPinned = !row.is_pinned;
    await db.execute("UPDATE chat_messages SET is_pinned = ? WHERE id = ?", [nextPinned ? 1 : 0, messageId]);
    return { messageId: Number(messageId), conversationId: row.conversation_id, isPinned: nextPinned };
};

/**
 * Acknowledge an announcement (restricted to active participants or global admin)
 */
const acknowledgeAnnouncement = async (messageId, userId, isGlobalAdmin = false, companyId = 1) => {
    const [rows] = await db.execute(`
        SELECT m.id, m.conversation_id, m.is_deleted, c.company_id, cp.status AS participant_status
        FROM chat_messages m
        JOIN chat_conversations c ON c.id = m.conversation_id
        LEFT JOIN chat_participants cp ON cp.conversation_id = m.conversation_id AND cp.user_id = ?
        WHERE m.id = ?
    `, [userId, messageId]);
    if (rows.length === 0 || rows[0].is_deleted) throw new Error("Announcement message not found");
    const row = rows[0];
    const sameCompany = Number(row.company_id || 1) === Number(companyId || 1) || Number(companyId) === 1;
    if (row.participant_status !== 'ACTIVE' && !(isGlobalAdmin && sameCompany)) {
        const err = new Error("Access denied: Not an active participant of this conversation.");
        err.statusCode = 403;
        throw err;
    }

    await db.execute(`
        INSERT IGNORE INTO chat_announcement_acknowledgements (message_id, user_id)
        VALUES (?, ?)
    `, [messageId, userId]);

    const [countRows] = await db.execute(
        "SELECT COUNT(*) AS total_acks FROM chat_announcement_acknowledgements WHERE message_id = ?",
        [messageId]
    );

    return {
        messageId: Number(messageId),
        conversationId: row.conversation_id,
        userId,
        ackCount: Number(countRows[0].total_acks),
        acknowledgedByMe: true
    };
};

/**
 * Get announcement acknowledgers audit list (participants or global admin only)
 */
const getAnnouncementAcks = async (messageId, userId, isGlobalAdmin = false, companyId = 1) => {
    const [msgRows] = await db.execute(`
        SELECT m.id, c.company_id, cp.status AS participant_status
        FROM chat_messages m
        JOIN chat_conversations c ON c.id = m.conversation_id
        LEFT JOIN chat_participants cp ON cp.conversation_id = m.conversation_id AND cp.user_id = ?
        WHERE m.id = ?
    `, [userId, messageId]);
    if (msgRows.length === 0) throw new Error("Announcement message not found");
    const row = msgRows[0];
    const sameCompany = Number(row.company_id || 1) === Number(companyId || 1) || Number(companyId) === 1;
    if (!row.participant_status && !(isGlobalAdmin && sameCompany)) {
        const err = new Error("Access denied: Not authorized to view acknowledgements.");
        err.statusCode = 403;
        throw err;
    }

    const [rows] = await db.execute(`
        SELECT caa.user_id, caa.acknowledged_at, u.name, u.username, u.email, dept.department_name
        FROM chat_announcement_acknowledgements caa
        JOIN users u ON u.id = caa.user_id
        LEFT JOIN departments dept ON dept.id = u.department_id
        WHERE caa.message_id = ?
        ORDER BY caa.acknowledged_at DESC
    `, [messageId]);
    return rows;
};

/**
 * Report a message for moderation (active participants only)
 */
const reportChatMessage = async (messageId, reporterId, reason, isGlobalAdmin = false, companyId = 1) => {
    const [msgRows] = await db.execute(`
        SELECT m.id, m.is_deleted, c.company_id, cp.status AS participant_status
        FROM chat_messages m
        JOIN chat_conversations c ON c.id = m.conversation_id
        LEFT JOIN chat_participants cp ON cp.conversation_id = m.conversation_id AND cp.user_id = ?
        WHERE m.id = ?
    `, [reporterId, messageId]);
    if (msgRows.length === 0 || msgRows[0].is_deleted) throw new Error("Message not found");
    const row = msgRows[0];
    const sameCompany = Number(row.company_id || 1) === Number(companyId || 1) || Number(companyId) === 1;
    if (row.participant_status !== 'ACTIVE' && !(isGlobalAdmin && sameCompany)) {
        const err = new Error("Access denied: You can only report messages in conversations you belong to.");
        err.statusCode = 403;
        throw err;
    }

    await db.execute(`
        INSERT INTO chat_message_reports (message_id, reporter_id, reason)
        VALUES (?, ?, ?)
    `, [messageId, reporterId, reason || 'Inappropriate content']);

    return { messageId, reporterId, success: true };
};

/**
 * Get reported messages for admin moderation queue
 */
const getChatReports = async (companyId = 1, statusFilter = 'ALL') => {
    let query = `
        SELECT 
            r.id,
            r.message_id,
            r.reporter_id,
            r.reason,
            r.status,
            r.moderator_id,
            r.resolution_note,
            r.moderated_at,
            r.created_at,
            m.conversation_id,
            m.message_text,
            m.is_deleted AS message_is_deleted,
            m.file_name,
            c.title AS channel_title,
            c.type AS channel_type,
            rep.name AS reporter_name,
            rep.username AS reporter_username,
            auth.name AS author_name,
            auth.username AS author_username,
            mod_u.name AS moderator_name
        FROM chat_message_reports r
        JOIN chat_messages m ON m.id = r.message_id
        JOIN chat_conversations c ON c.id = m.conversation_id
        JOIN users rep ON rep.id = r.reporter_id
        JOIN users auth ON auth.id = m.sender_id
        LEFT JOIN users mod_u ON mod_u.id = r.moderator_id
        WHERE c.company_id = ?
    `;
    const params = [companyId];

    if (statusFilter && statusFilter !== 'ALL') {
        query += " AND r.status = ?";
        params.push(statusFilter);
    }

    query += " ORDER BY FIELD(r.status, 'PENDING', 'REVIEWED', 'DISMISSED', 'DELETED'), r.created_at DESC";
    const [rows] = await db.execute(query, params);
    return rows;
};

/**
 * Moderate a reported message (DISMISSED, REVIEWED, or DELETED; enforces company isolation & Legal Hold)
 */
const moderateChatReport = async (reportId, moderatorId, action, resolutionNote = null, companyId = 1, isGlobalAdmin = false) => {
    const allowedActions = ['DISMISSED', 'REVIEWED', 'DELETED'];
    const targetStatus = allowedActions.includes(action) ? action : 'REVIEWED';

    const [rows] = await db.execute(`
        SELECT r.id, r.message_id, m.conversation_id, m.synced_announcement_id, c.company_id
        FROM chat_message_reports r
        JOIN chat_messages m ON m.id = r.message_id
        JOIN chat_conversations c ON c.id = m.conversation_id
        WHERE r.id = ? AND c.company_id = ?
    `, [reportId, companyId]);
    if (rows.length === 0) throw new Error("Report not found");

    const report = rows[0];

    if (targetStatus === 'DELETED') {
        const settings = await getChatSettings(report.company_id || companyId);
        if (settings.legal_hold_enabled && !isGlobalAdmin) {
            throw new Error("Corporate Legal Hold is enabled — reported messages cannot be deleted.");
        }
        await db.execute(
            "UPDATE chat_messages SET is_deleted = TRUE, deleted_at = NOW(), is_pinned = FALSE WHERE id = ?",
            [report.message_id]
        );
    }

    await db.execute(`
        UPDATE chat_message_reports
        SET status = ?, moderator_id = ?, resolution_note = ?, moderated_at = NOW()
        WHERE id = ?
    `, [targetStatus, moderatorId, resolutionNote || null, reportId]);

    return {
        reportId: Number(reportId),
        messageId: report.message_id,
        conversationId: report.conversation_id,
        companyId: report.company_id || companyId,
        syncedAnnouncementId: report.synced_announcement_id || null,
        status: targetStatus
    };
};

/**
 * Add or re-activate participant in channel
 */
const addChannelParticipant = async (conversationId, userId, role = 'MEMBER', actorId = null, isGlobalAdmin = false) => {
    if (actorId && !isGlobalAdmin) {
        const [actorRows] = await db.execute(
            "SELECT role FROM chat_participants WHERE conversation_id = ? AND user_id = ? AND status = 'ACTIVE'",
            [conversationId, actorId]
        );
        if (actorRows.length === 0 || actorRows[0].role !== 'ADMIN') {
            throw new Error("Only channel or system administrators can add members.");
        }
    }

    await db.execute(`
        INSERT INTO chat_participants (conversation_id, user_id, role, status, removed_at)
        VALUES (?, ?, ?, 'ACTIVE', NULL)
        ON DUPLICATE KEY UPDATE role = VALUES(role), status = 'ACTIVE', removed_at = NULL
    `, [conversationId, userId, role]);

    return { conversationId, userId, role };
};

/**
 * Remove participant from channel (preserves or hides historic messages per policy; blocks new content)
 */
const removeChannelParticipant = async (conversationId, targetUserId, actorId = null, isGlobalAdmin = false) => {
    if (actorId && !isGlobalAdmin) {
        const [actorRows] = await db.execute(
            "SELECT role FROM chat_participants WHERE conversation_id = ? AND user_id = ? AND status = 'ACTIVE'",
            [conversationId, actorId]
        );
        if (actorRows.length === 0 || actorRows[0].role !== 'ADMIN') {
            throw new Error("Only channel or system administrators can remove members.");
        }
    }

    await db.execute(
        "UPDATE chat_participants SET status = 'REMOVED', removed_at = NOW() WHERE conversation_id = ? AND user_id = ?",
        [conversationId, targetUserId]
    );
    return { conversationId, userId: targetUserId, removed: true };
};

/**
 * Promote/demote participant role inside a channel
 */
const updateParticipantRole = async (conversationId, targetUserId, role, actorId, isGlobalAdmin = false) => {
    if (!['ADMIN', 'MEMBER'].includes(role)) {
        throw new Error("Invalid participant role");
    }
    if (!isGlobalAdmin) {
        const [actorRows] = await db.execute(
            "SELECT role FROM chat_participants WHERE conversation_id = ? AND user_id = ? AND status = 'ACTIVE'",
            [conversationId, actorId]
        );
        if (actorRows.length === 0 || actorRows[0].role !== 'ADMIN') {
            throw new Error("Only channel or system administrators can change member roles.");
        }
    }

    await db.execute(
        "UPDATE chat_participants SET role = ? WHERE conversation_id = ? AND user_id = ? AND status = 'ACTIVE'",
        [role, conversationId, targetUserId]
    );
    return { conversationId, userId: targetUserId, role };
};

/**
 * Update channel governance settings (admin-only toggle, historic access policy, title, description)
 */
const updateChannelSettings = async (conversationId, actorId, isGlobalAdmin = false, data = {}) => {
    const [convRows] = await db.execute("SELECT * FROM chat_conversations WHERE id = ?", [conversationId]);
    if (convRows.length === 0) throw new Error("Channel not found");

    if (!isGlobalAdmin) {
        const [actorRows] = await db.execute(
            "SELECT role FROM chat_participants WHERE conversation_id = ? AND user_id = ? AND status = 'ACTIVE'",
            [conversationId, actorId]
        );
        if (actorRows.length === 0 || actorRows[0].role !== 'ADMIN') {
            throw new Error("Only channel or system administrators can modify channel settings.");
        }
    }

    const conv = convRows[0];
    const nextAdminOnly = data.is_admin_only !== undefined ? (data.is_admin_only ? 1 : 0) : (conv.is_admin_only ? 1 : 0);
    const nextHistoric = data.historic_access_on_remove || conv.historic_access_on_remove || 'VISIBLE';
    const nextTitle = data.title !== undefined ? data.title.trim() : conv.title;
    const nextDesc = data.description !== undefined ? data.description : conv.description;

    await db.execute(`
        UPDATE chat_conversations
        SET is_admin_only = ?, historic_access_on_remove = ?, title = ?, description = ?, updated_at = NOW()
        WHERE id = ?
    `, [nextAdminOnly, nextHistoric, nextTitle, nextDesc, conversationId]);

    const [updated] = await db.execute("SELECT * FROM chat_conversations WHERE id = ?", [conversationId]);
    return {
        ...updated[0],
        is_admin_only: Boolean(updated[0].is_admin_only)
    };
};

/**
 * Update user conversation preferences (pin / mute)
 */
const updateConversationPreferences = async (conversationId, userId, { is_pinned, is_muted }) => {
    const updates = [];
    const params = [];
    if (is_pinned !== undefined) {
        updates.push("is_pinned = ?");
        params.push(is_pinned ? 1 : 0);
    }
    if (is_muted !== undefined) {
        updates.push("is_muted = ?");
        params.push(is_muted ? 1 : 0);
    }
    if (updates.length === 0) return { conversationId, userId };

    params.push(conversationId, userId);
    await db.execute(
        `UPDATE chat_participants SET ${updates.join(", ")} WHERE conversation_id = ? AND user_id = ?`,
        params
    );
    return { conversationId: Number(conversationId), userId, is_pinned, is_muted };
};

/**
 * Get channel active participants list (verified participant or global admin in same company only)
 */
const getChannelParticipants = async (conversationId, userId, isGlobalAdmin = false, companyId = 1) => {
    const [accessRows] = await db.execute(`
        SELECT c.company_id, c.historic_access_on_remove, cp.status AS participant_status
        FROM chat_conversations c
        LEFT JOIN chat_participants cp ON cp.conversation_id = c.id AND cp.user_id = ?
        WHERE c.id = ?
    `, [userId, conversationId]);

    if (accessRows.length === 0) throw new Error("Conversation not found");
    const conv = accessRows[0];
    const sameCompany = Number(conv.company_id || 1) === Number(companyId || 1) || Number(companyId) === 1;
    const isMember = conv.participant_status === 'ACTIVE' || (conv.participant_status === 'REMOVED' && conv.historic_access_on_remove === 'VISIBLE');

    if (!isMember && !(isGlobalAdmin && sameCompany)) {
        const err = new Error("Access denied: You are not a member of this channel.");
        err.statusCode = 403;
        throw err;
    }

    const [rows] = await db.execute(`
        SELECT 
            cp.id, cp.conversation_id, cp.user_id, cp.role, cp.status, cp.joined_at,
            u.name, u.username, u.email, u.role AS system_role,
            dept.department_name
        FROM chat_participants cp
        JOIN users u ON u.id = cp.user_id
        LEFT JOIN departments dept ON dept.id = u.department_id
        WHERE cp.conversation_id = ? AND cp.status = 'ACTIVE'
        ORDER BY cp.role ASC, u.name ASC
    `, [conversationId]);
    return rows;
};

/**
 * Mark conversation read (active participants only)
 */
const markConversationRead = async (conversationId, userId) => {
    const [partRows] = await db.execute(
        "SELECT id FROM chat_participants WHERE conversation_id = ? AND user_id = ? AND status = 'ACTIVE'",
        [conversationId, userId]
    );
    if (partRows.length === 0) {
        const err = new Error("Access denied: Not an active participant.");
        err.statusCode = 403;
        throw err;
    }
    return await _markConversationReadInner(conversationId, userId, null);
};

const _markConversationReadInner = async (conversationId, userId, messageId = null) => {
    let targetMessageId = messageId;
    if (!targetMessageId) {
        const [maxRow] = await db.execute(
            "SELECT MAX(id) AS max_id FROM chat_messages WHERE conversation_id = ?",
            [conversationId]
        );
        targetMessageId = maxRow[0]?.max_id || 0;
    }

    await db.execute(`
        UPDATE chat_participants 
        SET last_read_message_id = GREATEST(COALESCE(last_read_message_id, 0), ?), last_read_at = NOW()
        WHERE conversation_id = ? AND user_id = ? AND status = 'ACTIVE'
    `, [targetMessageId, conversationId, userId]);

    return { conversationId: Number(conversationId), userId, lastReadMessageId: targetMessageId };
};

/**
 * Toggle message reaction emoji (active participants only, blocks deleted messages)
 */
const toggleMessageReaction = async (messageId, userId, emoji, companyId = 1) => {
    const [rows] = await db.execute(`
        SELECT m.id, m.conversation_id, m.reactions, m.is_deleted, cp.status AS participant_status
        FROM chat_messages m
        JOIN chat_conversations c ON c.id = m.conversation_id
        LEFT JOIN chat_participants cp ON cp.conversation_id = m.conversation_id AND cp.user_id = ?
        WHERE m.id = ?
    `, [userId, messageId]);
    if (rows.length === 0 || rows[0].is_deleted) throw new Error("Message not found");
    if (rows[0].participant_status !== 'ACTIVE') {
        const err = new Error("Access denied: You must be an active participant to react.");
        err.statusCode = 403;
        throw err;
    }

    const effectivePerms = await getMyUserChatPermissions(userId, companyId);
    if (!effectivePerms.is_admin && effectivePerms.can_send_messages === false) {
        const err = new Error("Your account has Read-Only chat access. Reactions are disabled.");
        err.statusCode = 403;
        throw err;
    }

    let reactions = rows[0].reactions;
    if (typeof reactions === 'string') {
        try { reactions = JSON.parse(reactions); } catch (_) { reactions = {}; }
    }
    reactions = reactions || {};

    let userList = reactions[emoji] || [];
    if (userList.includes(userId)) {
        userList = userList.filter(id => id !== userId);
        if (userList.length === 0) {
            delete reactions[emoji];
        } else {
            reactions[emoji] = userList;
        }
    } else {
        userList.push(userId);
        reactions[emoji] = userList;
    }

    await db.execute(
        "UPDATE chat_messages SET reactions = ? WHERE id = ?",
        [JSON.stringify(reactions), messageId]
    );

    return { messageId: Number(messageId), conversationId: rows[0].conversation_id, reactions };
};

/**
 * Verify access & download permission for a chat attachment
 */
const getAttachmentAccessInfo = async (messageId, userId, companyId = 1) => {
    const [rows] = await db.execute(`
        SELECT m.id, m.conversation_id, m.file_url, m.file_name, m.file_mime, m.is_deleted, m.created_at,
               c.company_id, c.historic_access_on_remove,
               cp.status AS participant_status, cp.removed_at
        FROM chat_messages m
        JOIN chat_conversations c ON c.id = m.conversation_id
        LEFT JOIN chat_participants cp ON cp.conversation_id = m.conversation_id AND cp.user_id = ?
        WHERE m.id = ?
    `, [userId, messageId]);

    if (rows.length === 0) throw new Error("Attachment not found");
    const row = rows[0];
    if (row.is_deleted || !row.file_url) throw new Error("Attachment is no longer available");
    if (!row.participant_status) throw new Error("Access denied: Not a conversation participant");
    if (row.participant_status === 'REMOVED') {
        if (row.historic_access_on_remove === 'HIDDEN' || (row.removed_at && new Date(row.created_at) > new Date(row.removed_at))) {
            throw new Error("Access denied: Attachment created after channel removal");
        }
    }

    const [uCompRows] = await db.execute("SELECT company_id FROM users WHERE id = ?", [userId]);
    const userCompanyId = Number(companyId || uCompRows[0]?.company_id || row.company_id || 1);
    const perms = await getMyUserChatPermissions(userId, userCompanyId);
    const convSettings = Number(row.company_id || userCompanyId) === userCompanyId
        ? null
        : await getChatSettings(row.company_id || userCompanyId);
    return {
        ...row,
        can_download_files: Boolean(perms.can_download_files && (convSettings ? convSettings.allow_file_downloads : true))
    };
};

/**
 * Fetch permissions per user type (including master chat permissions & active override counts)
 */
const getChatUserTypePermissions = async (companyId = 1) => {
    await ensureChatPermissionColumns();
    const [rows] = await db.execute(`
        SELECT 
            ut.id AS user_type_id,
            ut.type_name,
            COALESCE(cutp.can_send_messages, TRUE) AS can_send_messages,
            COALESCE(cutp.can_direct_chat, TRUE) AS can_direct_chat,
            COALESCE(cutp.can_create_group, TRUE) AS can_create_group,
            COALESCE(cutp.can_create_broadcast, FALSE) AS can_create_broadcast,
            COALESCE(cutp.can_send_files, TRUE) AS can_send_files,
            COALESCE(cutp.can_download_files, TRUE) AS can_download_files,
            utp_chat.can_read AS master_chat_read,
            utp_chat.can_write AS master_chat_write,
            (
                SELECT COUNT(*)
                FROM users u
                WHERE u.active = TRUE
                  AND u.user_type_id = ut.id
                  AND (u.company_id = ? OR EXISTS (SELECT 1 FROM user_companies uc WHERE uc.user_id = u.id AND uc.company_id = ?))
            ) AS user_count
        FROM user_types ut
        LEFT JOIN chat_user_type_permissions cutp ON cutp.user_type_id = ut.id AND cutp.company_id = ?
        LEFT JOIN user_type_permissions utp_chat ON utp_chat.user_type_id = ut.id AND utp_chat.master_name = 'chat'
        ORDER BY ut.type_name ASC
    `, [companyId, companyId, companyId]);

    return rows.map(r => ({
        ...r,
        user_count: Number(r.user_count || 0),
        master_chat_read: r.master_chat_read === null || r.master_chat_read === undefined ? true : Boolean(r.master_chat_read),
        master_chat_write: r.master_chat_write === null || r.master_chat_write === undefined ? true : Boolean(r.master_chat_write),
        can_send_messages: r.can_send_messages !== 0 && r.can_send_messages !== false,
        can_direct_chat: Boolean(r.can_direct_chat),
        can_create_group: Boolean(r.can_create_group),
        can_create_broadcast: Boolean(r.can_create_broadcast),
        can_send_files: Boolean(r.can_send_files),
        can_download_files: Boolean(r.can_download_files)
    }));
};

/**
 * Save user type chat permission
 */
const saveChatUserTypePermission = async (companyId = 1, userTypeId, perms) => {
    await ensureChatPermissionColumns();
    await db.execute(`
        INSERT INTO chat_user_type_permissions (company_id, user_type_id, can_send_messages, can_direct_chat, can_create_group, can_create_broadcast, can_send_files, can_download_files)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
            can_send_messages = VALUES(can_send_messages),
            can_direct_chat = VALUES(can_direct_chat),
            can_create_group = VALUES(can_create_group),
            can_create_broadcast = VALUES(can_create_broadcast),
            can_send_files = VALUES(can_send_files),
            can_download_files = VALUES(can_download_files)
    `, [
        companyId,
        userTypeId,
        perms.can_send_messages !== false ? 1 : 0,
        perms.can_direct_chat ? 1 : 0,
        perms.can_create_group ? 1 : 0,
        perms.can_create_broadcast ? 1 : 0,
        perms.can_send_files ? 1 : 0,
        perms.can_download_files !== false ? 1 : 0
    ]);

    return { userTypeId, ...perms };
};

/**
 * Fetch all departments with their Chat Governance Rules (within-dept chat, cross-dept scope & capability defaults)
 */
const getAllDepartmentChatPermissions = async (companyId = 1) => {
    await ensureChatPermissionColumns();
    const query = `
        SELECT
            d.id AS department_id,
            d.company_id,
            d.department_name,
            d.description,
            d.head_of_department,
            d.status,
            COALESCE(cdp.allow_internal_chat, TRUE) AS allow_internal_chat,
            COALESCE(cdp.cross_dept_scope, 'NONE') AS cross_dept_scope,
            cdp.allowed_department_ids,
            cdp.can_send_messages,
            cdp.can_direct_chat,
            cdp.can_create_group,
            cdp.can_create_broadcast,
            cdp.can_send_files,
            cdp.can_download_files,
            (
                SELECT COUNT(DISTINCT u.id)
                FROM users u
                LEFT JOIN user_departments ud ON ud.user_id = u.id
                WHERE u.active = TRUE AND (u.department_id = d.id OR ud.department_id = d.id)
            ) AS member_count
        FROM departments d
        LEFT JOIN chat_department_permissions cdp ON cdp.department_id = d.id AND cdp.company_id = ?
        WHERE (d.company_id = ? OR d.company_id IS NULL) AND (d.status = 'ACTIVE' OR d.status IS NULL)
        ORDER BY d.department_name ASC
    `;
    const [rows] = await db.execute(query, [companyId, companyId]);
    const parseNullableBool = (v) => (v === null || v === undefined ? null : Boolean(v));
    return rows.map(r => ({
        ...r,
        member_count: Number(r.member_count || 0),
        allow_internal_chat: Boolean(r.allow_internal_chat),
        cross_dept_scope: r.cross_dept_scope || 'NONE',
        allowed_department_ids: parseJsonIdList(r.allowed_department_ids),
        can_send_messages: parseNullableBool(r.can_send_messages),
        can_direct_chat: parseNullableBool(r.can_direct_chat),
        can_create_group: parseNullableBool(r.can_create_group),
        can_create_broadcast: parseNullableBool(r.can_create_broadcast),
        can_send_files: parseNullableBool(r.can_send_files),
        can_download_files: parseNullableBool(r.can_download_files)
    }));
};

/**
 * Save / Update Department-Level Chat Governance Rules
 */
const saveDepartmentChatPermission = async (companyId = 1, departmentId, data = {}) => {
    await ensureChatPermissionColumns();
    const {
        allow_internal_chat = true,
        cross_dept_scope = 'NONE',
        allowed_department_ids = [],
        can_send_messages = null,
        can_direct_chat = null,
        can_create_group = null,
        can_create_broadcast = null,
        can_send_files = null,
        can_download_files = null
    } = data;

    const validScope = ['NONE', 'SELECTED', 'ALL'].includes(cross_dept_scope) ? cross_dept_scope : 'NONE';
    const toNullableBit = (v) => (v === null || v === undefined ? null : (v ? 1 : 0));
    const cleanAllowedIds = validScope === 'SELECTED' ? parseJsonIdList(allowed_department_ids) : [];
    const formattedAllowed = cleanAllowedIds.length > 0 ? JSON.stringify(cleanAllowedIds) : null;

    await db.execute(`
        INSERT INTO chat_department_permissions
        (company_id, department_id, allow_internal_chat, cross_dept_scope, allowed_department_ids, can_send_messages, can_direct_chat, can_create_group, can_create_broadcast, can_send_files, can_download_files)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
            allow_internal_chat = VALUES(allow_internal_chat),
            cross_dept_scope = VALUES(cross_dept_scope),
            allowed_department_ids = VALUES(allowed_department_ids),
            can_send_messages = VALUES(can_send_messages),
            can_direct_chat = VALUES(can_direct_chat),
            can_create_group = VALUES(can_create_group),
            can_create_broadcast = VALUES(can_create_broadcast),
            can_send_files = VALUES(can_send_files),
            can_download_files = VALUES(can_download_files),
            updated_at = NOW()
    `, [
        companyId,
        departmentId,
        allow_internal_chat !== false ? 1 : 0,
        validScope,
        formattedAllowed,
        toNullableBit(can_send_messages),
        toNullableBit(can_direct_chat),
        toNullableBit(can_create_group),
        toNullableBit(can_create_broadcast),
        toNullableBit(can_send_files),
        toNullableBit(can_download_files)
    ]);

    return {
        departmentId: Number(departmentId),
        allow_internal_chat: allow_internal_chat !== false,
        cross_dept_scope: validScope,
        allowed_department_ids: cleanAllowedIds,
        can_send_messages,
        can_direct_chat,
        can_create_group,
        can_create_broadcast,
        can_send_files,
        can_download_files
    };
};

/**
 * Fetch all users with their merged Chat & Department Scope permissions (Role -> Department -> User overrides)
 * Accurately resolves multi-department memberships (user_departments) and multi-company access (user_companies).
 */
const getAllUserChatPermissions = async (companyId = 1) => {
    await ensureChatPermissionColumns();
    const query = `
        SELECT 
            u.id AS user_id, 
            u.name, 
            u.username, 
            u.email, 
            u.role, 
            u.active,
            u.company_id AS user_primary_company_id,
            u.department_id, 
            dept.department_name, 
            u.user_type_id,
            ut.type_name,
            utp_chat.can_read AS master_chat_read,
            utp_chat.can_write AS master_chat_write,
            cudp.chat_scope AS raw_user_chat_scope,
            cudp.allowed_department_ids,
            COALESCE(cutp.can_send_messages, cutp_def.can_send_messages, TRUE) AS ut_can_send_messages,
            COALESCE(cutp.can_direct_chat, cutp_def.can_direct_chat, TRUE) AS ut_can_direct_chat,
            COALESCE(cutp.can_create_group, cutp_def.can_create_group, TRUE) AS ut_can_create_group,
            COALESCE(cutp.can_create_broadcast, cutp_def.can_create_broadcast, FALSE) AS ut_can_create_broadcast,
            COALESCE(cutp.can_send_files, cutp_def.can_send_files, TRUE) AS ut_can_send_files,
            COALESCE(cutp.can_download_files, cutp_def.can_download_files, TRUE) AS ut_can_download_files,
            cudp.can_send_messages AS override_can_send_messages,
            cudp.can_direct_chat AS override_can_direct_chat,
            cudp.can_create_group AS override_can_create_group,
            cudp.can_create_broadcast AS override_can_create_broadcast,
            cudp.can_send_files AS override_can_send_files,
            cudp.can_download_files AS override_can_download_files
        FROM users u
        LEFT JOIN departments dept ON dept.id = u.department_id
        LEFT JOIN user_types ut ON ut.id = u.user_type_id
        LEFT JOIN user_type_permissions utp_chat ON utp_chat.user_type_id = u.user_type_id AND utp_chat.master_name = 'chat'
        LEFT JOIN chat_user_type_permissions cutp ON cutp.user_type_id = u.user_type_id AND cutp.company_id = ?
        LEFT JOIN chat_user_type_permissions cutp_def ON cutp_def.user_type_id = u.user_type_id AND cutp_def.company_id = 1
        LEFT JOIN chat_user_department_permissions cudp ON cudp.user_id = u.id
        WHERE u.active = TRUE
          AND (u.company_id = ? OR EXISTS (SELECT 1 FROM user_companies uc WHERE uc.user_id = u.id AND uc.company_id = ?))
        ORDER BY u.name ASC
    `;
    const [rows] = await db.execute(query, [companyId, companyId, companyId]);
    const parseNullableBool = (v) => (v === null || v === undefined ? null : Boolean(v));

    // Batch-resolve all departments (users.department_id + user_departments) & their chat_department_permissions
    const userDeptMap = new Map();
    const allDeptIdsSet = new Set();
    for (const r of rows) {
        const set = new Set();
        if (r.department_id) {
            set.add(Number(r.department_id));
            allDeptIdsSet.add(Number(r.department_id));
        }
        userDeptMap.set(Number(r.user_id), set);
    }

    const userIds = rows.map(r => Number(r.user_id));
    if (userIds.length > 0) {
        try {
            const ph = userIds.map(() => "?").join(",");
            const [udRows] = await db.execute(
                `SELECT ud.user_id, ud.department_id, d.department_name
                 FROM user_departments ud
                 JOIN departments d ON d.id = ud.department_id
                 WHERE ud.user_id IN (${ph})
                 ORDER BY d.department_name ASC`,
                userIds
            );
            for (const row of udRows) {
                const set = userDeptMap.get(Number(row.user_id));
                if (set && row.department_id) {
                    set.add(Number(row.department_id));
                    allDeptIdsSet.add(Number(row.department_id));
                }
            }
        } catch (_) {}
    }

    const deptInfoMap = new Map();
    const cdpByDeptId = new Map();
    const allDeptIds = Array.from(allDeptIdsSet);
    if (allDeptIds.length > 0) {
        const ph = allDeptIds.map(() => "?").join(",");
        try {
            const [dRows] = await db.execute(
                `SELECT id, department_name, company_id FROM departments WHERE id IN (${ph})`,
                allDeptIds
            );
            for (const d of dRows) deptInfoMap.set(Number(d.id), d);
        } catch (_) {}
        try {
            const [cdpRows] = await db.execute(
                `SELECT * FROM chat_department_permissions WHERE company_id = ? AND department_id IN (${ph})`,
                [companyId, ...allDeptIds]
            );
            for (const cdp of cdpRows) cdpByDeptId.set(Number(cdp.department_id), cdp);

            const missingIds = allDeptIds.filter(did => !cdpByDeptId.has(did));
            if (missingIds.length > 0) {
                const ph2 = missingIds.map(() => "?").join(",");
                const [fallbackCdp] = await db.execute(
                    `SELECT cdp.* FROM chat_department_permissions cdp
                     JOIN departments d ON d.id = cdp.department_id
                     WHERE cdp.department_id IN (${ph2}) AND cdp.company_id = d.company_id`,
                    missingIds
                );
                for (const cdp of fallbackCdp) cdpByDeptId.set(Number(cdp.department_id), cdp);
            }
        } catch (_) {}
    }

    return rows.map(r => {
        const isAdminRole = isUserGlobalAdminRole(r.role);
        const deptIds = Array.from(userDeptMap.get(Number(r.user_id)) || []);
        const deptNames = deptIds
            .map(did => deptInfoMap.get(did)?.department_name || (Number(r.department_id) === did ? r.department_name : null))
            .filter(Boolean);
        const primaryDeptId = r.department_id || deptIds[0] || null;
        const primaryDeptName = deptNames.join(", ") || r.department_name || null;
        const cdpRows = deptIds.map(did => cdpByDeptId.get(did)).filter(Boolean);

        const deptAllowInternal = deptIds.length === 0
            ? true
            : deptIds.some(did => {
                const rule = cdpByDeptId.get(did);
                return rule ? Boolean(rule.allow_internal_chat) : true;
            });

        let deptCrossScope = "NONE";
        const deptCrossAllowed = new Set();
        if (cdpRows.some(c => c.cross_dept_scope === "ALL")) {
            deptCrossScope = "ALL";
        } else {
            for (const c of cdpRows) {
                if (c.cross_dept_scope === "SELECTED") {
                    for (const tid of parseJsonIdList(c.allowed_department_ids)) deptCrossAllowed.add(tid);
                }
            }
            if (deptCrossAllowed.size > 0) deptCrossScope = "SELECTED";
        }

        const masterRead = r.master_chat_read === null || r.master_chat_read === undefined ? true : Boolean(r.master_chat_read);
        const masterWrite = r.master_chat_write === null || r.master_chat_write === undefined ? true : Boolean(r.master_chat_write);

        const resolveDeptOrRole = (field, utVal) => {
            const deptOvs = cdpRows.filter(c => c[field] !== null && c[field] !== undefined);
            if (deptOvs.length > 0) return deptOvs.every(c => Boolean(c[field]));
            return Boolean(utVal);
        };

        const roleCanSendMsgs = masterRead && masterWrite && resolveDeptOrRole("can_send_messages", r.ut_can_send_messages);
        const roleCanDirect = resolveDeptOrRole("can_direct_chat", r.ut_can_direct_chat);
        const roleCanGroup = resolveDeptOrRole("can_create_group", r.ut_can_create_group);
        const roleCanBroadcast = resolveDeptOrRole("can_create_broadcast", r.ut_can_create_broadcast);
        const roleCanSendFiles = resolveDeptOrRole("can_send_files", r.ut_can_send_files);
        const roleCanDownload = resolveDeptOrRole("can_download_files", r.ut_can_download_files);

        const ovSendMsgs = parseNullableBool(r.override_can_send_messages);
        const ovDirect = parseNullableBool(r.override_can_direct_chat);
        const ovGroup = parseNullableBool(r.override_can_create_group);
        const ovBroadcast = parseNullableBool(r.override_can_create_broadcast);
        const ovSendFiles = parseNullableBool(r.override_can_send_files);
        const ovDownload = parseNullableBool(r.override_can_download_files);

        const canSendMsgs = isAdminRole ? true : (ovSendMsgs !== null ? (masterRead && masterWrite && ovSendMsgs) : roleCanSendMsgs);

        return {
            user_id: r.user_id,
            name: r.name,
            username: r.username,
            email: r.email,
            role: r.role,
            active: r.active,
            department_id: primaryDeptId,
            department_ids: deptIds,
            department_name: primaryDeptName,
            user_type_id: r.user_type_id,
            type_name: r.type_name,
            master_chat_read: masterRead,
            master_chat_write: masterWrite,
            chat_scope: isAdminRole ? "COMPANY_WIDE" : (r.raw_user_chat_scope || "INHERIT_DEPT"),
            allowed_department_ids: parseJsonIdList(r.allowed_department_ids),
            dept_allow_internal_chat: deptAllowInternal,
            dept_cross_dept_scope: deptCrossScope,
            dept_allowed_department_ids: Array.from(deptCrossAllowed),
            override_can_send_messages: ovSendMsgs,
            override_can_direct_chat: ovDirect,
            override_can_create_group: ovGroup,
            override_can_create_broadcast: ovBroadcast,
            override_can_send_files: ovSendFiles,
            override_can_download_files: ovDownload,
            role_can_send_messages: roleCanSendMsgs,
            role_can_direct_chat: roleCanDirect,
            role_can_create_group: roleCanGroup,
            role_can_create_broadcast: roleCanBroadcast,
            role_can_send_files: roleCanSendFiles,
            role_can_download_files: roleCanDownload,
            can_send_messages: canSendMsgs,
            can_direct_chat: isAdminRole ? true : (ovDirect !== null ? ovDirect : roleCanDirect),
            can_create_group: isAdminRole ? true : (ovGroup !== null ? ovGroup : roleCanGroup),
            can_create_broadcast: isAdminRole ? true : (ovBroadcast !== null ? ovBroadcast : roleCanBroadcast),
            can_send_files: isAdminRole ? true : (ovSendFiles !== null ? ovSendFiles : roleCanSendFiles),
            can_download_files: isAdminRole ? true : (ovDownload !== null ? ovDownload : roleCanDownload)
        };
    });
};

/**
 * Save / Update User specific Chat & Department Scope permission (INHERIT_DEPT + null = inherit Role/Dept)
 */
const saveUserChatPermission = async (companyId = 1, userId, data) => {
    await ensureChatPermissionColumns();
    const {
        chat_scope = 'INHERIT_DEPT',
        allowed_department_ids = [],
        can_send_messages = null,
        can_direct_chat = null,
        can_create_group = null,
        can_create_broadcast = null,
        can_send_files = null,
        can_download_files = null
    } = data;

    const validScope = ['INHERIT_DEPT', 'DEPARTMENT_ONLY', 'MULTI_DEPARTMENT', 'COMPANY_WIDE'].includes(chat_scope)
        ? chat_scope
        : 'INHERIT_DEPT';

    const toNullableBit = (v) => (v === null || v === undefined ? null : (v ? 1 : 0));

    const formattedAllowedDepts = Array.isArray(allowed_department_ids) && allowed_department_ids.length > 0
        ? JSON.stringify(allowed_department_ids)
        : null;

    await db.execute(`
        INSERT INTO chat_user_department_permissions 
        (company_id, user_id, chat_scope, allowed_department_ids, can_send_messages, can_direct_chat, can_create_group, can_create_broadcast, can_send_files, can_download_files)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
            company_id = VALUES(company_id),
            chat_scope = VALUES(chat_scope),
            allowed_department_ids = VALUES(allowed_department_ids),
            can_send_messages = VALUES(can_send_messages),
            can_direct_chat = VALUES(can_direct_chat),
            can_create_group = VALUES(can_create_group),
            can_create_broadcast = VALUES(can_create_broadcast),
            can_send_files = VALUES(can_send_files),
            can_download_files = VALUES(can_download_files),
            updated_at = NOW()
    `, [
        companyId,
        userId,
        validScope,
        formattedAllowedDepts,
        toNullableBit(can_send_messages),
        toNullableBit(can_direct_chat),
        toNullableBit(can_create_group),
        toNullableBit(can_create_broadcast),
        toNullableBit(can_send_files),
        toNullableBit(can_download_files)
    ]);

    return { userId, ...data };
};

/**
 * Toggle personal bookmark for a message after verifying participant access
 */
const toggleBookmarkMessage = async (messageId, userId, companyId = 1) => {
    const [rows] = await db.execute(`
        SELECT m.id, m.conversation_id, m.created_at, c.company_id AS conv_company_id, c.historic_access_on_remove, p.status, p.removed_at
        FROM chat_messages m
        JOIN chat_conversations c ON c.id = m.conversation_id
        JOIN chat_participants p ON p.conversation_id = m.conversation_id AND p.user_id = ?
        WHERE m.id = ? AND m.is_deleted = FALSE
    `, [userId, messageId]);

    if (!rows.length) {
        const err = new Error("Message not found or access denied.");
        err.statusCode = 403;
        throw err;
    }

    const msg = rows[0];
    if (msg.status === 'REMOVED') {
        if (msg.historic_access_on_remove === 'HIDDEN') {
            const err = new Error("You were removed from this conversation.");
            err.statusCode = 403;
            throw err;
        }
        if (msg.removed_at && new Date(msg.created_at) > new Date(msg.removed_at)) {
            const err = new Error("Access denied for messages after your removal.");
            err.statusCode = 403;
            throw err;
        }
    }

    const [existing] = await db.execute(
        `SELECT id FROM chat_message_bookmarks WHERE message_id = ? AND user_id = ?`,
        [messageId, userId]
    );

    if (existing.length) {
        await db.execute(`DELETE FROM chat_message_bookmarks WHERE id = ?`, [existing[0].id]);
        return { message_id: Number(messageId), bookmarked: false };
    }

    await db.execute(
        `INSERT INTO chat_message_bookmarks (message_id, user_id) VALUES (?, ?)`,
        [messageId, userId]
    );
    return { message_id: Number(messageId), bookmarked: true };
};

/**
 * Forward an accessible message (text, attachment, or KB article) to one or more target conversations
 */
const forwardChatMessage = async (messageId, userId, targetConversationIds = [], companyId = 1) => {
    const cleanTargetIds = [...new Set(
        (Array.isArray(targetConversationIds) ? targetConversationIds : [])
            .map(id => parseInt(id, 10))
            .filter(id => Number.isFinite(id) && id > 0)
    )].slice(0, 15);

    if (cleanTargetIds.length === 0) {
        const err = new Error("Select at least one conversation to forward to.");
        err.statusCode = 400;
        throw err;
    }

    const [rows] = await db.execute(`
        SELECT
            m.id, m.conversation_id, m.sender_id, m.message_text, m.message_type,
            m.file_url, m.file_name, m.file_size, m.file_mime, m.is_deleted,
            m.publish_at, m.metadata, m.created_at,
            c.company_id, c.type AS conv_type, c.title AS conv_title, c.historic_access_on_remove,
            p.status AS participant_status, p.removed_at,
            u.name AS sender_name, u.username AS sender_username
        FROM chat_messages m
        JOIN chat_conversations c ON c.id = m.conversation_id
        JOIN chat_participants p ON p.conversation_id = m.conversation_id AND p.user_id = ?
        JOIN users u ON u.id = m.sender_id
        WHERE m.id = ? AND m.is_deleted = FALSE
    `, [userId, messageId]);

    if (!rows.length) {
        const err = new Error("Message not found or access denied.");
        err.statusCode = 403;
        throw err;
    }

    const src = rows[0];
    if (src.participant_status === 'REMOVED') {
        if (src.historic_access_on_remove === 'HIDDEN' || (src.removed_at && new Date(src.created_at) > new Date(src.removed_at))) {
            const err = new Error("Access denied: Cannot forward messages outside your access window.");
            err.statusCode = 403;
            throw err;
        }
    }
    if (src.publish_at && new Date(src.publish_at).getTime() > Date.now() && Number(src.sender_id) !== Number(userId)) {
        const err = new Error("Scheduled message is not yet published.");
        err.statusCode = 403;
        throw err;
    }

    let srcMeta = {};
    if (src.metadata) {
        try {
            srcMeta = typeof src.metadata === 'string' ? JSON.parse(src.metadata) : src.metadata;
        } catch (_) { srcMeta = {}; }
    }

    const forwardedMetadata = {
        ...srcMeta,
        forwarded: true,
        forwarded_from_message_id: Number(src.id),
        forwarded_from_conversation_id: Number(src.conversation_id),
        forwarded_from_sender_id: Number(src.sender_id),
        forwarded_from_sender_name: src.sender_name || src.sender_username || "Colleague",
        forwarded_from_channel_title: src.conv_title || (src.conv_type === "DIRECT" ? "Direct Message" : "Channel"),
        forwarded_original_created_at: src.created_at
    };

    const forwardedMessages = [];
    const failedTargets = [];

    for (const targetConvId of cleanTargetIds) {
        try {
            const msg = await sendMessage({
                conversationId: targetConvId,
                companyId,
                senderId: userId,
                messageText: src.message_text || "",
                messageType: src.message_type === 'SYSTEM' ? 'TEXT' : (src.message_type || 'TEXT'),
                fileUrl: src.file_url || null,
                fileName: src.file_name || null,
                fileSize: src.file_size || null,
                fileMime: src.file_mime || null,
                parentMessageId: null,
                isAnnouncement: false,
                metadata: forwardedMetadata
            });
            forwardedMessages.push(msg);
        } catch (targetErr) {
            failedTargets.push({ conversationId: targetConvId, error: targetErr.message });
        }
    }

    if (forwardedMessages.length === 0) {
        const err = new Error(failedTargets[0]?.error || "Unable to forward message to the selected chat(s).");
        err.statusCode = 400;
        throw err;
    }

    return { forwardedMessages, failedTargets };
};

/**
 * List personal bookmarked messages for a user across accessible conversations with full sender/time details
 */
const getUserBookmarkedMessages = async (userId, companyId = 1, limit = 100) => {
    const settings = await getChatSettings(companyId);
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 200);
    const params = [userId, userId, userId, userId];

    let accessClause = "AND (p.status = 'ACTIVE' OR (p.status = 'REMOVED' AND COALESCE(c.historic_access_on_remove, ?) = 'VISIBLE' AND (p.removed_at IS NULL OR m.created_at <= p.removed_at)))";
    params.push(settings.default_historic_access || 'VISIBLE');

    if (settings.message_retention_days > 0 && !settings.legal_hold_enabled) {
        accessClause += " AND m.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)";
        params.push(settings.message_retention_days);
    }

    params.push(userId);

    const [rows] = await db.execute(`
        SELECT
            cmb.id AS bookmark_id,
            cmb.created_at AS bookmarked_at,
            m.id,
            m.conversation_id,
            m.sender_id,
            CASE WHEN m.sender_id = ? THEN 1 ELSE 0 END AS is_sent_by_me,
            m.message_text,
            m.message_type,
            m.file_url,
            m.file_name,
            m.file_size,
            m.file_mime,
            m.metadata,
            m.is_pinned,
            m.is_edited,
            m.edited_at,
            m.is_announcement,
            m.announcement_title,
            m.created_at,
            c.type AS conversation_type,
            c.title AS conversation_title,
            (
                SELECT u2.name FROM chat_participants p2
                JOIN users u2 ON u2.id = p2.user_id
                WHERE p2.conversation_id = c.id AND p2.user_id != ?
                LIMIT 1
            ) AS other_user_name,
            u.name AS sender_name,
            u.username AS sender_username,
            u.role AS sender_role,
            s_dept.department_name AS sender_department
        FROM chat_message_bookmarks cmb
        JOIN chat_messages m ON m.id = cmb.message_id
        JOIN chat_conversations c ON c.id = m.conversation_id
        JOIN chat_participants p ON p.conversation_id = c.id AND p.user_id = ?
        JOIN users u ON u.id = m.sender_id
        LEFT JOIN departments s_dept ON s_dept.id = u.department_id
        WHERE cmb.user_id = ?
          AND m.is_deleted = FALSE
          ${accessClause}
          AND (m.publish_at IS NULL OR m.publish_at <= NOW() OR m.sender_id = ?)
        ORDER BY cmb.created_at DESC
        LIMIT ${safeLimit}
    `, params);

    return rows.map(r => ({
        ...r,
        is_sent_by_me: Boolean(r.is_sent_by_me),
        is_pinned: Boolean(r.is_pinned),
        is_edited: Boolean(r.is_edited),
        is_announcement: Boolean(r.is_announcement)
    }));
};

/**
 * Cross-conversation message search honoring membership, removal cutoff, scheduled publish time, and retention
 */
const searchChatMessages = async (userId, companyId = 1, searchQuery = "", limit = 30) => {
    const trimmed = String(searchQuery || "").trim();
    if (!trimmed) return [];

    const settings = await getChatSettings(companyId);
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 30, 1), 50);
    const likePattern = `%${trimmed}%`;

    const params = [userId, userId];
    let accessClause = "AND (p.status = 'ACTIVE' OR (p.status = 'REMOVED' AND COALESCE(c.historic_access_on_remove, ?) = 'VISIBLE' AND (p.removed_at IS NULL OR m.created_at <= p.removed_at)))";
    params.push(settings.default_historic_access || 'VISIBLE');

    if (settings.message_retention_days > 0 && !settings.legal_hold_enabled) {
        accessClause += " AND m.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)";
        params.push(settings.message_retention_days);
    }

    params.push(userId, likePattern, likePattern, likePattern);

    const [rows] = await db.execute(`
        SELECT
            m.id,
            m.conversation_id,
            m.sender_id,
            m.message_text,
            m.message_type,
            m.file_name,
            m.is_announcement,
            m.announcement_title,
            m.created_at,
            c.type AS conversation_type,
            c.title AS conversation_title,
            (
                SELECT u2.name FROM chat_participants p2
                JOIN users u2 ON u2.id = p2.user_id
                WHERE p2.conversation_id = c.id AND p2.user_id != ?
                LIMIT 1
            ) AS other_user_name,
            u.name AS sender_name,
            u.username AS sender_username
        FROM chat_messages m
        JOIN chat_conversations c ON c.id = m.conversation_id
        JOIN chat_participants p ON p.conversation_id = c.id AND p.user_id = ?
        JOIN users u ON u.id = m.sender_id
        WHERE m.is_deleted = FALSE
          ${accessClause}
          AND (m.publish_at IS NULL OR m.publish_at <= NOW() OR m.sender_id = ?)
          AND (m.message_text LIKE ? OR m.file_name LIKE ? OR m.announcement_title LIKE ?)
        ORDER BY m.created_at DESC
        LIMIT ${safeLimit}
    `, params);

    return rows;
};

/**
 * Compliance chat history export honoring allow_chat_export policy, membership, cutoff & retention
 */
const exportConversationMessages = async (conversationId, userId, companyId = 1) => {
    const settings = await getChatSettings(companyId);
    if (!settings.allow_chat_export) {
        const err = new Error("Chat history export is disabled by organization policy.");
        err.statusCode = 403;
        throw err;
    }

    const [convRows] = await db.execute(
        `SELECT c.id, c.type, c.title, c.created_at
         FROM chat_conversations c
         JOIN chat_participants cp ON cp.conversation_id = c.id AND cp.user_id = ?
         WHERE c.id = ?`,
        [userId, conversationId]
    );
    if (!convRows.length) {
        const err = new Error("Conversation not found.");
        err.statusCode = 404;
        throw err;
    }

    const messages = await getConversationMessages(conversationId, userId, companyId, 1000, null);
    return {
        conversation: convRows[0],
        exported_at: new Date().toISOString(),
        legal_hold_enabled: Boolean(settings.legal_hold_enabled),
        messages
    };
};

module.exports = {
    createChatTables,
    getOrCreateDirectConversation,
    createGroupOrBroadcast,
    getUserConversations,
    getConversationMessages,
    sendMessage,
    markConversationRead,
    toggleMessageReaction,
    getChatSettings,
    updateChatSettings,
    getChatUserTypePermissions,
    saveChatUserTypePermission,
    getAllUserChatPermissions,
    saveUserChatPermission,
    getAllDepartmentChatPermissions,
    saveDepartmentChatPermission,
    getUserEffectiveDepartmentIds,
    editMessage,
    deleteMessage,
    togglePinMessage,
    acknowledgeAnnouncement,
    getAnnouncementAcks,
    reportChatMessage,
    getChatReports,
    moderateChatReport,
    addChannelParticipant,
    removeChannelParticipant,
    updateParticipantRole,
    updateChannelSettings,
    updateConversationPreferences,
    getChannelParticipants,
    getMyUserChatPermissions,
    getAttachmentAccessInfo,
    toggleBookmarkMessage,
    getUserBookmarkedMessages,
    forwardChatMessage,
    searchChatMessages,
    exportConversationMessages
};
