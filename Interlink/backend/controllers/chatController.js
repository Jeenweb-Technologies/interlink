const fs = require("fs");
const path = require("path");
const db = require("../config/db.js");
const uploadConfig = require("../config/uploadConfig.js");
const {
    getUserConversations,
    getConversationMessages,
    sendMessage,
    getOrCreateDirectConversation,
    createGroupOrBroadcast,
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
} = require("../models/chatModel.js");
const { getIO, getOnlineUserIds, emitToConversationParticipants } = require("../socket.js");
const { getUserAclContext, canUserAccessArticle, safeJsonParse } = require("../models/knowledgeBaseModel.js");
const { syncChatAnnouncementsToModule, getAnnouncementById } = require("../models/announcementModel.js");

const isGlobalAdminUser = (user) => {
    const r = (user?.role || "").toLowerCase();
    return r === "admin" || r === "super admin" || r === "super_admin" || r === "developer";
};

/**
 * Get all conversations for current user
 */
const getConversations = async (req, res) => {
    try {
        const userId = req.user.id;
        const companyId = req.user.company_id || 1;
        const conversations = await getUserConversations(userId, companyId);
        return res.status(200).json({ success: true, conversations });
    } catch (err) {
        console.error("Get Conversations Error:", err);
        return res.status(500).json({ success: false, message: "Failed to fetch conversations" });
    }
};

/**
 * Hydrate KB_ARTICLE messages with permission-aware card data for a specific user
 */
const hydrateKbMessageForUser = async (ctx, msg) => {
    const meta = safeJsonParse(msg.metadata, null);
    const kbArticleId = meta?.kb_article_id;
    if (!kbArticleId || msg.is_deleted) return msg;

    const [rows] = await db.execute(
        `SELECT a.id, a.organization_id, a.company_id, a.title, a.summary, a.article_type,
                a.priority, a.status, a.published_version, a.visibility, a.owner_id, a.created_by,
                a.tags, a.labels, a.updated_at, a.deleted_at,
                c.name AS category_name, c.color AS category_color, u.name AS owner_name
         FROM kb_articles a
         LEFT JOIN kb_categories c ON c.id = a.category_id
         LEFT JOIN users u ON u.id = a.owner_id
         WHERE a.id = ? AND a.deleted_at IS NULL
         LIMIT 1`,
        [kbArticleId]
    );

    if (rows.length === 0) {
        return {
            ...msg,
            kb_card: { id: kbArticleId, restricted: true, message: "Article unavailable" }
        };
    }

    const article = rows[0];
    const allowed = await canUserAccessArticle(ctx, article, "read");
    if (!allowed) {
        return {
            ...msg,
            message_text: "Shared a restricted Knowledge Base article.",
            kb_card: {
                id: article.id,
                restricted: true,
                message: "Restricted Knowledge Article — You do not have permission to view this article."
            }
        };
    }

    return {
        ...msg,
        kb_card: {
            id: article.id,
            restricted: false,
            title: article.title,
            summary: article.summary,
            article_type: article.article_type,
            category_name: article.category_name,
            category_color: article.category_color,
            priority: article.priority,
            owner_name: article.owner_name,
            tags: safeJsonParse(article.tags, []),
            updated_at: article.updated_at
        }
    };
};

/**
 * Get messages in a conversation
 */
const getMessages = async (req, res) => {
    try {
        const { conversationId } = req.params;
        const userId = req.user.id;
        const companyId = req.user.company_id || 1;
        const { limit, before } = req.query;
        const messages = await getConversationMessages(conversationId, userId, companyId, limit, before);
        const ctx = await getUserAclContext(req.user);

        const hydrated = await Promise.all(
            messages.map((m) =>
                m.message_type === "KB_ARTICLE" || m.metadata
                    ? hydrateKbMessageForUser(ctx, m)
                    : Promise.resolve(m)
            )
        );

        return res.status(200).json({ success: true, messages: hydrated });
    } catch (err) {
        console.error("Get Messages Error:", err);
        const status = err.message.includes("not a member") || err.message.includes("no longer have access") ? 403 : 500;
        return res.status(status).json({ success: false, message: err.message || "Failed to fetch messages" });
    }
};

