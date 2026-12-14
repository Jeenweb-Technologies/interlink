const db = require("../config/db.js");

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
            can_direct_chat BOOLEAN DEFAULT TRUE,
            can_create_group BOOLEAN DEFAULT TRUE,
            can_create_broadcast BOOLEAN DEFAULT FALSE,
            can_send_files BOOLEAN DEFAULT TRUE,
            can_download_files BOOLEAN DEFAULT TRUE,
            UNIQUE KEY uq_cutp (company_id, user_type_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    await ensureColumn("chat_user_type_permissions", "can_download_files", "BOOLEAN DEFAULT TRUE");

    // 6. User Specific Department Communication Permissions Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS chat_user_department_permissions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_id INT DEFAULT 1,
            user_id INT NOT NULL,
            chat_scope ENUM('DEPARTMENT_ONLY', 'MULTI_DEPARTMENT', 'COMPANY_WIDE') NOT NULL DEFAULT 'DEPARTMENT_ONLY',
            allowed_department_ids JSON DEFAULT NULL,
            can_direct_chat BOOLEAN DEFAULT TRUE,
            can_create_group BOOLEAN DEFAULT TRUE,
            can_create_broadcast BOOLEAN DEFAULT FALSE,
            can_send_files BOOLEAN DEFAULT TRUE,
            can_download_files BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_cudp_user (user_id),
            INDEX idx_cudp_company (company_id),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    await ensureColumn("chat_user_department_permissions", "can_download_files", "BOOLEAN DEFAULT TRUE");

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

/**
 * Compute active user effective chat permissions by merging Global Settings + User Type + User Overrides
 */
const getMyUserChatPermissions = async (userId, companyId = 1) => {
    const globalSettings = await getChatSettings(companyId);

    const [userRows] = await db.execute(
        "SELECT id, role, user_type_id, department_id FROM users WHERE id = ?",
        [userId]
    );
    if (userRows.length === 0) {
        return {
            is_admin: false,
            ...globalSettings,
            can_direct_chat: false,
            can_create_group: false,
            can_create_broadcast: false,
            can_send_files: false,
            can_download_files: false
        };
    }

    const u = userRows[0];
    const isGlobalAdmin = isUserGlobalAdminRole(u.role);

    if (isGlobalAdmin) {
        return {
            is_admin: true,
            department_id: u.department_id || null,
            chat_scope: "COMPANY_WIDE",
            allowed_department_ids: [],
            can_direct_chat: true,
            can_create_group: globalSettings.allow_group_creation !== "DISABLED",
            can_create_broadcast: globalSettings.allow_broadcast_creation !== "DISABLED",
            can_send_files: globalSettings.allow_file_sharing,
            can_download_files: globalSettings.allow_file_downloads,
            allow_file_downloads: globalSettings.allow_file_downloads,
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

    const [udpRows] = await db.execute(
        "SELECT * FROM chat_user_department_permissions WHERE user_id = ? AND company_id = ?",
        [userId, companyId]
    );
    const [utpRows] = u.user_type_id
        ? await db.execute(
            "SELECT * FROM chat_user_type_permissions WHERE user_type_id = ? AND company_id = ?",
            [u.user_type_id, companyId]
        )
        : [[]];

    const udp = udpRows[0] || null;
    const utp = utpRows[0] || null;

    const resolveCap = (field, defaultVal) => {
        if (udp && udp[field] !== undefined && udp[field] !== null) return Boolean(udp[field]);
        if (utp && utp[field] !== undefined && utp[field] !== null) return Boolean(utp[field]);
        return defaultVal;
    };

    const userCanDirect = resolveCap("can_direct_chat", true);
    const userCanGroup = resolveCap("can_create_group", true);
    const userCanBroadcast = resolveCap("can_create_broadcast", false);
    const userCanSendFiles = resolveCap("can_send_files", true);
    const userCanDownload = resolveCap("can_download_files", true);

    let parsedAllowedDepts = [];
    if (udp?.allowed_department_ids) {
        try {
            parsedAllowedDepts = typeof udp.allowed_department_ids === "string"
                ? JSON.parse(udp.allowed_department_ids)
                : udp.allowed_department_ids;
        } catch (_) {
            parsedAllowedDepts = [];
        }
    }

    return {
        is_admin: false,
        department_id: u.department_id || null,
        chat_scope: udp?.chat_scope || "DEPARTMENT_ONLY",
        allowed_department_ids: Array.isArray(parsedAllowedDepts) ? parsedAllowedDepts : [],
        can_direct_chat: globalSettings.allow_direct_messaging && userCanDirect,
        can_create_group: globalSettings.allow_group_creation === "ALL" && userCanGroup,
        can_create_broadcast: globalSettings.allow_broadcast_creation === "ALL" && userCanBroadcast,
        can_send_files: globalSettings.allow_file_sharing && userCanSendFiles,
        can_download_files: globalSettings.allow_file_downloads && userCanDownload,
        allow_file_downloads: globalSettings.allow_file_downloads,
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
 * Get or create 1-to-1 direct conversation between two users with scope & policy enforcement
 */
const getOrCreateDirectConversation = async (currentUserId, targetUserId, companyId = 1) => {
    if (currentUserId === targetUserId) {
        throw new Error("Cannot create a direct conversation with yourself");
    }

    const effectivePerms = await getMyUserChatPermissions(currentUserId, companyId);
    if (!effectivePerms.is_admin && !effectivePerms.can_direct_chat) {
        throw new Error("Direct 1-on-1 messaging is disabled by workspace policy or your account permissions.");
    }

    const [senderRows] = await db.execute("SELECT id, role, department_id FROM users WHERE id = ?", [currentUserId]);
    const sender = senderRows[0];

    if (!effectivePerms.is_admin) {
        const [permRows] = await db.execute(
            "SELECT chat_scope, allowed_department_ids FROM chat_user_department_permissions WHERE user_id = ? AND company_id = ?",
            [currentUserId, companyId]
        );
        const perm = permRows[0] || { chat_scope: "DEPARTMENT_ONLY", allowed_department_ids: null };

        const [targetRows] = await db.execute("SELECT id, department_id FROM users WHERE id = ?", [targetUserId]);
        const target = targetRows[0];
        if (!target) throw new Error("Target colleague not found");

        if (perm.chat_scope === "DEPARTMENT_ONLY") {
            const senderDept = sender?.department_id ?? null;
            const targetDept = target?.department_id ?? null;
            if (senderDept === null || targetDept === null || Number(senderDept) !== Number(targetDept)) {
                throw new Error("Department Policy: You can only chat with members in your own assigned department.");
            }
        } else if (perm.chat_scope === "MULTI_DEPARTMENT") {
            let allowed = [];
            if (perm.allowed_department_ids) {
                try {
                    allowed = typeof perm.allowed_department_ids === "string"
                        ? JSON.parse(perm.allowed_department_ids)
                        : perm.allowed_department_ids;
                } catch (_) { allowed = []; }
            }
            const senderDept = sender?.department_id ?? null;
            const targetDept = target?.department_id ?? null;
            const allowedIds = Array.isArray(allowed) ? allowed.map(Number) : [];
            const inOwnDept = senderDept !== null && targetDept !== null && Number(targetDept) === Number(senderDept);
            const inAllowedDept = targetDept !== null && allowedIds.includes(Number(targetDept));
            if (!inOwnDept && !inAllowedDept) {
                throw new Error("Department Policy: You are not authorized to message members outside your designated departments.");
            }
        }
    }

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
            "SELECT id, role FROM users WHERE (company_id = ? OR ? = 1) AND active = TRUE",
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
        userId, userId, userId, userId, userId, userId, userId, userId, userId
    ]);
    return rows.map(r => ({
        ...r,
        unread_count: Number(r.unread_count || 0),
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
        ORDER BY m.id ASC
        LIMIT ${safeLimit}
    `;

    const [rows] = await db.execute(query, params);
    return rows.map(r => ({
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
    const [senderUser] = await db.execute("SELECT role FROM users WHERE id = ?", [senderId]);
    const isGlobalAdmin = isUserGlobalAdminRole(senderUser[0]?.role);

    if (conv.is_admin_only && userPart.role !== 'ADMIN' && !isGlobalAdmin) {
        throw new Error("Only administrators can send messages in this channel.");
    }

    const effectivePerms = await getMyUserChatPermissions(senderId, conv.company_id || companyId);
    if (conv.type === 'DIRECT' && !isGlobalAdmin && !effectivePerms.is_admin) {
        if (!effectivePerms.can_direct_chat) {
            throw new Error("Direct 1-on-1 messaging is disabled by workspace policy or your account permissions.");
        }
        const [otherRows] = await db.execute(
            `SELECT u.department_id
             FROM chat_participants cp
             JOIN users u ON u.id = cp.user_id
             WHERE cp.conversation_id = ? AND cp.user_id != ?
             LIMIT 1`,
            [conversationId, senderId]
        );
        const targetDept = otherRows[0]?.department_id ?? null;
        const senderDept = effectivePerms.department_id ?? null;

        if (effectivePerms.chat_scope === 'DEPARTMENT_ONLY') {
            if (senderDept === null || targetDept === null || Number(senderDept) !== Number(targetDept)) {
                throw new Error("Department Policy: You can only chat with members in your own assigned department.");
            }
        } else if (effectivePerms.chat_scope === 'MULTI_DEPARTMENT') {
            const allowedIds = Array.isArray(effectivePerms.allowed_department_ids)
                ? effectivePerms.allowed_department_ids.map(Number)
                : [];
            const inOwnDept = senderDept !== null && targetDept !== null && Number(senderDept) === Number(targetDept);
            const inAllowedDept = targetDept !== null && allowedIds.includes(Number(targetDept));
            if (!inOwnDept && !inAllowedDept) {
                throw new Error("Department Policy: You are not authorized to message members outside your designated departments.");
            }
        }
    }
    if (fileUrl) {
        if (!effectivePerms.is_admin && !effectivePerms.can_send_files) {
            throw new Error("File attachments are disabled by workspace policy or your account permissions.");
        }
        if (fileSize && effectivePerms.max_file_size_mb) {
            const maxBytes = effectivePerms.max_file_size_mb * 1024 * 1024;
            if (Number(fileSize) > maxBytes) {
                throw new Error(`File exceeds maximum allowed attachment size of ${effectivePerms.max_file_size_mb} MB.`);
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
        "UPDATE chat_messages SET is_deleted = TRUE, deleted_at = NOW() WHERE id = ?",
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
 * Pin or Unpin a message
 */
const togglePinMessage = async (messageId) => {
    const [rows] = await db.execute("SELECT id, conversation_id, is_pinned FROM chat_messages WHERE id = ?", [messageId]);
    if (rows.length === 0) throw new Error("Message not found");
    const nextPinned = !rows[0].is_pinned;
    await db.execute("UPDATE chat_messages SET is_pinned = ? WHERE id = ?", [nextPinned ? 1 : 0, messageId]);
    return { messageId: Number(messageId), conversationId: rows[0].conversation_id, isPinned: nextPinned };
};

/**
 * Acknowledge an announcement
 */
const acknowledgeAnnouncement = async (messageId, userId) => {
    await db.execute(`
        INSERT IGNORE INTO chat_announcement_acknowledgements (message_id, user_id)
        VALUES (?, ?)
    `, [messageId, userId]);

    const [countRows] = await db.execute(
        "SELECT COUNT(*) AS total_acks FROM chat_announcement_acknowledgements WHERE message_id = ?",
        [messageId]
    );

    return { messageId: Number(messageId), userId, ackCount: Number(countRows[0].total_acks), acknowledgedByMe: true };
};

/**
 * Get announcement acknowledgers audit list
 */
const getAnnouncementAcks = async (messageId) => {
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
 * Report a message for moderation
 */
const reportChatMessage = async (messageId, reporterId, reason) => {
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
        WHERE (c.company_id = ? OR ? = 1)
    `;
    const params = [companyId, companyId];

    if (statusFilter && statusFilter !== 'ALL') {
        query += " AND r.status = ?";
        params.push(statusFilter);
    }

    query += " ORDER BY FIELD(r.status, 'PENDING', 'REVIEWED', 'DISMISSED', 'DELETED'), r.created_at DESC";
    const [rows] = await db.execute(query, params);
    return rows;
};

/**
 * Moderate a reported message (DISMISSED, REVIEWED, or DELETED)
 */
const moderateChatReport = async (reportId, moderatorId, action, resolutionNote = null) => {
    const allowedActions = ['DISMISSED', 'REVIEWED', 'DELETED'];
    const targetStatus = allowedActions.includes(action) ? action : 'REVIEWED';

    const [rows] = await db.execute(`
        SELECT r.id, r.message_id, m.conversation_id
        FROM chat_message_reports r
        JOIN chat_messages m ON m.id = r.message_id
        WHERE r.id = ?
    `, [reportId]);
    if (rows.length === 0) throw new Error("Report not found");

    const report = rows[0];

    if (targetStatus === 'DELETED') {
        await db.execute(
            "UPDATE chat_messages SET is_deleted = TRUE, deleted_at = NOW() WHERE id = ?",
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
 * Get channel active participants list
 */
const getChannelParticipants = async (conversationId) => {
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
 * Mark conversation read
 */
const markConversationRead = async (conversationId, userId, messageId = null) => {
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
 * Toggle message reaction emoji
 */
const toggleMessageReaction = async (messageId, userId, emoji) => {
    const [rows] = await db.execute("SELECT reactions FROM chat_messages WHERE id = ?", [messageId]);
    if (rows.length === 0) throw new Error("Message not found");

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

    return { messageId: Number(messageId), reactions };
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

    const perms = await getMyUserChatPermissions(userId, row.company_id || companyId);
    return {
        ...row,
        can_download_files: perms.can_download_files
    };
};

/**
 * Fetch permissions per user type
 */
const getChatUserTypePermissions = async (companyId = 1) => {
    const [rows] = await db.execute(`
        SELECT 
            ut.id AS user_type_id,
            ut.type_name,
            COALESCE(cutp.can_direct_chat, TRUE) AS can_direct_chat,
            COALESCE(cutp.can_create_group, TRUE) AS can_create_group,
            COALESCE(cutp.can_create_broadcast, FALSE) AS can_create_broadcast,
            COALESCE(cutp.can_send_files, TRUE) AS can_send_files,
            COALESCE(cutp.can_download_files, TRUE) AS can_download_files
        FROM user_types ut
        LEFT JOIN chat_user_type_permissions cutp ON cutp.user_type_id = ut.id AND cutp.company_id = ?
        ORDER BY ut.type_name ASC
    `, [companyId]);

    return rows.map(r => ({
        ...r,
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
    await db.execute(`
        INSERT INTO chat_user_type_permissions (company_id, user_type_id, can_direct_chat, can_create_group, can_create_broadcast, can_send_files, can_download_files)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
            can_direct_chat = VALUES(can_direct_chat),
            can_create_group = VALUES(can_create_group),
            can_create_broadcast = VALUES(can_create_broadcast),
            can_send_files = VALUES(can_send_files),
            can_download_files = VALUES(can_download_files)
    `, [
        companyId,
        userTypeId,
        perms.can_direct_chat ? 1 : 0,
        perms.can_create_group ? 1 : 0,
        perms.can_create_broadcast ? 1 : 0,
        perms.can_send_files ? 1 : 0,
        perms.can_download_files !== false ? 1 : 0
    ]);

    return { userTypeId, ...perms };
};

/**
 * Fetch all users with their Chat & Department Scope permissions
 */
const getAllUserChatPermissions = async (companyId = 1) => {
    const query = `
        SELECT 
            u.id AS user_id, 
            u.name, 
            u.username, 
            u.email, 
            u.role, 
            u.active,
            u.department_id, 
            dept.department_name, 
            ut.type_name,
            CASE
                WHEN LOWER(u.role) IN ('admin', 'super admin', 'super_admin', 'developer') THEN 'COMPANY_WIDE'
                ELSE COALESCE(cudp.chat_scope, 'DEPARTMENT_ONLY')
            END AS chat_scope,
            cudp.allowed_department_ids,
            CASE WHEN LOWER(u.role) IN ('admin', 'super admin', 'super_admin', 'developer') THEN TRUE ELSE COALESCE(cudp.can_direct_chat, TRUE) END AS can_direct_chat,
            CASE WHEN LOWER(u.role) IN ('admin', 'super admin', 'super_admin', 'developer') THEN TRUE ELSE COALESCE(cudp.can_create_group, TRUE) END AS can_create_group,
            CASE WHEN LOWER(u.role) IN ('admin', 'super admin', 'super_admin', 'developer') THEN TRUE ELSE COALESCE(cudp.can_create_broadcast, FALSE) END AS can_create_broadcast,
            CASE WHEN LOWER(u.role) IN ('admin', 'super admin', 'super_admin', 'developer') THEN TRUE ELSE COALESCE(cudp.can_send_files, TRUE) END AS can_send_files,
            CASE WHEN LOWER(u.role) IN ('admin', 'super admin', 'super_admin', 'developer') THEN TRUE ELSE COALESCE(cudp.can_download_files, TRUE) END AS can_download_files
        FROM users u
        LEFT JOIN departments dept ON dept.id = u.department_id
        LEFT JOIN user_types ut ON ut.id = u.user_type_id
        LEFT JOIN chat_user_department_permissions cudp ON cudp.user_id = u.id AND cudp.company_id = ?
        WHERE u.active = TRUE AND (u.company_id = ? OR ? = 1)
        ORDER BY u.name ASC
    `;
    const [rows] = await db.execute(query, [companyId, companyId, companyId]);
    return rows.map(r => ({
        ...r,
        allowed_department_ids: typeof r.allowed_department_ids === 'string'
            ? (() => { try { return JSON.parse(r.allowed_department_ids); } catch (_) { return []; } })()
            : (r.allowed_department_ids || []),
        can_direct_chat: Boolean(r.can_direct_chat),
        can_create_group: Boolean(r.can_create_group),
        can_create_broadcast: Boolean(r.can_create_broadcast),
        can_send_files: Boolean(r.can_send_files),
        can_download_files: Boolean(r.can_download_files)
    }));
};

/**
 * Save / Update User specific Chat & Department Scope permission
 */
const saveUserChatPermission = async (companyId = 1, userId, data) => {
    const {
        chat_scope = 'DEPARTMENT_ONLY',
        allowed_department_ids = [],
        can_direct_chat = true,
        can_create_group = true,
        can_create_broadcast = false,
        can_send_files = true,
        can_download_files = true
    } = data;

    const formattedAllowedDepts = Array.isArray(allowed_department_ids) && allowed_department_ids.length > 0
        ? JSON.stringify(allowed_department_ids)
        : null;

    await db.execute(`
        INSERT INTO chat_user_department_permissions 
        (company_id, user_id, chat_scope, allowed_department_ids, can_direct_chat, can_create_group, can_create_broadcast, can_send_files, can_download_files)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
            chat_scope = VALUES(chat_scope),
            allowed_department_ids = VALUES(allowed_department_ids),
            can_direct_chat = VALUES(can_direct_chat),
            can_create_group = VALUES(can_create_group),
            can_create_broadcast = VALUES(can_create_broadcast),
            can_send_files = VALUES(can_send_files),
            can_download_files = VALUES(can_download_files),
            updated_at = NOW()
    `, [
        companyId,
        userId,
        chat_scope,
        formattedAllowedDepts,
        can_direct_chat ? 1 : 0,
        can_create_group ? 1 : 0,
        can_create_broadcast ? 1 : 0,
        can_send_files ? 1 : 0,
        can_download_files ? 1 : 0
    ]);

    return { userId, ...data };
};

/**
 * Toggle personal bookmark for a message after verifying participant access
 */
const toggleBookmarkMessage = async (messageId, userId, companyId = 1) => {
    const [rows] = await db.execute(`
        SELECT m.id, m.conversation_id, m.created_at, p.status, p.removed_at
        FROM chat_messages m
        JOIN chat_conversations c ON c.id = m.conversation_id
        JOIN chat_participants p ON p.conversation_id = m.conversation_id AND p.user_id = ?
        WHERE m.id = ? AND c.company_id = ? AND m.is_deleted = FALSE
    `, [userId, messageId, companyId]);

    if (!rows.length) {
        const err = new Error("Message not found or access denied.");
        err.statusCode = 403;
        throw err;
    }

    const msg = rows[0];
    const settings = await getChatSettings(companyId);
    if (msg.status === 'REMOVED') {
        if (settings.historic_access_on_remove === 'HIDDEN') {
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
 * List personal bookmarked messages for a user across accessible conversations
 */
const getUserBookmarkedMessages = async (userId, companyId = 1, limit = 100) => {
    const settings = await getChatSettings(companyId);
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 200);
    const params = [userId, userId, userId, companyId];

    let accessClause = settings.historic_access_on_remove === 'HIDDEN'
        ? "AND p.status = 'ACTIVE'"
        : "AND (p.status = 'ACTIVE' OR (p.status = 'REMOVED' AND p.removed_at IS NOT NULL AND m.created_at <= p.removed_at))";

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
        FROM chat_message_bookmarks cmb
        JOIN chat_messages m ON m.id = cmb.message_id
        JOIN chat_conversations c ON c.id = m.conversation_id
        JOIN chat_participants p ON p.conversation_id = c.id AND p.user_id = ?
        JOIN users u ON u.id = m.sender_id
        WHERE cmb.user_id = ?
          AND c.company_id = ?
          AND m.is_deleted = FALSE
          ${accessClause}
          AND (m.publish_at IS NULL OR m.publish_at <= NOW() OR m.sender_id = ?)
        ORDER BY cmb.created_at DESC
        LIMIT ${safeLimit}
    `, params);

    return rows;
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

    const params = [userId, userId, companyId];
    let accessClause = settings.historic_access_on_remove === 'HIDDEN'
        ? "AND p.status = 'ACTIVE'"
        : "AND (p.status = 'ACTIVE' OR (p.status = 'REMOVED' AND p.removed_at IS NOT NULL AND m.created_at <= p.removed_at))";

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
        WHERE c.company_id = ?
          AND m.is_deleted = FALSE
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
        `SELECT id, type, title, created_at FROM chat_conversations WHERE id = ? AND company_id = ?`,
        [conversationId, companyId]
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
    searchChatMessages,
    exportConversationMessages
};
