const fs = require("fs");
const path = require("path");
const db = require("../config/db.js");
const { getCurrentTenant } = require("../config/tenantContext.js");
const { ensureUserPushTokensTable } = require("../models/notificationModel.js");
 
let messagingInstance = null;
let initAttempted = false;
let initWarningLogged = false;
 
const INVALID_TOKEN_ERROR_CODES = new Set([
    "messaging/registration-token-not-registered",
    "messaging/invalid-registration-token"
]);
 
const logConfigWarningOnce = (reason) => {
    if (initWarningLogged) return;
    initWarningLogged = true;
    console.warn(`[PushNotification] Firebase Admin not configured (${reason}). Push notifications are disabled.`);
};
 
const loadServiceAccountFromEnv = () => {
    const jsonPath = (process.env.FIREBASE_SERVICE_ACCOUNT_PATH || "").trim();
    if (jsonPath) {
        const resolvedPath = path.isAbsolute(jsonPath)
            ? jsonPath
            : path.resolve(__dirname, "..", jsonPath);
        if (!fs.existsSync(resolvedPath)) {
            logConfigWarningOnce(`FIREBASE_SERVICE_ACCOUNT_PATH not found at ${resolvedPath}`);
            return null;
        }
        return JSON.parse(fs.readFileSync(resolvedPath, "utf8"));
    }
 
    const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "").trim();
    if (rawJson) {
        return JSON.parse(rawJson);
    }
 
    const projectId = (process.env.FIREBASE_PROJECT_ID || "").trim();
    const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || "").trim();
    const privateKey = (process.env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n").trim();
 
    if (projectId && clientEmail && privateKey) {
        return {
            project_id: projectId,
            client_email: clientEmail,
            private_key: privateKey
        };
    }
 
    logConfigWarningOnce("missing FIREBASE_SERVICE_ACCOUNT_PATH, FIREBASE_SERVICE_ACCOUNT_JSON, or FIREBASE_PROJECT_ID/CLIENT_EMAIL/PRIVATE_KEY");
    return null;
};
 
const getFirebaseMessaging = () => {
    if (!initAttempted) {
        initAttempted = true;
        try {
            const serviceAccount = loadServiceAccountFromEnv();
            if (!serviceAccount) return null;
 
            const { getApps, initializeApp, cert } = require("firebase-admin/app");
            const { getMessaging } = require("firebase-admin/messaging");
            if (!getApps().length) {
                initializeApp({
                    credential: cert(serviceAccount)
                });
            }
            messagingInstance = getMessaging();
            console.log("[PushNotification] Firebase Admin SDK initialized.");
        } catch (err) {
            logConfigWarningOnce(err.message);
            messagingInstance = null;
        }
    }
 
    return messagingInstance;
};
 
const stringifyDataPayload = (data = {}) => {
    const out = {};
    for (const [key, value] of Object.entries(data || {})) {
        if (value === undefined || value === null) continue;
        out[String(key)] = String(value);
    }
    return out;
};
 
const removeInvalidTokens = async (tokens = []) => {
    if (!tokens.length) return;
    const placeholders = tokens.map(() => "?").join(", ");
    try {
        await db.execute(
            `DELETE FROM user_push_tokens WHERE fcm_token IN (${placeholders})`,
            tokens
        );
    } catch (err) {
        console.warn("[PushNotification] Failed cleaning invalid tokens:", err.message);
    }
};
 
