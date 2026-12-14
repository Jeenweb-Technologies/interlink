const db = require("../config/db.js");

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
        }
    } catch (err) {
        if (!String(err.message || "").includes("Duplicate column name")) {
            console.warn(`Announcement ensureColumn ${tableName}.${columnName} warning:`, err.message);
        }
    }
};

const mapChatPriorityToAnnouncement = (chatPriority) => {
    switch (String(chatPriority || "").toUpperCase()) {
        case "URGENT":
            return { priority: "urgent", category: "emergency" };
        case "POLICY_CHANGE":
            return { priority: "high", category: "policy" };
        case "COMPANY_UPDATE":
            return { priority: "normal", category: "news" };
        default:
            return { priority: "normal", category: "general" };
    }
};

const mapAnnouncementPriorityToChat = (annPriority, annCategory) => {
    if (String(annPriority || "").toLowerCase() === "urgent") return "URGENT";
    if (String(annCategory || "").toLowerCase() === "policy") return "POLICY_CHANGE";
    if (String(annCategory || "").toLowerCase() === "news") return "COMPANY_UPDATE";
    return "NORMAL";
};

const deriveChatAnnouncementTitle = (msg, convTitle) => {
    if (msg.announcement_title && String(msg.announcement_title).trim()) {
        return String(msg.announcement_title).trim().slice(0, 250);
    }
    const text = String(msg.message_text || "").trim();
    if (text) {
        const firstLine = text.split(/\r?\n/).find((l) => l.trim()) || text;
        const clean = firstLine.replace(/^[#>*\-\s]+/, "").replace(/\*\*/g, "").trim();
        if (clean) {
            return clean.length > 110 ? `${clean.slice(0, 107)}...` : clean;
        }
    }
    if (msg.file_name) {
        return `Attachment: ${msg.file_name}`.slice(0, 250);
    }
    return (convTitle || "Company Announcement").slice(0, 250);
};

/**
 * Sync unsynced Chat broadcast / official announcement messages into the Announcements module
 * so Chat's 'Company Announcements' channel and the /announcements & Home feeds always stay unified.
 */
const syncChatAnnouncementsToModule = async (companyId = null, messageId = null) => {
    const createdAnnouncements = [];
    try {
        let query = `
            SELECT m.id, m.conversation_id, m.sender_id, m.message_text, m.message_type,
                   m.file_url, m.file_name, m.file_size, m.file_mime,
                   m.is_pinned, m.is_announcement, m.announcement_title, m.announcement_priority,
                   m.publish_at, m.announcement_expiry, m.created_at,
                   c.company_id, c.type AS conv_type, c.title AS conv_title,
                   c.broadcast_priority, c.target_department_id,
                   u.organization_id
            FROM chat_messages m
            JOIN chat_conversations c ON c.id = m.conversation_id
            JOIN users u ON u.id = m.sender_id
            WHERE m.is_deleted = FALSE
              AND m.synced_announcement_id IS NULL
              AND (c.type = 'BROADCAST' OR m.is_announcement = 1)
              AND (
                  COALESCE(TRIM(m.message_text), '') <> ''
                  OR m.file_url IS NOT NULL
                  OR COALESCE(TRIM(m.announcement_title), '') <> ''
              )
        `;
        const params = [];
        if (companyId) {
            query += " AND c.company_id = ?";
            params.push(Number(companyId));
        }
        if (messageId) {
            query += " AND m.id = ?";
            params.push(Number(messageId));
        }
        query += " ORDER BY m.id ASC";

        const [rows] = await db.execute(query, params);
        if (rows.length === 0) return createdAnnouncements;

        for (const m of rows) {
            const [existing] = await db.execute(
                "SELECT id FROM announcements WHERE chat_message_id = ? LIMIT 1",
                [m.id]
            );
            if (existing.length > 0) {
                await db.execute(
                    "UPDATE chat_messages SET synced_announcement_id = ? WHERE id = ?",
                    [existing[0].id, m.id]
                );
                continue;
            }

            let targetType = "company";
            let targetIds = [];
            if (m.conv_type === "BROADCAST") {
                if (m.target_department_id) {
                    targetType = "department";
                    targetIds = [Number(m.target_department_id)];
                }
            } else {
                const [participants] = await db.execute(
                    "SELECT user_id FROM chat_participants WHERE conversation_id = ? AND status = 'ACTIVE'",
                    [m.conversation_id]
                );
                targetType = "users";
                targetIds = participants.map((p) => Number(p.user_id)).filter(Boolean);
            }

            const { priority, category } = mapChatPriorityToAnnouncement(
                m.announcement_priority || m.broadcast_priority
            );
            const title = deriveChatAnnouncementTitle(m, m.conv_title);
            const content =
                String(m.message_text || "").trim() ||
                (m.file_name ? `Shared attachment: ${m.file_name}` : title);

            let attachments = [];
            if (m.file_url) {
                const resolvedUrl = String(m.file_url).startsWith("private://chat/")
                    ? `/api/chat/attachments/${m.id}`
                    : m.file_url;
                attachments = [
                    {
                        name: m.file_name || "Attachment",
                        url: resolvedUrl,
                        size: m.file_size || 0,
                        type: m.file_mime || "application/octet-stream"
                    }
                ];
            }

            const publishAt = formatToMySQLDateTime(m.publish_at || m.created_at) || formatToMySQLDateTime(new Date());
            const expiresAt = formatToMySQLDateTime(m.announcement_expiry);

            const [ins] = await db.execute(
                `INSERT INTO announcements (
                    organization_id, company_id, created_by, title, content, summary,
                    category, priority, status, target_type, target_ids,
                    is_pinned, pinned_at, requires_acknowledgement, allow_comments,
                    publish_at, expires_at, attachments, chat_message_id, source
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?, ?, ?, 0, 1, ?, ?, ?, ?, 'chat')`,
                [
                    m.organization_id || 1,
                    m.company_id || 1,
                    m.sender_id,
                    title,
                    content,
                    m.conv_title ? `From ${m.conv_title}` : null,
                    category,
                    priority,
                    targetType,
                    JSON.stringify(targetIds),
                    m.is_pinned ? 1 : 0,
                    m.is_pinned ? publishAt : null,
                    publishAt,
                    expiresAt,
                    JSON.stringify(attachments),
                    m.id
                ]
            );

            await db.execute(
                "UPDATE chat_messages SET synced_announcement_id = ? WHERE id = ?",
                [ins.insertId, m.id]
            );

            const created = await getAnnouncementById(ins.insertId, m.sender_id);
            if (created) createdAnnouncements.push(created);
        }
    } catch (err) {
        if (!String(err.message || "").includes("doesn't exist") && !String(err.message || "").includes("Unknown column")) {
            console.warn("[Announcements] syncChatAnnouncementsToModule warning:", err.message);
        }
    }
    return createdAnnouncements;
};

/**
 * Mirror a published company/department announcement created in /announcements into Chat's Broadcast channel
 */
const mirrorAnnouncementToChat = async (announcement) => {
    try {
        if (!announcement || announcement.status !== "published" || announcement.chat_message_id) {
            return null;
        }
        if (announcement.target_type !== "company" && announcement.target_type !== "department") {
            return null;
        }

        const companyId = announcement.company_id || 1;
        let targetDeptId = null;
        if (announcement.target_type === "department") {
            const ids = Array.isArray(announcement.target_ids) ? announcement.target_ids : [];
            if (ids.length !== 1) return null;
            targetDeptId = Number(ids[0]) || null;
        }

        let convId = null;
        if (targetDeptId) {
            const [deptChans] = await db.execute(
                "SELECT id FROM chat_conversations WHERE company_id = ? AND type = 'BROADCAST' AND target_department_id = ? LIMIT 1",
                [companyId, targetDeptId]
            );
            convId = deptChans[0]?.id || null;
        }

        if (!convId) {
            const [compChans] = await db.execute(
                "SELECT id FROM chat_conversations WHERE company_id = ? AND type = 'BROADCAST' AND target_department_id IS NULL ORDER BY id ASC LIMIT 1",
                [companyId]
            );
            convId = compChans[0]?.id || null;
        }

        if (!convId && !targetDeptId) {
            const [insConv] = await db.execute(
                `INSERT INTO chat_conversations (company_id, type, title, description, is_admin_only, broadcast_priority, created_by)
                 VALUES (?, 'BROADCAST', 'Company Announcements', 'Official corporate updates, executive notices, and bulletins', TRUE, 'COMPANY_UPDATE', ?)`,
                [companyId, announcement.created_by || null]
            );
            convId = insConv.insertId;
            await db.execute(
                `INSERT IGNORE INTO chat_participants (conversation_id, user_id, role, status)
                 SELECT ?, id, IF(LOWER(role) IN ('admin', 'super admin', 'super_admin', 'developer'), 'ADMIN', 'MEMBER'), 'ACTIVE'
                 FROM users WHERE company_id = ? AND active = TRUE`,
                [convId, companyId]
            );
        }

        if (!convId) return null;

        const chatPriority = mapAnnouncementPriorityToChat(announcement.priority, announcement.category);
        const publishAt = formatToMySQLDateTime(announcement.publish_at);
        const expiresAt = formatToMySQLDateTime(announcement.expires_at);

        const [insMsg] = await db.execute(
            `INSERT INTO chat_messages (
                conversation_id, sender_id, message_text, message_type,
                is_pinned, is_announcement, announcement_title, announcement_priority,
                publish_at, announcement_expiry, synced_announcement_id
            ) VALUES (?, ?, ?, 'TEXT', ?, TRUE, ?, ?, ?, ?, ?)`,
            [
                convId,
                announcement.created_by,
                announcement.content || announcement.title,
                announcement.is_pinned ? 1 : 0,
                String(announcement.title || "").slice(0, 200),
                chatPriority,
                publishAt,
                expiresAt,
                announcement.id
            ]
        );

        await db.execute("UPDATE announcements SET chat_message_id = ?, source = COALESCE(source, 'announcements') WHERE id = ?", [
            insMsg.insertId,
            announcement.id
        ]);
        await db.execute("UPDATE chat_conversations SET last_message_at = NOW(), updated_at = NOW() WHERE id = ?", [convId]);

        return { conversationId: convId, messageId: insMsg.insertId };
    } catch (err) {
        if (!String(err.message || "").includes("doesn't exist")) {
            console.warn("[Announcements] mirrorAnnouncementToChat warning:", err.message);
        }
        return null;
    }
};

const initAnnouncementTables = async () => {
    // 1. Announcements Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS announcements (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            created_by INT NOT NULL,
            title VARCHAR(255) NOT NULL,
            content LONGTEXT NOT NULL,
            summary TEXT NULL,
            category VARCHAR(50) DEFAULT 'general',
            priority ENUM('low', 'normal', 'high', 'urgent') DEFAULT 'normal',
            status ENUM('draft', 'published', 'scheduled', 'archived') DEFAULT 'published',
            target_type ENUM('company', 'department', 'team', 'users') DEFAULT 'company',
            target_ids JSON NULL,
            is_pinned BOOLEAN DEFAULT FALSE,
            pinned_at DATETIME NULL,
            requires_acknowledgement BOOLEAN DEFAULT FALSE,
            acknowledgement_prompt VARCHAR(255) DEFAULT 'I acknowledge that I have read and understood this announcement',
            allow_comments BOOLEAN DEFAULT TRUE,
            publish_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            expires_at DATETIME NULL,
            attachments JSON NULL,
            is_archived BOOLEAN DEFAULT FALSE,
            archived_at DATETIME NULL,
            archived_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (archived_by) REFERENCES users(id) ON DELETE SET NULL,
            INDEX idx_ann_company_status (company_id, status, is_archived),
            INDEX idx_ann_pinned (is_pinned, pinned_at),
            INDEX idx_ann_publish (publish_at, expires_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Announcement Views Table (Tracks delivery and reads subject to privacy policy)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS announcement_views (
            id INT AUTO_INCREMENT PRIMARY KEY,
            announcement_id INT NOT NULL,
            user_id INT NOT NULL,
            first_viewed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            last_viewed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            view_count INT DEFAULT 1,
            device_info VARCHAR(255) NULL,
            UNIQUE KEY uq_ann_user_view (announcement_id, user_id),
            FOREIGN KEY (announcement_id) REFERENCES announcements(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            INDEX idx_view_ann (announcement_id),
            INDEX idx_view_user (user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Announcement Acknowledgements Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS announcement_acknowledgements (
            id INT AUTO_INCREMENT PRIMARY KEY,
            announcement_id INT NOT NULL,
            user_id INT NOT NULL,
            acknowledged_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            note VARCHAR(255) NULL,
            UNIQUE KEY uq_ann_user_ack (announcement_id, user_id),
            FOREIGN KEY (announcement_id) REFERENCES announcements(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            INDEX idx_ack_ann (announcement_id),
            INDEX idx_ack_user (user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Announcement Comments & Q&A Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS announcement_comments (
            id INT AUTO_INCREMENT PRIMARY KEY,
            announcement_id INT NOT NULL,
            user_id INT NOT NULL,
            parent_comment_id INT NULL,
            comment_text TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            FOREIGN KEY (announcement_id) REFERENCES announcements(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (parent_comment_id) REFERENCES announcement_comments(id) ON DELETE CASCADE,
            INDEX idx_comm_ann (announcement_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await ensureColumn("announcements", "chat_message_id", "INT NULL");
    await ensureColumn("announcements", "source", "VARCHAR(30) DEFAULT 'announcements'");
    await ensureColumn("chat_messages", "synced_announcement_id", "INT NULL");

    // Seed default permission for announcements module across user types
    try {
        const [userTypes] = await db.execute("SELECT id FROM user_types");
        for (const ut of userTypes) {
            await db.execute(
                `INSERT IGNORE INTO user_type_permissions 
                 (user_type_id, master_name, can_read, can_write, can_update, can_delete) 
                 VALUES (?, 'announcements', 1, 0, 0, 0)`,
                [ut.id]
            );
        }
    } catch (_) {}

    await syncChatAnnouncementsToModule();

    console.log("Announcement tables ready");
};

// ─── AUDIENCE RESOLUTION HELPER ──────────────────────────────────────────────
/**
 * Resolves targeted user records for an announcement based on company_id, target_type, and target_ids.
 */
const resolveTargetUsers = async (companyId, targetType, targetIds = []) => {
    let rawIds = [];
    if (typeof targetIds === "string") {
        try {
            rawIds = JSON.parse(targetIds);
        } catch (_) {
            rawIds = [];
        }
    } else if (Array.isArray(targetIds)) {
        rawIds = targetIds;
    }

    const cleanIds = rawIds.map(Number).filter(n => !isNaN(n) && n > 0);

    if (targetType === "company" || cleanIds.length === 0 && targetType !== "users") {
        // Targets all active users of this company
        const [rows] = await db.execute(
            `SELECT u.id, u.name, u.email, u.mob_no, u.role, u.designation, u.department_id, dept.department_name, ut.type_name
             FROM users u
             LEFT JOIN departments dept ON u.department_id = dept.id
             LEFT JOIN user_types ut ON u.user_type_id = ut.id
             WHERE u.company_id = ? AND u.active = 1
             ORDER BY u.name ASC`,
            [companyId]
        );
        return rows;
    }

    if (targetType === "department") {
        // Targets users in specific departments (both primary dept and junction table)
        const placeholders = cleanIds.map(() => "?").join(",");
        const [rows] = await db.execute(
            `SELECT DISTINCT u.id, u.name, u.email, u.mob_no, u.role, u.designation, u.department_id, dept.department_name, ut.type_name
             FROM users u
             LEFT JOIN departments dept ON u.department_id = dept.id
             LEFT JOIN user_types ut ON u.user_type_id = ut.id
             LEFT JOIN user_departments ud ON ud.user_id = u.id
             WHERE u.company_id = ? AND u.active = 1 
               AND (u.department_id IN (${placeholders}) OR ud.department_id IN (${placeholders}))
             ORDER BY u.name ASC`,
            [companyId, ...cleanIds, ...cleanIds]
        );
        return rows;
    }

    if (targetType === "team") {
        // Targets users with specific user_type_ids (teams / roles)
        const placeholders = cleanIds.map(() => "?").join(",");
        const [rows] = await db.execute(
            `SELECT u.id, u.name, u.email, u.mob_no, u.role, u.designation, u.department_id, dept.department_name, ut.type_name
             FROM users u
             LEFT JOIN departments dept ON u.department_id = dept.id
             LEFT JOIN user_types ut ON u.user_type_id = ut.id
             WHERE u.company_id = ? AND u.active = 1 AND u.user_type_id IN (${placeholders})
             ORDER BY u.name ASC`,
            [companyId, ...cleanIds]
        );
        return rows;
    }

    if (targetType === "users") {
        // Targets explicitly selected users
        if (cleanIds.length === 0) return [];
        const placeholders = cleanIds.map(() => "?").join(",");
        const [rows] = await db.execute(
            `SELECT u.id, u.name, u.email, u.mob_no, u.role, u.designation, u.department_id, dept.department_name, ut.type_name
             FROM users u
             LEFT JOIN departments dept ON u.department_id = dept.id
             LEFT JOIN user_types ut ON u.user_type_id = ut.id
             WHERE u.company_id = ? AND u.id IN (${placeholders}) AND u.active = 1
             ORDER BY u.name ASC`,
            [companyId, ...cleanIds]
        );
        return rows;
    }

    return [];
};

// ─── ANNOUNCEMENT FEED QUERY ──────────────────────────────────────────────────
/**
 * Retrieves the announcement feed tailored for the calling user, with view & acknowledgement stats.
 */
const getAnnouncementsFeed = async (userId, companyId, isSuperOrAdmin = false, filters = {}) => {
    await syncChatAnnouncementsToModule();
    const {
        is_archived = false,
        category,
        priority,
        search,
        only_unacknowledged = false,
        only_pinned = false,
        status
    } = filters;

    // Fetch user context for targeting matching
    const [userRows] = await db.execute(
        `SELECT u.id, u.department_id, u.user_type_id 
         FROM users u 
         WHERE u.id = ?`,
        [userId]
    );
    const currentUser = userRows[0] || {};
    const userDeptId = currentUser.department_id || 0;
    const userTypeId = currentUser.user_type_id || 0;

    // User extra assigned departments
    const [extraDepts] = await db.execute(
        `SELECT department_id FROM user_departments WHERE user_id = ?`,
        [userId]
    );
    const userDeptIds = [userDeptId, ...extraDepts.map(r => r.department_id)].filter(Boolean);

    let whereConditions = ["a.company_id = ?"];
    let params = [companyId];

    // Archive filter
    if (String(is_archived) === "true" || is_archived === true || is_archived === 1) {
        whereConditions.push("a.is_archived = 1");
    } else {
        whereConditions.push("a.is_archived = 0");
    }

    // Status filter
    if (status) {
        whereConditions.push("a.status = ?");
        params.push(status);
    } else if (!isSuperOrAdmin) {
        // Non-admins only see published, active announcements whose publish_at has passed
        whereConditions.push("a.status = 'published'");
        whereConditions.push("a.publish_at <= NOW()");
        whereConditions.push("(a.expires_at IS NULL OR a.expires_at > NOW())");
    }

    // Category filter
    if (category && category !== "all") {
        whereConditions.push("a.category = ?");
        params.push(category);
    }

    // Priority filter
    if (priority && priority !== "all") {
        whereConditions.push("a.priority = ?");
        params.push(priority);
    }

    // Pinned filter
    if (String(only_pinned) === "true" || only_pinned === true) {
        whereConditions.push("a.is_pinned = 1");
    }

    // Search query
    if (search && search.trim()) {
        whereConditions.push("(a.title LIKE ? OR a.content LIKE ? OR a.summary LIKE ?)");
        const term = `%${search.trim()}%`;
        params.push(term, term, term);
    }

    // Audience targeting check for regular users:
    // They can see announcements if:
    // 1. They are the author (created_by)
    // 2. target_type = 'company'
    // 3. target_type = 'department' AND their dept is in target_ids
    // 4. target_type = 'team' AND their user_type_id is in target_ids
    // 5. target_type = 'users' AND their user_id is in target_ids
    if (!isSuperOrAdmin) {
        const deptJsonChecks = userDeptIds.length > 0
            ? userDeptIds.map(() => `JSON_CONTAINS(a.target_ids, CAST(? AS JSON))`).join(" OR ")
            : "1=0";

        whereConditions.push(`(
            a.created_by = ?
            OR a.target_type = 'company'
            OR (a.target_type = 'department' AND (${deptJsonChecks}))
            OR (a.target_type = 'team' AND JSON_CONTAINS(a.target_ids, CAST(? AS JSON)))
            OR (a.target_type = 'users' AND JSON_CONTAINS(a.target_ids, CAST(? AS JSON)))
        )`);

        params.push(userId);
        if (userDeptIds.length > 0) {
            userDeptIds.forEach(id => params.push(JSON.stringify(Number(id))));
        }
        params.push(JSON.stringify(Number(userTypeId)));
        params.push(JSON.stringify(Number(userId)));
    }

    // Unacknowledged filter (excludes creator since author does not need to acknowledge their own notice)
    if (String(only_unacknowledged) === "true" || only_unacknowledged === true) {
        whereConditions.push("a.requires_acknowledgement = 1");
        whereConditions.push("ack.id IS NULL");
        whereConditions.push("a.created_by != ?");
        params.push(userId);
    }

    const whereSQL = whereConditions.join(" AND ");

    const query = `
        SELECT 
            a.*,
            u.name AS creator_name,
            u.email AS creator_email,
            u.role AS creator_role,
            arch.name AS archiver_name,
            
            -- User personal view state
            IF(v.id IS NOT NULL, 1, 0) AS viewed_by_me,
            v.first_viewed_at AS my_first_viewed_at,
            v.view_count AS my_view_count,

            -- User personal acknowledgement state
            IF(ack.id IS NOT NULL, 1, 0) AS acknowledged_by_me,
            ack.acknowledged_at AS my_acknowledged_at,

            -- Aggregated counts
            (SELECT COUNT(*) FROM announcement_views WHERE announcement_id = a.id) AS views_count,
            (SELECT COUNT(*) FROM announcement_acknowledgements WHERE announcement_id = a.id) AS acknowledgements_count,
            (SELECT COUNT(*) FROM announcement_comments WHERE announcement_id = a.id) AS comments_count

        FROM announcements a
        JOIN users u ON a.created_by = u.id
        LEFT JOIN users arch ON a.archived_by = arch.id
        LEFT JOIN announcement_views v ON v.announcement_id = a.id AND v.user_id = ?
        LEFT JOIN announcement_acknowledgements ack ON ack.announcement_id = a.id AND ack.user_id = ?
        WHERE ${whereSQL}
        ORDER BY 
            a.is_pinned DESC,
            a.pinned_at DESC,
            a.publish_at DESC,
            a.id DESC
    `;

    const [rows] = await db.execute(query, [userId, userId, ...params]);

    // Parse JSON fields safely and mark author as naturally viewed/exempt
    return rows.map(row => {
        const isAuthor = Number(row.created_by) === Number(userId);
        return {
            ...row,
            target_ids: typeof row.target_ids === "string" ? JSON.parse(row.target_ids || "[]") : (row.target_ids || []),
            attachments: typeof row.attachments === "string" ? JSON.parse(row.attachments || "[]") : (row.attachments || []),
            is_pinned: Boolean(row.is_pinned),
            requires_acknowledgement: Boolean(row.requires_acknowledgement),
            allow_comments: Boolean(row.allow_comments),
            is_archived: Boolean(row.is_archived),
            viewed_by_me: isAuthor ? true : Boolean(row.viewed_by_me),
            acknowledged_by_me: isAuthor ? true : Boolean(row.acknowledged_by_me),
            is_author: isAuthor
        };
    });
};

// ─── SINGLE ANNOUNCEMENT DETAILS ─────────────────────────────────────────────
const getAnnouncementById = async (id, userId = null) => {
    const query = `
        SELECT 
            a.*,
            u.name AS creator_name,
            u.email AS creator_email,
            u.role AS creator_role,
            arch.name AS archiver_name,
            ${userId ? `IF(v.id IS NOT NULL, 1, 0) AS viewed_by_me,` : `0 AS viewed_by_me,`}
            ${userId ? `v.first_viewed_at AS my_first_viewed_at,` : `NULL AS my_first_viewed_at,`}
            ${userId ? `IF(ack.id IS NOT NULL, 1, 0) AS acknowledged_by_me,` : `0 AS acknowledged_by_me,`}
            ${userId ? `ack.acknowledged_at AS my_acknowledged_at,` : `NULL AS my_acknowledged_at,`}
            (SELECT COUNT(*) FROM announcement_views WHERE announcement_id = a.id) AS views_count,
            (SELECT COUNT(*) FROM announcement_acknowledgements WHERE announcement_id = a.id) AS acknowledgements_count,
            (SELECT COUNT(*) FROM announcement_comments WHERE announcement_id = a.id) AS comments_count
        FROM announcements a
        JOIN users u ON a.created_by = u.id
        LEFT JOIN users arch ON a.archived_by = arch.id
        ${userId ? `LEFT JOIN announcement_views v ON v.announcement_id = a.id AND v.user_id = ${Number(userId)}` : ``}
        ${userId ? `LEFT JOIN announcement_acknowledgements ack ON ack.announcement_id = a.id AND ack.user_id = ${Number(userId)}` : ``}
        WHERE a.id = ?
    `;

    const [rows] = await db.execute(query, [id]);
    if (rows.length === 0) return null;

    const row = rows[0];
    const isAuthor = userId && Number(row.created_by) === Number(userId);
    return {
        ...row,
        target_ids: typeof row.target_ids === "string" ? JSON.parse(row.target_ids || "[]") : (row.target_ids || []),
        attachments: typeof row.attachments === "string" ? JSON.parse(row.attachments || "[]") : (row.attachments || []),
        is_pinned: Boolean(row.is_pinned),
        requires_acknowledgement: Boolean(row.requires_acknowledgement),
        allow_comments: Boolean(row.allow_comments),
        is_archived: Boolean(row.is_archived),
        viewed_by_me: isAuthor ? true : Boolean(row.viewed_by_me),
        acknowledged_by_me: isAuthor ? true : Boolean(row.acknowledged_by_me),
        is_author: Boolean(isAuthor)
    };
};

// Helper to format any date/datetime/string into valid MySQL DATETIME format (YYYY-MM-DD HH:MM:SS) or null
const formatToMySQLDateTime = (val) => {
    if (!val || val === "null" || val === "undefined" || val === "") return null;
    if (typeof val === "string") {
        const trimmed = val.trim();
        if (!trimmed || trimmed === "null" || trimmed === "undefined" || trimmed === "") return null;
        if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) return trimmed;
        const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2})?)/);
        if (match) {
            const timePart = match[2].length === 5 ? `${match[2]}:00` : match[2];
            return `${match[1]} ${timePart}`;
        }
    }
    const d = val instanceof Date ? val : new Date(val);
    if (isNaN(d.getTime())) return null;
    return d.toISOString().slice(0, 19).replace("T", " ");
};

// ─── CREATE ANNOUNCEMENT ─────────────────────────────────────────────────────
const createAnnouncement = async (data) => {
    const {
        organization_id = 1,
        company_id = 1,
        created_by,
        title,
        content,
        summary = null,
        category = "general",
        priority = "normal",
        status = "published",
        target_type = "company",
        target_ids = [],
        is_pinned = false,
        requires_acknowledgement = false,
        acknowledgement_prompt = "I acknowledge that I have read and understood this announcement",
        allow_comments = true,
        publish_at = new Date(),
        expires_at = null,
        attachments = []
    } = data;

    const pinnedAt = is_pinned ? formatToMySQLDateTime(new Date()) : null;
    const formattedPublishAt = formatToMySQLDateTime(publish_at) || formatToMySQLDateTime(new Date());
    const formattedExpiresAt = formatToMySQLDateTime(expires_at);
    const targetJson = JSON.stringify(Array.isArray(target_ids) ? target_ids : []);
    const attachJson = JSON.stringify(Array.isArray(attachments) ? attachments : []);

    const query = `
        INSERT INTO announcements (
            organization_id, company_id, created_by, title, content, summary,
            category, priority, status, target_type, target_ids,
            is_pinned, pinned_at, requires_acknowledgement, acknowledgement_prompt,
            allow_comments, publish_at, expires_at, attachments
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const [result] = await db.execute(query, [
        organization_id,
        company_id,
        created_by,
        title,
        content,
        summary,
        category,
        priority,
        status,
        target_type,
        targetJson,
        is_pinned ? 1 : 0,
        pinnedAt,
        requires_acknowledgement ? 1 : 0,
        acknowledgement_prompt,
        allow_comments ? 1 : 0,
        formattedPublishAt,
        formattedExpiresAt,
        attachJson
    ]);

    // Automatically record creator's view upon creation
    try {
        await recordAnnouncementView(result.insertId, created_by, "Author / Web");
    } catch (_) {}

    return getAnnouncementById(result.insertId, created_by);
};

// ─── UPDATE ANNOUNCEMENT ─────────────────────────────────────────────────────
const updateAnnouncement = async (id, data) => {
    const updates = [];
    const params = [];

    const allowedFields = [
        "title", "content", "summary", "category", "priority",
        "status", "target_type", "requires_acknowledgement",
        "acknowledgement_prompt", "allow_comments", "publish_at", "expires_at"
    ];

    allowedFields.forEach(field => {
        if (data[field] !== undefined) {
            updates.push(`${field} = ?`);
            let val = data[field];
            if (typeof val === "boolean") val = val ? 1 : 0;
            if (field === "publish_at" || field === "expires_at") {
                val = formatToMySQLDateTime(val);
            }
            params.push(val);
        }
    });

    if (data.target_ids !== undefined) {
        updates.push("target_ids = ?");
        params.push(JSON.stringify(Array.isArray(data.target_ids) ? data.target_ids : []));
    }

    if (data.attachments !== undefined) {
        updates.push("attachments = ?");
        params.push(JSON.stringify(Array.isArray(data.attachments) ? data.attachments : []));
    }

    if (data.is_pinned !== undefined) {
        updates.push("is_pinned = ?");
        const isPinned = Boolean(data.is_pinned);
        params.push(isPinned ? 1 : 0);
        updates.push("pinned_at = ?");
        params.push(isPinned ? formatToMySQLDateTime(new Date()) : null);
    }

    if (updates.length === 0) return getAnnouncementById(id);

    params.push(id);
    const query = `UPDATE announcements SET ${updates.join(", ")} WHERE id = ?`;
    await db.execute(query, params);

    return getAnnouncementById(id);
};

// ─── DELETE ANNOUNCEMENT ─────────────────────────────────────────────────────
const deleteAnnouncement = async (id) => {
    const [result] = await db.execute("DELETE FROM announcements WHERE id = ?", [id]);
    return result.affectedRows > 0;
};

// ─── TOGGLE PIN ──────────────────────────────────────────────────────────────
const togglePinAnnouncement = async (id, isPinned) => {
    const pinned = Boolean(isPinned);
    const query = `
        UPDATE announcements 
        SET is_pinned = ?, pinned_at = ?
        WHERE id = ?
    `;
    await db.execute(query, [pinned ? 1 : 0, pinned ? formatToMySQLDateTime(new Date()) : null, id]);
    return getAnnouncementById(id);
};

// ─── TOGGLE ARCHIVE ──────────────────────────────────────────────────────────
const toggleArchiveAnnouncement = async (id, isArchived, archivedBy = null) => {
    const archived = Boolean(isArchived);
    const query = `
        UPDATE announcements 
        SET is_archived = ?, archived_at = ?, archived_by = ?
        WHERE id = ?
    `;
    await db.execute(query, [
        archived ? 1 : 0,
        archived ? formatToMySQLDateTime(new Date()) : null,
        archived ? archivedBy : null,
        id
    ]);
    return getAnnouncementById(id);
};

// ─── RECORD VIEW (DELIVERY & READ TRACKING) ──────────────────────────────────
const recordAnnouncementView = async (announcementId, userId, deviceInfo = null) => {
    const query = `
        INSERT INTO announcement_views (announcement_id, user_id, first_viewed_at, last_viewed_at, view_count, device_info)
        VALUES (?, ?, NOW(), NOW(), 1, ?)
        ON DUPLICATE KEY UPDATE 
            last_viewed_at = NOW(),
            view_count = view_count + 1,
            device_info = COALESCE(?, device_info)
    `;
    await db.execute(query, [announcementId, userId, deviceInfo, deviceInfo]);

    const [countRows] = await db.execute(
        "SELECT COUNT(*) AS views_count FROM announcement_views WHERE announcement_id = ?",
        [announcementId]
    );
    return {
        success: true,
        views_count: countRows[0]?.views_count || 1
    };
};

// ─── RECORD BATCH VIEWS (DELIVERY TO FEED) ───────────────────────────────────
const recordBatchAnnouncementViews = async (announcementIds = [], userId, deviceInfo = null) => {
    if (!Array.isArray(announcementIds) || announcementIds.length === 0 || !userId) {
        return { success: true, count: 0 };
    }

    const cleanIds = announcementIds.map(Number).filter(n => !isNaN(n) && n > 0);
    if (cleanIds.length === 0) return { success: true, count: 0 };

    for (const annId of cleanIds) {
        try {
            await recordAnnouncementView(annId, userId, deviceInfo);
        } catch (_) {}
    }

    return { success: true, count: cleanIds.length };
};

// ─── RECORD ACKNOWLEDGEMENT ──────────────────────────────────────────────────
const recordAnnouncementAcknowledgement = async (announcementId, userId, note = null) => {
    const query = `
        INSERT INTO announcement_acknowledgements (announcement_id, user_id, acknowledged_at, note)
        VALUES (?, ?, NOW(), ?)
        ON DUPLICATE KEY UPDATE 
            acknowledged_at = NOW(),
            note = COALESCE(?, note)
    `;
    await db.execute(query, [announcementId, userId, note, note]);
    return true;
};

// ─── ACKNOWLEDGEMENT REPORT ──────────────────────────────────────────────────
/**
 * Detailed report of targeted users with delivery/view and acknowledgement statuses.
 */
const getAnnouncementAcknowledgementReport = async (announcementId) => {
    const announcement = await getAnnouncementById(announcementId);
    if (!announcement) return null;

    // 1. Resolve targeted audience (author excluded since no acknowledgement needed for creator)
    const rawTargetUsers = await resolveTargetUsers(
        announcement.company_id,
        announcement.target_type,
        announcement.target_ids
    );
    const targetUsers = rawTargetUsers.filter(u => Number(u.id) !== Number(announcement.created_by));

    // 2. Fetch existing views for this announcement
    const [viewRows] = await db.execute(
        `SELECT user_id, first_viewed_at, last_viewed_at, view_count, device_info 
         FROM announcement_views 
         WHERE announcement_id = ?`,
        [announcementId]
    );
    const viewsMap = new Map();
    viewRows.forEach(r => viewsMap.set(r.user_id, r));

    // 3. Fetch existing acknowledgements for this announcement
    const [ackRows] = await db.execute(
        `SELECT user_id, acknowledged_at, note 
         FROM announcement_acknowledgements 
         WHERE announcement_id = ?`,
        [announcementId]
    );
    const acksMap = new Map();
    ackRows.forEach(r => acksMap.set(r.user_id, r));

    // 4. Combine each target user with view and acknowledgement state
    let totalViewed = 0;
    let totalAcknowledged = 0;

    const audienceList = targetUsers.map(user => {
        const view = viewsMap.get(user.id);
        const ack = acksMap.get(user.id);

        const hasViewed = Boolean(view);
        const hasAcknowledged = Boolean(ack);

        if (hasViewed) totalViewed++;
        if (hasAcknowledged) totalAcknowledged++;

        let status = "not_viewed";
        if (hasAcknowledged) {
            status = "acknowledged";
        } else if (hasViewed) {
            status = "viewed";
        }

        return {
            user_id: user.id,
            name: user.name,
            email: user.email,
            mob_no: user.mob_no,
            designation: user.designation,
            department_name: user.department_name,
            team_name: user.type_name,
            status, // 'acknowledged', 'viewed', 'not_viewed'
            first_viewed_at: view ? view.first_viewed_at : null,
            last_viewed_at: view ? view.last_viewed_at : null,
            view_count: view ? view.view_count : 0,
            acknowledged_at: ack ? ack.acknowledged_at : null,
            acknowledgement_note: ack ? ack.note : null
        };
    });

    const totalAudience = targetUsers.length;
    const pendingAcknowledgements = totalAudience - totalAcknowledged;
    const viewRate = totalAudience > 0 ? Math.round((totalViewed / totalAudience) * 100) : 0;
    const ackRate = totalAudience > 0 ? Math.round((totalAcknowledged / totalAudience) * 100) : 0;

    return {
        announcement: {
            id: announcement.id,
            title: announcement.title,
            category: announcement.category,
            priority: announcement.priority,
            publish_at: announcement.publish_at,
            requires_acknowledgement: announcement.requires_acknowledgement,
            target_type: announcement.target_type,
            created_at: announcement.created_at
        },
        summary: {
            total_audience: totalAudience,
            total_viewed: totalViewed,
            view_rate_percentage: viewRate,
            total_acknowledged: totalAcknowledged,
            acknowledgement_rate_percentage: ackRate,
            pending_acknowledgements: pendingAcknowledgements
        },
        audience: audienceList
    };
};

// ─── COMMENTS / Q&A ──────────────────────────────────────────────────────────
const getAnnouncementComments = async (announcementId) => {
    const query = `
        SELECT 
            c.*,
            u.name AS author_name,
            u.email AS author_email,
            u.role AS author_role,
            dept.department_name AS author_department
        FROM announcement_comments c
        JOIN users u ON c.user_id = u.id
        LEFT JOIN departments dept ON u.department_id = dept.id
        WHERE c.announcement_id = ?
        ORDER BY c.created_at ASC
    `;
    const [rows] = await db.execute(query, [announcementId]);
    return rows;
};

const createAnnouncementComment = async (announcementId, userId, commentText, parentCommentId = null) => {
    const query = `
        INSERT INTO announcement_comments (announcement_id, user_id, comment_text, parent_comment_id)
        VALUES (?, ?, ?, ?)
    `;
    const [result] = await db.execute(query, [
        announcementId,
        userId,
        commentText.trim(),
        parentCommentId || null
    ]);

    const [rows] = await db.execute(
        `SELECT c.*, u.name AS author_name, u.email AS author_email, u.role AS author_role, dept.department_name AS author_department
         FROM announcement_comments c
         JOIN users u ON c.user_id = u.id
         LEFT JOIN departments dept ON u.department_id = dept.id
         WHERE c.id = ?`,
        [result.insertId]
    );
    return rows[0];
};

const deleteAnnouncementComment = async (commentId, userId, isSuperOrAdmin = false) => {
    let query = "DELETE FROM announcement_comments WHERE id = ?";
    const params = [commentId];

    if (!isSuperOrAdmin) {
        query += " AND user_id = ?";
        params.push(userId);
    }

    const [result] = await db.execute(query, params);
    return result.affectedRows > 0;
};

// ─── ANNOUNCEMENT METADATA (AUDIENCE SELECTOR TARGETS) ───────────────────────
const getAudienceTargets = async (companyId) => {
    // 1. Departments
    const [departments] = await db.execute(
        `SELECT id, department_name AS name, 
                (SELECT COUNT(*) FROM users WHERE department_id = departments.id AND company_id = ? AND active = 1) AS user_count
         FROM departments
         ORDER BY department_name ASC`,
        [companyId]
    );

    // 2. Teams / User Types
    const [teams] = await db.execute(
        `SELECT id, type_name AS name,
                (SELECT COUNT(*) FROM users WHERE user_type_id = user_types.id AND company_id = ? AND active = 1) AS user_count
         FROM user_types
         ORDER BY type_name ASC`,
        [companyId]
    );

    // 3. Active Users
    const [users] = await db.execute(
        `SELECT u.id, u.name, u.email, u.role, u.designation, dept.department_name
         FROM users u
         LEFT JOIN departments dept ON u.department_id = dept.id
         WHERE u.company_id = ? AND u.active = 1
         ORDER BY u.name ASC`,
        [companyId]
    );

    return {
        departments,
        teams,
        users
    };
};

// ─── ANNOUNCEMENT SUMMARY STATS ──────────────────────────────────────────────
const getAnnouncementStats = async (userId, companyId, isSuperOrAdmin = false) => {
    // 1. Total active announcements available to the user
    const feed = await getAnnouncementsFeed(userId, companyId, isSuperOrAdmin, { is_archived: false });
    const totalActive = feed.length;
    const pinnedCount = feed.filter(a => a.is_pinned).length;
    const unacknowledgedCount = feed.filter(a => a.requires_acknowledgement && !a.acknowledged_by_me && Number(a.created_by) !== Number(userId)).length;
    const urgentCount = feed.filter(a => a.priority === "urgent").length;

    // 2. Archived count
    const [archRows] = await db.execute(
        `SELECT COUNT(*) AS total_archived FROM announcements WHERE company_id = ? AND is_archived = 1`,
        [companyId]
    );

    return {
        total_active: totalActive,
        pinned_count: pinnedCount,
        unacknowledged_count: unacknowledgedCount,
        urgent_count: urgentCount,
        archived_count: archRows[0]?.total_archived || 0
    };
};

module.exports = {
    initAnnouncementTables,
    resolveTargetUsers,
    getAnnouncementsFeed,
    getAnnouncementById,
    createAnnouncement,
    updateAnnouncement,
    deleteAnnouncement,
    togglePinAnnouncement,
    toggleArchiveAnnouncement,
    recordAnnouncementView,
    recordBatchAnnouncementViews,
    recordAnnouncementAcknowledgement,
    getAnnouncementAcknowledgementReport,
    getAnnouncementComments,
    createAnnouncementComment,
    deleteAnnouncementComment,
    getAudienceTargets,
    getAnnouncementStats,
    syncChatAnnouncementsToModule,
    mirrorAnnouncementToChat,
    mapAnnouncementPriorityToChat
};
