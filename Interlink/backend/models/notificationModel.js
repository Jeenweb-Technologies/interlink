const db = require("../config/db.js");
const { getCurrentTenant } = require("../config/tenantContext.js");
 
const ensuredPushTokenTenants = new Set();
 
const buildPushTokensTableSql = (withForeignKey = true) => `
    CREATE TABLE IF NOT EXISTS user_push_tokens (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        device_id VARCHAR(255) NOT NULL,
        fcm_token VARCHAR(512) NOT NULL,
        platform ENUM('android', 'ios') NOT NULL DEFAULT 'android',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        ${withForeignKey ? "FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE," : ""}
        UNIQUE KEY uq_user_device (user_id, device_id),
        INDEX idx_push_token_active (user_id, is_active),
        INDEX idx_push_fcm_token (fcm_token(255))
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;
 
const ensureUserPushTokensTable = async () => {
    const tenant = getCurrentTenant();
    const tenantKey = tenant?.id ? `t_${tenant.id}` : tenant?.slug || "default";
    if (ensuredPushTokenTenants.has(tenantKey)) return;
 
    try {
        await db.execute(buildPushTokensTableSql(true));
    } catch (err) {
        // Fallback if an older/external tenant DB has an incompatible users.id engine/type for FK creation
        await db.execute(buildPushTokensTableSql(false));
    }
    ensuredPushTokenTenants.add(tenantKey);
};
 
const initNotificationTables = async () => {
    await db.execute(`
        CREATE TABLE IF NOT EXISTS notifications (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            user_id INT NOT NULL,
            type VARCHAR(50) NOT NULL DEFAULT 'general',
            title VARCHAR(255) NOT NULL,
            message TEXT NULL,
            source_type VARCHAR(50) NULL,
            source_id INT NULL,
            deep_link VARCHAR(500) NULL,
            is_read BOOLEAN NOT NULL DEFAULT FALSE,
            read_at DATETIME NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            INDEX idx_notif_user_read (user_id, is_read, created_at),
            INDEX idx_notif_source (source_type, source_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    await ensureUserPushTokensTable();
    console.log("[Notifications] Table verified and ready.");
};
 
const createNotification = async ({
    organization_id = 1,
    company_id = 1,
    user_id,
    type = "general",
    title,
    message = null,
    source_type = null,
    source_id = null,
    deep_link = null
}) => {
    if (!user_id || !title) return null;
 
    const [result] = await db.execute(
        `INSERT INTO notifications (
            organization_id, company_id, user_id, type, title, message, source_type, source_id, deep_link
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            organization_id,
            company_id,
            user_id,
            type,
            title,
            message,
            source_type,
            source_id,
            deep_link
        ]
    );
 
    return {
        id: result.insertId,
        organization_id,
        company_id,
        user_id,
        type,
        title,
        message,
        source_type,
        source_id,
        deep_link,
        is_read: 0,
        created_at: new Date().toISOString()
    };
};
 
const notifyUser = async ({ io = null, sendPush = true, ...data }) => {
    try {
        const notification = await createNotification(data);
        if (notification && io) {
            io.to(`user_${data.user_id}`).emit("notification_created", notification);
        }
        if (notification && sendPush) {
            const { sendPushToUsers } = require("../services/pushNotificationService.js");
            sendPushToUsers([data.user_id], {
                title: notification.title,
                body: notification.message || "",
                channelId: "general_notifications",
                data: {
                    type: String(notification.type || "general"),
                    notificationId: String(notification.id),
                    sourceType: String(notification.source_type || ""),
                    sourceId: String(notification.source_id || ""),
                    deepLink: String(notification.deep_link || ""),
                    tenantSlug: String(getCurrentTenant()?.slug || "")
                }
            }).catch(() => {});
        }
        return notification;
    } catch (err) {
        console.warn("[Notifications] notifyUser error:", err.message);
        return null;
    }
};
 
const getUserNotifications = async (userId, limit = 30) => {
    const safeLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 30));
 
    const [rows] = await db.execute(
        `SELECT * FROM notifications
         WHERE user_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT ${safeLimit}`,
        [userId]
    );
 
    const [countRows] = await db.execute(
        `SELECT COUNT(*) AS unread_count FROM notifications WHERE user_id = ? AND is_read = FALSE`,
        [userId]
    );
 
    return {
        notifications: rows,
        unreadCount: countRows[0]?.unread_count || 0
    };
};
 
const markNotificationRead = async (notificationId, userId) => {
    await db.execute(
        `UPDATE notifications SET is_read = TRUE, read_at = NOW() WHERE id = ? AND user_id = ?`,
        [notificationId, userId]
    );
    return true;
};
 
const markAllNotificationsRead = async (userId) => {
    await db.execute(
        `UPDATE notifications SET is_read = TRUE, read_at = NOW() WHERE user_id = ? AND is_read = FALSE`,
        [userId]
    );
    return true;
};
 
const deleteNotification = async (notificationId, userId) => {
    await db.execute(
        `DELETE FROM notifications WHERE id = ? AND user_id = ?`,
        [notificationId, userId]
    );
    return true;
};
 
const upsertUserPushToken = async ({ userId, deviceId, fcmToken, platform = "android" }) => {
    await ensureUserPushTokensTable();
    const cleanPlatform = String(platform || "android").toLowerCase() === "ios" ? "ios" : "android";
    await db.execute(
        `INSERT INTO user_push_tokens (user_id, device_id, fcm_token, platform, is_active)
         VALUES (?, ?, ?, ?, TRUE)
         ON DUPLICATE KEY UPDATE
            fcm_token = VALUES(fcm_token),
            platform = VALUES(platform),
            is_active = TRUE,
            updated_at = CURRENT_TIMESTAMP`,
        [userId, deviceId, fcmToken, cleanPlatform]
    );
    return true;
};
 
const removeUserPushToken = async ({ userId, deviceId = null, fcmToken = null }) => {
    await ensureUserPushTokensTable();
    if (deviceId && fcmToken) {
        await db.execute(
            `DELETE FROM user_push_tokens WHERE user_id = ? AND (device_id = ? OR fcm_token = ?)`,
            [userId, deviceId, fcmToken]
        );
        return true;
    }
    if (deviceId) {
        await db.execute(
            `DELETE FROM user_push_tokens WHERE user_id = ? AND device_id = ?`,
            [userId, deviceId]
        );
        return true;
    }
    if (fcmToken) {
        await db.execute(
            `DELETE FROM user_push_tokens WHERE user_id = ? AND fcm_token = ?`,
            [userId, fcmToken]
        );
        return true;
    }
    return false;
};
 
module.exports = {
    initNotificationTables,
    ensureUserPushTokensTable,
    createNotification,
    notifyUser,
    getUserNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    upsertUserPushToken,
    removeUserPushToken
};