/**
 * Post a new message
 */
const postMessage = async (req, res) => {
    try {
        const { conversationId } = req.params;
        const senderId = req.user.id;
        const companyId = req.user.company_id || 1;
        const {
            messageText,
            messageType = 'TEXT',
            fileUrl,
            fileName,
            fileSize,
            fileMime,
            parentMessageId,
            isAnnouncement,
            announcementPriority,
            publishAt,
            kbArticleId
        } = req.body;

        let resolvedType = req.file ? 'FILE' : messageType;
        let metadata = null;
        let kbArticleRow = null;

        if (kbArticleId) {
            const ctx = await getUserAclContext(req.user);
            const [artRows] = await db.execute(
                `SELECT a.*, c.name AS category_name, c.color AS category_color, u.name AS owner_name
                 FROM kb_articles a
                 LEFT JOIN kb_categories c ON c.id = a.category_id
                 LEFT JOIN users u ON u.id = a.owner_id
                 WHERE a.id = ? AND a.deleted_at IS NULL LIMIT 1`,
                [parseInt(kbArticleId, 10)]
            );
            if (artRows.length === 0) {
                return res.status(404).json({ success: false, message: "Knowledge article not found." });
            }
            const canRead = await canUserAccessArticle(ctx, artRows[0], "read");
            if (!canRead) {
                return res.status(403).json({ success: false, message: "You do not have permission to share this restricted article." });
            }
            kbArticleRow = artRows[0];
            resolvedType = 'KB_ARTICLE';
            metadata = { kb_article_id: kbArticleRow.id };

            await db.execute("UPDATE kb_articles SET share_count = share_count + 1 WHERE id = ?", [kbArticleRow.id]).catch(() => {});
            await db.execute(
                "INSERT INTO kb_share_logs (article_id, shared_by, channel, target_ref) VALUES (?, ?, 'chat', ?)",
                [kbArticleRow.id, senderId, String(conversationId)]
            ).catch(() => {});
        }

        const newMsg = await sendMessage({
            conversationId,
            senderId,
            companyId,
            messageText: kbArticleRow && !messageText ? `Shared a Knowledge Base ${kbArticleRow.article_type === "faq" ? "FAQ" : "article"}` : messageText,
            messageType: resolvedType,
            fileUrl: req.file ? `private://chat/${req.file.filename}` : fileUrl,
            fileName: req.file ? req.file.originalname : fileName,
            fileSize: req.file ? req.file.size : fileSize,
            fileMime: req.file ? req.file.mimetype : fileMime,
            parentMessageId: parentMessageId ? parseInt(parentMessageId, 10) : null,
            isAnnouncement: isAnnouncement === true || isAnnouncement === "true",
            announcementTitle: req.body.announcementTitle || null,
            announcementPriority: announcementPriority || 'COMPANY_UPDATE',
            publishAt: publishAt || null,
            announcementExpiry: req.body.announcementExpiry || null,
            mentions: req.body.mentions ? (typeof req.body.mentions === 'string' ? JSON.parse(req.body.mentions) : req.body.mentions) : null,
            metadata
        });

        let responseMsg = newMsg;
        let socketMsg = newMsg;

        if (kbArticleRow) {
            const fullCard = {
                id: kbArticleRow.id,
                restricted: false,
                title: kbArticleRow.title,
                summary: kbArticleRow.summary,
                article_type: kbArticleRow.article_type,
                category_name: kbArticleRow.category_name,
                category_color: kbArticleRow.category_color,
                priority: kbArticleRow.priority,
                owner_name: kbArticleRow.owner_name,
                tags: safeJsonParse(kbArticleRow.tags, []),
                updated_at: kbArticleRow.updated_at
            };
            responseMsg = { ...newMsg, kb_card: fullCard };

            const isPublicOrgOrCompany = ["organization", "company"].includes(kbArticleRow.visibility) && kbArticleRow.status === "published";
            socketMsg = isPublicOrgOrCompany
                ? responseMsg
                : {
                      ...newMsg,
                      message_text: "Shared a Knowledge Base resource.",
                      kb_card: { id: kbArticleRow.id, requires_acl_check: true }
                  };
        }

        // Sync broadcast / announcement messages into the Announcements module
        let syncedAnnouncements = [];
        try {
            const [convRows] = await db.execute("SELECT type FROM chat_conversations WHERE id = ? LIMIT 1", [conversationId]);
            if (newMsg.is_announcement || convRows[0]?.type === "BROADCAST") {
                syncedAnnouncements = await syncChatAnnouncementsToModule(companyId, newMsg.id);
            }
        } catch (_) {}

        // Only broadcast immediately via socket if not scheduled for the future
        const isScheduledFuture = publishAt && new Date(publishAt).getTime() > Date.now();
        const io = getIO();
        if (io && !isScheduledFuture) {
            await emitToConversationParticipants(conversationId, "new_message", socketMsg);
            for (const ann of syncedAnnouncements) {
                io.emit("announcement_created", {
                    announcement: ann,
                    company_id: ann.company_id || companyId
                });
            }
        }

        return res.status(201).json({ success: true, message: responseMsg });
    } catch (err) {
        console.error("Post Message Error:", err);
        return res.status(400).json({ success: false, message: err.message || "Failed to send message" });
    }
};