/**
* Send an FCM push notification to all active devices of the given user IDs
* in the current tenant database.
*/
const sendPushToUsers = async (userIds, { title, body, data = {}, channelId = "chat_messages" } = {}) => {
    const messaging = getFirebaseMessaging();
    if (!messaging) {
        return { sent: 0, failed: 0, skipped: true };
    }
 
    const cleanIds = Array.from(
        new Set(
            (Array.isArray(userIds) ? userIds : [])
                .map((id) => parseInt(id, 10))
                .filter((id) => Number.isInteger(id) && id > 0)
        )
    );
    if (!cleanIds.length) {
        return { sent: 0, failed: 0 };
    }
 
    await ensureUserPushTokensTable();
    const placeholders = cleanIds.map(() => "?").join(", ");
    const [tokenRows] = await db.execute(
        `SELECT fcm_token FROM user_push_tokens WHERE user_id IN (${placeholders}) AND is_active = TRUE`,
        cleanIds
    );
 
    const tokens = Array.from(new Set(tokenRows.map((r) => r.fcm_token).filter(Boolean)));
    if (!tokens.length) {
        return { sent: 0, failed: 0 };
    }
 
    const stringData = stringifyDataPayload(data);
    const resolvedChannelId = String(channelId || "chat_messages");
    const invalidTokens = [];
    let sent = 0;
    let failed = 0;
 
    // FCM sendEachForMulticast accepts at most 500 tokens per call.
    for (let i = 0; i < tokens.length; i += 500) {
        const batch = tokens.slice(i, i + 500);
        const response = await messaging.sendEachForMulticast({
            tokens: batch,
            notification: {
                title: String(title || "Interlink"),
                body: String(body || "")
            },
            data: stringData,
            android: {
                priority: "high",
                notification: {
                    channelId: resolvedChannelId,
                    sound: "default"
                }
            },
            apns: {
                payload: {
                    aps: {
                        sound: "default"
                    }
                }
            }
        });
 
        sent += response.successCount || 0;
        failed += response.failureCount || 0;
 
        if (Array.isArray(response.responses)) {
            response.responses.forEach((resp, idx) => {
                if (!resp.success && INVALID_TOKEN_ERROR_CODES.has(resp.error?.code)) {
                    invalidTokens.push(batch[idx]);
                }
            });
        }
    }
 
    if (invalidTokens.length) {
        await removeInvalidTokens(invalidTokens);
    }
 
    return { sent, failed };
};
 
const formatMessagePreview = ({ messageText, messageType, isAnnouncement, announcementTitle }) => {
    const trimmed = String(messageText || "").trim();
    if (trimmed) {
        return trimmed.length > 180 ? `${trimmed.slice(0, 177)}...` : trimmed;
    }
 
    const type = String(messageType || "TEXT").toUpperCase();
    if (type === "IMAGE") return "Sent an image";
    if (type === "AUDIO" || type === "VOICE") return "Sent a voice note";
    if (type === "VIDEO") return "Sent a video";
    if (type === "FILE" || type === "DOCUMENT") return "Sent an attachment";
    if (isAnnouncement && announcementTitle) return String(announcementTitle);
    return "Sent a message";
};
 
/**
* Resolve active, unmuted participants for a conversation (excluding sender)
* and dispatch an FCM push notification. Never throws.
*/
const sendChatMessagePush = async ({
    conversationId,
    messageId,
    senderId,
    senderName,
    messageText,
    messageType,
    isAnnouncement = false,
    announcementTitle = null
}) => {
    try {
        const convId = parseInt(conversationId, 10);
        const sId = parseInt(senderId, 10);
        if (!convId || !sId) return;
 
        const [convRows] = await db.execute(
            "SELECT type, title FROM chat_conversations WHERE id = ? LIMIT 1",
            [convId]
        );
        const conv = convRows[0];
        if (!conv) return;
 
        const [participantRows] = await db.execute(
            `SELECT user_id
             FROM chat_participants
             WHERE conversation_id = ?
               AND status = 'ACTIVE'
               AND user_id <> ?
               AND (is_muted IS NULL OR is_muted = FALSE)`,
            [convId, sId]
        );
 
        const recipientIds = participantRows.map((r) => r.user_id).filter(Boolean);
        if (!recipientIds.length) return;
 
        let resolvedSenderName = String(senderName || "").trim();
        if (!resolvedSenderName) {
            const [userRows] = await db.execute("SELECT name FROM users WHERE id = ? LIMIT 1", [sId]);
            resolvedSenderName = userRows[0]?.name || "New Message";
        }
 
        const title =
            (conv.type === "GROUP" || conv.type === "BROADCAST") && conv.title
                ? `${conv.title}: ${resolvedSenderName}`
                : resolvedSenderName;
 
        const body = formatMessagePreview({
            messageText,
            messageType,
            isAnnouncement,
            announcementTitle
        });
 
        await sendPushToUsers(recipientIds, {
            title,
            body,
            channelId: "chat_messages",
            data: {
                type: "chat_message",
                conversationId: String(convId),
                messageId: String(messageId || ""),
                tenantSlug: String(getCurrentTenant()?.slug || "")
            }
        });
    } catch (err) {
        console.warn("[PushNotification] sendChatMessagePush error:", err.message);
    }
};
 
module.exports = {
    getFirebaseMessaging,
    sendPushToUsers,
    sendChatMessagePush
};