/**
 * Start or get direct conversation with user from User Master
 */
const startDirectChat = async (req, res) => {
    try {
        const currentUserId = req.user.id;
        const { targetUserId } = req.body;
        const companyId = req.user.company_id || 1;

        if (!targetUserId) {
            return res.status(400).json({ success: false, message: "targetUserId is required" });
        }

        const convId = await getOrCreateDirectConversation(currentUserId, parseInt(targetUserId, 10), companyId);
        return res.status(200).json({ success: true, conversationId: convId });
    } catch (err) {
        console.error("Start Direct Chat Error:", err);
        return res.status(400).json({ success: false, message: err.message || "Could not start direct chat" });
    }
};

/**
 * Create group, department/project channel, or broadcast channel
 */
const createChannel = async (req, res) => {
    try {
        const creatorId = req.user.id;
        const companyId = req.user.company_id || 1;
        const {
            type = 'GROUP',
            title,
            description,
            isAdminOnly,
            broadcastPriority,
            targetDepartmentId,
            projectId,
            historicAccessOnRemove,
            memberIds = []
        } = req.body;

        if (!title || !title.trim()) {
            return res.status(400).json({ success: false, message: "Channel title is required" });
        }

        const convId = await createGroupOrBroadcast({
            companyId,
            type,
            title: title.trim(),
            description: description ? description.trim() : null,
            isAdminOnly,
            broadcastPriority,
            targetDepartmentId: targetDepartmentId ? parseInt(targetDepartmentId, 10) : null,
            projectId: projectId ? parseInt(projectId, 10) : null,
            historicAccessOnRemove: historicAccessOnRemove || null,
            creatorId,
            memberIds
        });

        return res.status(201).json({ success: true, conversationId: convId, message: `${type} created successfully` });
    } catch (err) {
        console.error("Create Channel Error:", err);
        return res.status(400).json({ success: false, message: err.message || "Failed to create channel" });
    }
};

/**
 * Mark messages as read
 */
const markRead = async (req, res) => {
    try {
        const { conversationId } = req.params;
        const userId = req.user.id;
        const { messageId } = req.body;

        const result = await markConversationRead(conversationId, userId, messageId);

        const io = getIO();
        if (io) {
            await emitToConversationParticipants(conversationId, "conversation_read", result);
        }

        return res.status(200).json({ success: true, result });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to mark read" });
    }
};

/**
 * Toggle reaction emoji
 */
const reactMessage = async (req, res) => {
    try {
        const { messageId } = req.params;
        const userId = req.user.id;
        const { emoji, conversationId } = req.body;

        if (!emoji) return res.status(400).json({ success: false, message: "Emoji required" });

        const result = await toggleMessageReaction(messageId, userId, emoji);

        const io = getIO();
        if (io) {
            io.emit("reaction_updated", result);
            if (conversationId) {
                io.to(`conv_${conversationId}`).emit("reaction_updated", result);
            }
        }

        return res.status(200).json({ success: true, ...result });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to update reaction" });
    }
};

/**
 * Fetch available users from User Master to chat with
 */
const getAvailableUsers = async (req, res) => {
    try {
        const currentUserId = req.user.id;
        const companyId = req.user.company_id || 1;
        const isSuper = req.user?.role === "super_admin" || req.user?.role === "super admin" || req.user?.role === "developer";
        const isAdmin = isSuper || req.user?.role === "admin";

        let userScope = "DEPARTMENT_ONLY";
        let allowedDepts = [];
        let canDirectChat = true;
        let currentUserDept = null;

        const [currentUserRows] = await db.execute("SELECT department_id, role FROM users WHERE id = ?", [currentUserId]);
        if (currentUserRows.length > 0) {
            currentUserDept = currentUserRows[0].department_id;
        }

        if (!isAdmin) {
            const [scopeRows] = await db.execute(
                "SELECT chat_scope, allowed_department_ids, can_direct_chat FROM chat_user_department_permissions WHERE user_id = ?",
                [currentUserId]
            );
            if (scopeRows.length > 0) {
                userScope = scopeRows[0].chat_scope || "DEPARTMENT_ONLY";
                canDirectChat = Boolean(scopeRows[0].can_direct_chat);
                try {
                    allowedDepts = typeof scopeRows[0].allowed_department_ids === "string"
                        ? JSON.parse(scopeRows[0].allowed_department_ids)
                        : (scopeRows[0].allowed_department_ids || []);
                } catch (_) {
                    allowedDepts = [];
                }
            }
        } else {
            userScope = "COMPANY_WIDE";
        }

        if (!canDirectChat && !isAdmin) {
            return res.status(200).json({ success: true, users: [] });
        }

        let query = `
            SELECT 
                u.id, u.name, u.username, u.email, u.mob_no, u.role, u.active,
                u.department_id, dept.department_name,
                ut.type_name
            FROM users u
            LEFT JOIN departments dept ON u.department_id = dept.id
            LEFT JOIN user_types ut ON u.user_type_id = ut.id
            WHERE u.id != ? AND u.active = TRUE
        `;
        const params = [currentUserId];

        if (!isSuper) {
            query += " AND (u.company_id = ? OR ? = 1)";
            params.push(companyId, companyId);
        }

        if (!isAdmin && userScope === "DEPARTMENT_ONLY") {
            if (currentUserDept) {
                query += " AND u.department_id = ?";
                params.push(currentUserDept);
            } else {
                query += " AND u.department_id IS NULL";
            }
        } else if (!isAdmin && userScope === "MULTI_DEPARTMENT") {
            const validDepts = [currentUserDept, ...allowedDepts].filter(Boolean);
            if (validDepts.length > 0) {
                const placeholders = validDepts.map(() => "?").join(",");
                query += ` AND u.department_id IN (${placeholders})`;
                params.push(...validDepts);
            } else {
                query += " AND u.department_id IS NULL";
            }
        }

        query += " ORDER BY u.name ASC";

        const [users] = await db.execute(query, params);
        return res.status(200).json({ success: true, users });
    } catch (err) {
        console.error("Get Available Users Error:", err);
        return res.status(500).json({ success: false, message: "Failed to fetch users" });
    }
};

/**
 * Get all users with their chat scope & department communication permissions
 */
const getAllUserPermissionsController = async (req, res) => {
    try {
        const companyId = req.user.company_id || 1;
        const users = await getAllUserChatPermissions(companyId);
        return res.status(200).json({ success: true, users });
    } catch (err) {
        console.error("Get All User Permissions Error:", err);
        return res.status(500).json({ success: false, message: "Failed to fetch user permissions" });
    }
};

/**
 * Save user specific chat scope & department communication permission
 */
const saveUserPermissionController = async (req, res) => {
    try {
        const companyId = req.user.company_id || 1;
        const { userId } = req.params;
        const result = await saveUserChatPermission(companyId, parseInt(userId, 10), req.body);
        return res.status(200).json({ success: true, result, message: "User chat permission updated successfully" });
    } catch (err) {
        console.error("Save User Permission Error:", err);
        return res.status(500).json({ success: false, message: "Failed to save user permission" });
    }
};

/**
 * Edit message text
 */
const editMessageController = async (req, res) => {
    try {
        const { messageId } = req.params;
        const { messageText } = req.body;
        const senderId = req.user.id;
        const companyId = req.user.company_id || 1;

        if (!messageText || !messageText.trim()) {
            return res.status(400).json({ success: false, message: "Message text is required" });
        }

        const result = await editMessage(messageId, senderId, messageText, companyId);

        let updatedAnnouncement = null;
        if (result.syncedAnnouncementId && result.syncedAnnouncementId > 0) {
            try {
                if (result.announcementTitle) {
                    await db.execute("UPDATE announcements SET content = ? WHERE id = ?", [
                        result.messageText,
                        result.syncedAnnouncementId
                    ]);
                } else {
                    const firstLine = result.messageText.split(/\r?\n/).find((l) => l.trim()) || result.messageText;
                    const cleanTitle = firstLine.replace(/^[#>*\-\s]+/, "").replace(/\*\*/g, "").trim();
                    const nextTitle = cleanTitle.length > 110 ? `${cleanTitle.slice(0, 107)}...` : cleanTitle;
                    await db.execute("UPDATE announcements SET title = ?, content = ? WHERE id = ?", [
                        nextTitle || "Company Announcement",
                        result.messageText,
                        result.syncedAnnouncementId
                    ]);
                }
                updatedAnnouncement = await getAnnouncementById(result.syncedAnnouncementId, senderId);
            } catch (_) {}
        }

        const io = getIO();
        if (io) {
            io.emit("message_edited", result);
            if (result.conversationId) {
                io.to(`conv_${result.conversationId}`).emit("message_edited", result);
            }
            if (updatedAnnouncement) {
                io.emit("announcement_updated", {
                    announcement: updatedAnnouncement,
                    company_id: updatedAnnouncement.company_id || result.companyId || companyId
                });
            }
        }

        return res.status(200).json({ success: true, result });
    } catch (err) {
        return res.status(400).json({ success: false, message: err.message });
    }
};

/**
 * Delete message
 */
const deleteMessageController = async (req, res) => {
    try {
        const { messageId } = req.params;
        const userId = req.user.id;
        const companyId = req.user.company_id || 1;
        const isGlobalAdmin = isGlobalAdminUser(req.user);

        const result = await deleteMessage(messageId, userId, isGlobalAdmin, companyId);

        if (result.syncedAnnouncementId && result.syncedAnnouncementId > 0) {
            try {
                await db.execute("DELETE FROM announcements WHERE id = ?", [result.syncedAnnouncementId]);
            } catch (_) {}
        }

        const io = getIO();
        if (io) {
            io.emit("message_deleted", result);
            if (result.conversationId) {
                io.to(`conv_${result.conversationId}`).emit("message_deleted", result);
            }
            if (result.syncedAnnouncementId && result.syncedAnnouncementId > 0) {
                io.emit("announcement_deleted", {
                    id: Number(result.syncedAnnouncementId),
                    company_id: result.companyId || companyId
                });
            }
        }

        return res.status(200).json({ success: true, result });
    } catch (err) {
        return res.status(400).json({ success: false, message: err.message });
    }
};

/**
 * Toggle message pin
 */
const togglePinMessageController = async (req, res) => {
    try {
        const { messageId } = req.params;
        const result = await togglePinMessage(messageId);

        const io = getIO();
        if (io) {
            io.emit("message_pin_toggled", result);
            if (result.conversationId) {
                io.to(`conv_${result.conversationId}`).emit("message_pin_toggled", result);
            }
        }

        return res.status(200).json({ success: true, result });
    } catch (err) {
        return res.status(400).json({ success: false, message: err.message });
    }
};

/**
 * Acknowledge announcement & fetch acknowledgers audit list
 */
const acknowledgeAnnouncementController = async (req, res) => {
    try {
        const { messageId } = req.params;
        const userId = req.user.id;
        const result = await acknowledgeAnnouncement(messageId, userId);

        const io = getIO();
        if (io) {
            io.emit("announcement_acknowledged", result);
        }

        return res.status(200).json({ success: true, result });
    } catch (err) {
        return res.status(400).json({ success: false, message: err.message });
    }
};

const getAnnouncementAcksController = async (req, res) => {
    try {
        const { messageId } = req.params;
        const acknowledgements = await getAnnouncementAcks(messageId);
        return res.status(200).json({ success: true, acknowledgements });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to fetch acknowledgements" });
    }
};

/**
 * Report message & Moderation Queue
 */
const reportChatMessageController = async (req, res) => {
    try {
        const { messageId } = req.params;
        const { reason } = req.body;
        const reporterId = req.user.id;
        const result = await reportChatMessage(messageId, reporterId, reason);
        return res.status(200).json({ success: true, result, message: "Report submitted to administrators" });
    } catch (err) {
        return res.status(400).json({ success: false, message: err.message });
    }
};

const getChatReportsController = async (req, res) => {
    try {
        const companyId = req.user.company_id || 1;
        const { status = 'ALL' } = req.query;
        const reports = await getChatReports(companyId, status);
        return res.status(200).json({ success: true, reports });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to fetch reported messages" });
    }
};

const moderateChatReportController = async (req, res) => {
    try {
        const { reportId } = req.params;
        const { action, resolutionNote } = req.body;
        const moderatorId = req.user.id;

        const result = await moderateChatReport(reportId, moderatorId, action, resolutionNote);

        if (result.status === 'DELETED') {
            const io = getIO();
            if (io) {
                io.emit("message_deleted", { messageId: result.messageId, conversationId: result.conversationId, isDeleted: true });
            }
        }

        return res.status(200).json({ success: true, result, message: `Report marked as ${result.status}` });
    } catch (err) {
        return res.status(400).json({ success: false, message: err.message });
    }
};

/**
 * Channel participants, roles, settings, and preferences management
 */
const getChannelParticipantsController = async (req, res) => {
    try {
        const { conversationId } = req.params;
        const participants = await getChannelParticipants(conversationId);
        return res.status(200).json({ success: true, participants });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to fetch participants" });
    }
};

const addChannelParticipantController = async (req, res) => {
    try {
        const { conversationId } = req.params;
        const { userId, role } = req.body;
        const isGlobalAdmin = isGlobalAdminUser(req.user);
        const result = await addChannelParticipant(conversationId, userId, role, req.user.id, isGlobalAdmin);
        return res.status(200).json({ success: true, result, message: "Member added" });
    } catch (err) {
        return res.status(400).json({ success: false, message: err.message });
    }
};

const removeChannelParticipantController = async (req, res) => {
    try {
        const { conversationId, userId } = req.params;
        const isGlobalAdmin = isGlobalAdminUser(req.user);
        const result = await removeChannelParticipant(conversationId, parseInt(userId, 10), req.user.id, isGlobalAdmin);
        return res.status(200).json({ success: true, result, message: "Member removed" });
    } catch (err) {
        return res.status(400).json({ success: false, message: err.message });
    }
};

const updateParticipantRoleController = async (req, res) => {
    try {
        const { conversationId, userId } = req.params;
        const { role } = req.body;
        const isGlobalAdmin = isGlobalAdminUser(req.user);
        const result = await updateParticipantRole(conversationId, parseInt(userId, 10), role, req.user.id, isGlobalAdmin);
        return res.status(200).json({ success: true, result, message: `Role updated to ${role}` });
    } catch (err) {
        return res.status(400).json({ success: false, message: err.message });
    }
};

const updateChannelSettingsController = async (req, res) => {
    try {
        const { conversationId } = req.params;
        const isGlobalAdmin = isGlobalAdminUser(req.user);
        const channel = await updateChannelSettings(conversationId, req.user.id, isGlobalAdmin, req.body);

        const io = getIO();
        if (io) {
            await emitToConversationParticipants(conversationId, "channel_settings_updated", channel);
        }

        return res.status(200).json({ success: true, channel, message: "Channel settings updated" });
    } catch (err) {
        return res.status(400).json({ success: false, message: err.message });
    }
};

const updateConversationPreferencesController = async (req, res) => {
    try {
        const { conversationId } = req.params;
        const userId = req.user.id;
        const result = await updateConversationPreferences(conversationId, userId, req.body);
        return res.status(200).json({ success: true, result });
    } catch (err) {
        return res.status(400).json({ success: false, message: err.message });
    }
};

/**
 * Permission-enforced attachment preview / download endpoint
 */
const getAttachmentFileController = async (req, res) => {
    try {
        const { messageId } = req.params;
        const { mode = "preview" } = req.query;
        const userId = req.user.id;
        const companyId = req.user.company_id || 1;

        const info = await getAttachmentAccessInfo(parseInt(messageId, 10), userId, companyId);

        if (mode === "download" && !info.can_download_files) {
            return res.status(403).json({ success: false, message: "File download is restricted by workspace policy." });
        }

        const fileNameOnDisk = path.basename(info.file_url);
        const candidatePaths = [
            path.join(uploadConfig.privateChatDir, fileNameOnDisk),
            path.join(uploadConfig.uploadDir, fileNameOnDisk)
        ];
        const fullPath = candidatePaths.find((p) => fs.existsSync(p));
        if (!fullPath) {
            return res.status(404).json({ success: false, message: "Attachment file not found on server." });
        }

        res.setHeader("Cache-Control", "no-store, private");
        if (info.file_mime) {
            res.setHeader("Content-Type", info.file_mime);
        }

        const safeName = (info.file_name || fileNameOnDisk).replace(/["\r\n]/g, "");
        if (mode === "download") {
            res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
        } else {
            res.setHeader("Content-Disposition", `inline; filename="${safeName}"`);
        }

        return res.sendFile(fullPath);
    } catch (err) {
        const status = err.message.includes("Access denied") ? 403 : 404;
        return res.status(status).json({ success: false, message: err.message || "Unable to access attachment" });
    }
};

/**
 * Online Presence List (respects tenant presence_enabled setting)
 */
const getOnlineUsersController = async (req, res) => {
    try {
        const companyId = req.user.company_id || 1;
        const settings = await getChatSettings(companyId);
        if (!settings.presence_enabled) {
            return res.status(200).json({ success: true, presenceEnabled: false, userIds: [] });
        }
        return res.status(200).json({ success: true, presenceEnabled: true, userIds: getOnlineUserIds() });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to fetch online presence" });
    }
};

/**
 * Get Company Chat Settings
 */
const getSettings = async (req, res) => {
    try {
        const companyId = req.user.company_id || 1;
        const settings = await getChatSettings(companyId);
        return res.status(200).json({ success: true, settings });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to fetch chat settings" });
    }
};

/**
 * Update Company Chat Settings
 */
const updateSettings = async (req, res) => {
    try {
        const companyId = req.user.company_id || 1;
        const updated = await updateChatSettings(companyId, req.body);
        return res.status(200).json({ success: true, settings: updated, message: "Chat settings updated successfully" });
    } catch (err) {
        console.error("Update Chat Settings Error:", err);
        return res.status(500).json({ success: false, message: "Failed to update chat settings" });
    }
};

/**
 * Get User Type Permissions for Chat
 */
const getUserTypePermissions = async (req, res) => {
    try {
        const companyId = req.user.company_id || 1;
        const permissions = await getChatUserTypePermissions(companyId);
        return res.status(200).json({ success: true, permissions });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to fetch chat permissions" });
    }
};

/**
 * Save User Type Permissions for Chat
 */
const saveUserTypePermission = async (req, res) => {
    try {
        const companyId = req.user.company_id || 1;
        const { userTypeId } = req.params;
        const result = await saveChatUserTypePermission(companyId, parseInt(userTypeId, 10), req.body);
        return res.status(200).json({ success: true, result, message: "Permission saved" });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to save permission" });
    }
};

const getMyChatPermissionsController = async (req, res) => {
    try {
        const userId = req.user.id;
        const companyId = req.user.company_id || 1;
        const permissions = await getMyUserChatPermissions(userId, companyId);
        return res.status(200).json({ success: true, permissions });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to fetch user permissions" });
    }
};

/**
 * Toggle personal bookmark on a chat message
 */
const toggleBookmarkController = async (req, res) => {
    try {
        const messageId = parseInt(req.params.messageId, 10);
        const userId = req.user.id;
        const companyId = req.user.company_id || 1;
        const result = await toggleBookmarkMessage(messageId, userId, companyId);
        return res.status(200).json({ success: true, ...result });
    } catch (err) {
        return res.status(err.statusCode || 400).json({ success: false, message: err.message });
    }
};

/**
 * Get current user's bookmarked messages
 */
const getBookmarksController = async (req, res) => {
    try {
        const userId = req.user.id;
        const companyId = req.user.company_id || 1;
        const limit = req.query.limit ? parseInt(req.query.limit, 10) : 100;
        const bookmarks = await getUserBookmarkedMessages(userId, companyId, limit);
        return res.status(200).json({ success: true, bookmarks });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to fetch bookmarked messages" });
    }
};

/**
 * Search chat messages across authorized conversations
 */
const searchChatMessagesController = async (req, res) => {
    try {
        const userId = req.user.id;
        const companyId = req.user.company_id || 1;
        const q = (req.query.q || req.query.query || "").trim();
        const limit = req.query.limit ? parseInt(req.query.limit, 10) : 30;
        const messages = await searchChatMessages(userId, companyId, q, limit);
        return res.status(200).json({ success: true, query: q, messages });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to search chat messages" });
    }
};

const escapeCsvField = (val) => {
    const str = val === null || val === undefined ? "" : String(val);
    if (/[",\r\n]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
};

/**
 * Export conversation history as CSV or JSON (enforces allow_chat_export policy)
 */
const exportChatMessagesController = async (req, res) => {
    try {
        const conversationId = parseInt(req.params.conversationId, 10);
        const userId = req.user.id;
        const companyId = req.user.company_id || 1;
        const format = String(req.query.format || "json").toLowerCase();

        const data = await exportConversationMessages(conversationId, userId, companyId);

        if (format === "csv") {
            const headers = ["Message ID", "Timestamp", "Sender", "Username", "Type", "Message", "Attachment Name", "Pinned", "Announcement"];
            const rows = data.messages.map((m) => [
                m.id,
                m.created_at ? new Date(m.created_at).toISOString() : "",
                m.sender_name || "",
                m.sender_username || "",
                m.message_type || "TEXT",
                m.message_text || "",
                m.file_name || "",
                m.is_pinned ? "YES" : "NO",
                m.is_announcement ? "YES" : "NO"
            ].map(escapeCsvField).join(","));
            const csvBody = [headers.join(","), ...rows].join("\r\n");

            res.setHeader("Content-Type", "text/csv; charset=utf-8");
            res.setHeader("Content-Disposition", `attachment; filename="chat-export-${conversationId}.csv"`);
            return res.status(200).send(csvBody);
        }

        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="chat-export-${conversationId}.json"`);
        return res.status(200).json({ success: true, ...data });
    } catch (err) {
        return res.status(err.statusCode || 400).json({ success: false, message: err.message });
    }
};

module.exports = {
    getConversations,
    getMessages,
    postMessage,
    startDirectChat,
    createChannel,
    markRead,
    reactMessage,
    getAvailableUsers,
    getSettings,
    updateSettings,
    getUserTypePermissions,
    saveUserTypePermission,
    getAllUserPermissionsController,
    saveUserPermissionController,
    editMessageController,
    deleteMessageController,
    togglePinMessageController,
    acknowledgeAnnouncementController,
    getAnnouncementAcksController,
    reportChatMessageController,
    getChatReportsController,
    moderateChatReportController,
    getChannelParticipantsController,
    addChannelParticipantController,
    removeChannelParticipantController,
    updateParticipantRoleController,
    updateChannelSettingsController,
    updateConversationPreferencesController,
    getAttachmentFileController,
    getOnlineUsersController,
    getMyChatPermissionsController,
    toggleBookmarkController,
    getBookmarksController,
    searchChatMessagesController,
    exportChatMessagesController
};
