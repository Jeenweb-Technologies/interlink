const {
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
    mirrorAnnouncementToChat,
    mapAnnouncementPriorityToChat
} = require("../models/announcementModel.js");
const db = require("../config/db.js");
const { getIO } = require("../socket.js");
const { sendChatMessagePush } = require("../services/pushNotificationService.js");
const { persistUploadedFiles } = require("../middleware/uploadMiddleware.js");

const checkIsAdminOrManager = (user) => {
    if (!user) return false;
    const role = (user.role || "").toLowerCase();
    return role === "admin" || role === "super_admin" || role === "super admin" || role === "developer";
};

// ─── GET ANNOUNCEMENTS FEED ──────────────────────────────────────────────────
const getFeed = async (req, res) => {
    try {
        const userId = req.user.id;
        const companyId = req.user.company_id || 1;
        const isSuperOrAdmin = checkIsAdminOrManager(req.user);

        const announcements = await getAnnouncementsFeed(userId, companyId, isSuperOrAdmin, req.query);

        return res.status(200).json({
            success: true,
            announcements
        });
    } catch (error) {
        console.error("getFeed Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch announcements feed",
            error: error.message
        });
    }
};

// ─── GET SUMMARY STATS ───────────────────────────────────────────────────────
const getStats = async (req, res) => {
    try {
        const userId = req.user.id;
        const companyId = req.user.company_id || 1;
        const isSuperOrAdmin = checkIsAdminOrManager(req.user);

        const stats = await getAnnouncementStats(userId, companyId, isSuperOrAdmin);

        return res.status(200).json({
            success: true,
            stats
        });
    } catch (error) {
        console.error("getStats Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch announcement statistics",
            error: error.message
        });
    }
};

// ─── GET SINGLE ANNOUNCEMENT ─────────────────────────────────────────────────
const getAnnouncement = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.id;
        const userAgent = req.headers["user-agent"] ? req.headers["user-agent"].substring(0, 250) : "Browser";

        // Auto-record view upon fetching details BEFORE returning record so viewed_by_me is accurate
        await recordAnnouncementView(id, userId, userAgent);

        const announcement = await getAnnouncementById(id, userId);
        if (!announcement) {
            return res.status(404).json({
                success: false,
                message: "Announcement not found"
            });
        }

        return res.status(200).json({
            success: true,
            announcement
        });
    } catch (error) {
        console.error("getAnnouncement Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch announcement details",
            error: error.message
        });
    }
};

// ─── CREATE ANNOUNCEMENT ─────────────────────────────────────────────────────
const create = async (req, res) => {
    try {
        const userId = req.user.id;
        const companyId = req.user.company_id || 1;
        const orgId = req.user.organization_id || 1;
        const isSuperOrAdmin = checkIsAdminOrManager(req.user);

        const {
            title,
            content,
            summary,
            category = "general",
            priority = "normal",
            status = "published",
            target_type = "company",
            target_ids,
            is_pinned,
            requires_acknowledgement,
            acknowledgement_prompt,
            allow_comments,
            publish_at,
            expires_at
        } = req.body;

        if (!title || !title.trim() || !content || !content.trim()) {
            return res.status(400).json({
                success: false,
                message: "Title and content are required."
            });
        }

        // Parse target_ids if sent as JSON string (from multipart form data)
        let parsedTargetIds = [];
        if (target_ids) {
            if (typeof target_ids === "string") {
                try {
                    parsedTargetIds = JSON.parse(target_ids);
                } catch (_) {
                    parsedTargetIds = target_ids.split(",").map(Number).filter(Boolean);
                }
            } else if (Array.isArray(target_ids)) {
                parsedTargetIds = target_ids;
            }
        }

        // Process attachments (files uploaded via multer or existing attachments)
        let attachments = [];
        if (req.body.attachments) {
            if (typeof req.body.attachments === "string") {
                try {
                    attachments = JSON.parse(req.body.attachments);
                } catch (_) {
                    attachments = [];
                }
            } else if (Array.isArray(req.body.attachments)) {
                attachments = req.body.attachments;
            }
        }

        if (req.files && Array.isArray(req.files) && req.files.length > 0) {
            await persistUploadedFiles(req, req.files, "public");
            req.files.forEach(file => {
                attachments.push({
                    name: file.originalname,
                    filename: file.filename,
                    url: `/uploads/${file.filename}`,
                    size: file.size,
                    type: file.mimetype
                });
            });
        }

        const newAnnouncement = await createAnnouncement({
            organization_id: orgId,
            company_id: companyId,
            created_by: userId,
            title: title.trim(),
            content,
            summary: summary ? summary.trim() : null,
            category,
            priority,
            status,
            target_type,
            target_ids: parsedTargetIds,
            is_pinned: String(is_pinned) === "true" || is_pinned === true,
            requires_acknowledgement: String(requires_acknowledgement) === "true" || requires_acknowledgement === true,
            acknowledgement_prompt: acknowledgement_prompt || "I acknowledge that I have read and understood this announcement",
            allow_comments: allow_comments === undefined ? true : (String(allow_comments) === "true" || allow_comments === true),
            publish_at: publish_at || new Date(),
            expires_at: expires_at || null,
            attachments
        });

        // Mirror company/department announcements to Chat's Broadcast channel
        const mirroredChat = await mirrorAnnouncementToChat(newAnnouncement);

        // Broadcast real-time announcement via Socket.IO
        const io = getIO();
        if (io) {
            io.emit("announcement_created", {
                announcement: newAnnouncement,
                company_id: companyId
            });
            if (mirroredChat?.conversationId) {
                const isScheduledFuture = publish_at && new Date(publish_at).getTime() > Date.now();
                if (!isScheduledFuture) {
                    io.to(`conv_${mirroredChat.conversationId}`).emit("new_message", {
                        id: mirroredChat.messageId,
                        conversation_id: mirroredChat.conversationId,
                        sender_id: userId,
                        sender_name: req.user?.name || "Admin",
                        sender_role: req.user?.role || "admin",
                        message_text: newAnnouncement.content,
                        message_type: "TEXT",
                        is_pinned: Boolean(newAnnouncement.is_pinned),
                        is_announcement: true,
                        announcement_title: newAnnouncement.title,
                        announcement_priority: mapAnnouncementPriorityToChat(newAnnouncement.priority, newAnnouncement.category),
                        publish_at: newAnnouncement.publish_at,
                        announcement_expiry: newAnnouncement.expires_at,
                        created_at: newAnnouncement.created_at || new Date().toISOString()
                    });
                    sendChatMessagePush({
                        conversationId: mirroredChat.conversationId,
                        messageId: mirroredChat.messageId,
                        senderId: userId,
                        senderName: req.user?.name || "Admin",
                        messageText: newAnnouncement.content,
                        messageType: "TEXT",
                        isAnnouncement: true,
                        announcementTitle: newAnnouncement.title
                    }).catch(() => {});
                }
            }
        }

        return res.status(201).json({
            success: true,
            message: "Announcement created successfully",
            announcement: newAnnouncement
        });
    } catch (error) {
        console.error("create Announcement Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to create announcement",
            error: error.message
        });
    }
};

// ─── UPDATE ANNOUNCEMENT ─────────────────────────────────────────────────────
const update = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.id;
        const isSuperOrAdmin = checkIsAdminOrManager(req.user);

        const existing = await getAnnouncementById(id, userId);
        if (!existing) {
            return res.status(404).json({
                success: false,
                message: "Announcement not found"
            });
        }

        // Creator or Admin can update
        if (!isSuperOrAdmin && existing.created_by !== userId) {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to edit this announcement."
            });
        }

        const updateData = { ...req.body };

        // Parse target_ids if sent as JSON string
        if (updateData.target_ids && typeof updateData.target_ids === "string") {
            try {
                updateData.target_ids = JSON.parse(updateData.target_ids);
            } catch (_) {
                updateData.target_ids = updateData.target_ids.split(",").map(Number).filter(Boolean);
            }
        }

        // Handle attachments update
        let attachments = existing.attachments || [];
        if (updateData.attachments) {
            if (typeof updateData.attachments === "string") {
                try {
                    attachments = JSON.parse(updateData.attachments);
                } catch (_) {}
            } else if (Array.isArray(updateData.attachments)) {
                attachments = updateData.attachments;
            }
        }

        if (req.files && Array.isArray(req.files) && req.files.length > 0) {
            await persistUploadedFiles(req, req.files, "public");
            req.files.forEach(file => {
                attachments.push({
                    name: file.originalname,
                    filename: file.filename,
                    url: `/uploads/${file.filename}`,
                    size: file.size,
                    type: file.mimetype
                });
            });
        }
        updateData.attachments = attachments;

        if (updateData.is_pinned !== undefined) {
            updateData.is_pinned = String(updateData.is_pinned) === "true" || updateData.is_pinned === true;
        }
        if (updateData.requires_acknowledgement !== undefined) {
            updateData.requires_acknowledgement = String(updateData.requires_acknowledgement) === "true" || updateData.requires_acknowledgement === true;
        }
        if (updateData.allow_comments !== undefined) {
            updateData.allow_comments = String(updateData.allow_comments) === "true" || updateData.allow_comments === true;
        }

        if (updateData.publish_at !== undefined) {
            updateData.publish_at = updateData.publish_at || null;
        }
        if (updateData.expires_at !== undefined) {
            updateData.expires_at = updateData.expires_at || null;
        }

        const updated = await updateAnnouncement(id, updateData);

        if (updated?.chat_message_id) {
            try {
                const chatPriority = mapAnnouncementPriorityToChat(updated.priority, updated.category);
                await db.execute(
                    `UPDATE chat_messages
                     SET announcement_title = ?, message_text = ?, announcement_priority = ?, is_pinned = ?, is_edited = TRUE, edited_at = NOW()
                     WHERE id = ? AND is_deleted = FALSE`,
                    [
                        String(updated.title || "").slice(0, 200),
                        updated.content || updated.title,
                        chatPriority,
                        updated.is_pinned ? 1 : 0,
                        updated.chat_message_id
                    ]
                );
            } catch (_) {}
        }

        const io = getIO();
        if (io) {
            io.emit("announcement_updated", {
                announcement: updated,
                company_id: updated.company_id
            });
        }

        return res.status(200).json({
            success: true,
            message: "Announcement updated successfully",
            announcement: updated
        });
    } catch (error) {
        console.error("update Announcement Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to update announcement",
            error: error.message
        });
    }
};

// ─── DELETE ANNOUNCEMENT ─────────────────────────────────────────────────────
const remove = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.id;
        const isSuperOrAdmin = checkIsAdminOrManager(req.user);

        const existing = await getAnnouncementById(id, userId);
        if (!existing) {
            return res.status(404).json({
                success: false,
                message: "Announcement not found"
            });
        }

        if (!isSuperOrAdmin && existing.created_by !== userId) {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to delete this announcement."
            });
        }

        await deleteAnnouncement(id);

        const io = getIO();
        if (existing.chat_message_id) {
            try {
                if (existing.source === "chat") {
                    await db.execute(
                        "UPDATE chat_messages SET synced_announcement_id = -1 WHERE id = ?",
                        [existing.chat_message_id]
                    );
                } else {
                    const [chatRows] = await db.execute(
                        "SELECT conversation_id FROM chat_messages WHERE id = ? LIMIT 1",
                        [existing.chat_message_id]
                    );
                    await db.execute(
                        "UPDATE chat_messages SET is_deleted = TRUE, deleted_at = NOW() WHERE id = ?",
                        [existing.chat_message_id]
                    );
                    if (io && chatRows[0]?.conversation_id) {
                        io.to(`conv_${chatRows[0].conversation_id}`).emit("message_deleted", {
                            messageId: Number(existing.chat_message_id),
                            conversationId: chatRows[0].conversation_id,
                            isDeleted: true
                        });
                    }
                }
            } catch (_) {}
        }

        if (io) {
            io.emit("announcement_deleted", {
                id: Number(id),
                company_id: existing.company_id
            });
        }

        return res.status(200).json({
            success: true,
            message: "Announcement deleted successfully"
        });
    } catch (error) {
        console.error("remove Announcement Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to delete announcement",
            error: error.message
        });
    }
};

// ─── TOGGLE PIN ──────────────────────────────────────────────────────────────
const togglePin = async (req, res) => {
    try {
        const { id } = req.params;
        const { is_pinned } = req.body;
        const isSuperOrAdmin = checkIsAdminOrManager(req.user);

        if (!isSuperOrAdmin) {
            return res.status(403).json({
                success: false,
                message: "Only administrators can pin or unpin announcements."
            });
        }

        const updated = await togglePinAnnouncement(id, is_pinned);

        if (updated?.chat_message_id) {
            try {
                await db.execute("UPDATE chat_messages SET is_pinned = ? WHERE id = ?", [
                    updated.is_pinned ? 1 : 0,
                    updated.chat_message_id
                ]);
            } catch (_) {}
        }

        const io = getIO();
        if (io) {
            io.emit("announcement_updated", {
                announcement: updated,
                company_id: updated.company_id
            });
        }

        return res.status(200).json({
            success: true,
            message: updated.is_pinned ? "Announcement pinned to top" : "Announcement unpinned",
            announcement: updated
        });
    } catch (error) {
        console.error("togglePin Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to toggle pin status",
            error: error.message
        });
    }
};

// ─── TOGGLE ARCHIVE ──────────────────────────────────────────────────────────
const toggleArchive = async (req, res) => {
    try {
        const { id } = req.params;
        const { is_archived } = req.body;
        const userId = req.user.id;
        const isSuperOrAdmin = checkIsAdminOrManager(req.user);

        const existing = await getAnnouncementById(id, userId);
        if (!existing) {
            return res.status(404).json({
                success: false,
                message: "Announcement not found"
            });
        }

        if (!isSuperOrAdmin && existing.created_by !== userId) {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to archive/restore this announcement."
            });
        }

        const updated = await toggleArchiveAnnouncement(id, is_archived, userId);

        const io = getIO();
        if (io) {
            io.emit("announcement_updated", {
                announcement: updated,
                company_id: updated.company_id
            });
        }

        return res.status(200).json({
            success: true,
            message: updated.is_archived ? "Announcement archived" : "Announcement restored to feed",
            announcement: updated
        });
    } catch (error) {
        console.error("toggleArchive Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to toggle archive status",
            error: error.message
        });
    }
};

// ─── RECORD VIEW (DELIVERY TRACKING) ─────────────────────────────────────────
const recordView = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.id;
        const userAgent = req.headers["user-agent"] ? req.headers["user-agent"].substring(0, 250) : "Browser";

        const viewResult = await recordAnnouncementView(id, userId, userAgent);

        const io = getIO();
        if (io) {
            io.emit("announcement_viewed", {
                announcementId: Number(id),
                userId,
                viewsCount: viewResult.views_count
            });
        }

        return res.status(200).json({
            success: true,
            message: "View recorded",
            views_count: viewResult.views_count
        });
    } catch (error) {
        console.error("recordView Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to record view",
            error: error.message
        });
    }
};

// ─── RECORD BATCH VIEWS (DELIVERY TRACKING) ──────────────────────────────────
const recordBatchViews = async (req, res) => {
    try {
        const { ids } = req.body;
        const userId = req.user.id;
        const userAgent = req.headers["user-agent"] ? req.headers["user-agent"].substring(0, 250) : "Browser";

        const result = await recordBatchAnnouncementViews(ids, userId, userAgent);

        const io = getIO();
        if (io && Array.isArray(ids)) {
            ids.forEach(id => {
                io.emit("announcement_viewed", {
                    announcementId: Number(id),
                    userId
                });
            });
        }

        return res.status(200).json({
            success: true,
            message: `${result.count} view(s) recorded`,
            count: result.count
        });
    } catch (error) {
        console.error("recordBatchViews Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to record batch views",
            error: error.message
        });
    }
};

// ─── RECORD ACKNOWLEDGEMENT ──────────────────────────────────────────────────
const acknowledge = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.id;
        const { note } = req.body;

        const announcement = await getAnnouncementById(id, userId);
        if (!announcement) {
            return res.status(404).json({
                success: false,
                message: "Announcement not found"
            });
        }

        if (!announcement.requires_acknowledgement) {
            return res.status(400).json({
                success: false,
                message: "This announcement does not require acknowledgement."
            });
        }

        if (Number(announcement.created_by) === Number(userId)) {
            return res.status(400).json({
                success: false,
                message: "As the creator of this announcement, you do not need to acknowledge it."
            });
        }

        await recordAnnouncementAcknowledgement(id, userId, note);

        // Also ensure a view record exists
        await recordAnnouncementView(id, userId, req.headers["user-agent"] || "Browser");

        const io = getIO();
        if (io) {
            io.emit("announcement_acknowledged", {
                announcementId: Number(id),
                userId,
                userName: req.user.name,
                acknowledgedAt: new Date().toISOString()
            });
        }

        return res.status(200).json({
            success: true,
            message: "Announcement acknowledged successfully"
        });
    } catch (error) {
        console.error("acknowledge Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to acknowledge announcement",
            error: error.message
        });
    }
};

// ─── ACKNOWLEDGEMENT REPORT ──────────────────────────────────────────────────
const getAcknowledgementReport = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.id;
        const isSuperOrAdmin = checkIsAdminOrManager(req.user);

        const announcement = await getAnnouncementById(id, userId);
        if (!announcement) {
            return res.status(404).json({
                success: false,
                message: "Announcement not found"
            });
        }

        // Creator or Admin can view report
        if (!isSuperOrAdmin && announcement.created_by !== userId) {
            return res.status(403).json({
                success: false,
                message: "Only the announcement author or administrators can access the acknowledgement report."
            });
        }

        const report = await getAnnouncementAcknowledgementReport(id);

        return res.status(200).json({
            success: true,
            report
        });
    } catch (error) {
        console.error("getAcknowledgementReport Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to generate acknowledgement report",
            error: error.message
        });
    }
};

// ─── COMMENTS & QUESTIONS ────────────────────────────────────────────────────
const getComments = async (req, res) => {
    try {
        const { id } = req.params;
        const comments = await getAnnouncementComments(id);
        return res.status(200).json({
            success: true,
            comments
        });
    } catch (error) {
        console.error("getComments Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch comments",
            error: error.message
        });
    }
};

const addComment = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.id;
        const { comment_text, parent_comment_id } = req.body;

        if (!comment_text || !comment_text.trim()) {
            return res.status(400).json({
                success: false,
                message: "Comment text cannot be empty."
            });
        }

        const announcement = await getAnnouncementById(id, userId);
        if (!announcement) {
            return res.status(404).json({
                success: false,
                message: "Announcement not found"
            });
        }

        if (!announcement.allow_comments) {
            return res.status(403).json({
                success: false,
                message: "Comments are disabled for this announcement."
            });
        }

        const comment = await createAnnouncementComment(
            id,
            userId,
            comment_text,
            parent_comment_id
        );

        const io = getIO();
        if (io) {
            io.emit("announcement_comment_added", {
                announcementId: Number(id),
                comment
            });
        }

        return res.status(201).json({
            success: true,
            comment
        });
    } catch (error) {
        console.error("addComment Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to add comment",
            error: error.message
        });
    }
};

const removeComment = async (req, res) => {
    try {
        const { commentId } = req.params;
        const userId = req.user.id;
        const isSuperOrAdmin = checkIsAdminOrManager(req.user);

        const deleted = await deleteAnnouncementComment(commentId, userId, isSuperOrAdmin);
        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: "Comment not found or unauthorized to delete"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Comment deleted successfully"
        });
    } catch (error) {
        console.error("removeComment Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to delete comment",
            error: error.message
        });
    }
};

// ─── AUDIENCE TARGETS METADATA ───────────────────────────────────────────────
const getAudienceMetadata = async (req, res) => {
    try {
        const companyId = req.user.company_id || 1;
        const targets = await getAudienceTargets(companyId);
        return res.status(200).json({
            success: true,
            targets
        });
    } catch (error) {
        console.error("getAudienceMetadata Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch audience targets",
            error: error.message
        });
    }
};

module.exports = {
    getFeed,
    getStats,
    getAnnouncement,
    create,
    update,
    remove,
    togglePin,
    toggleArchive,
    recordView,
    recordBatchViews,
    acknowledge,
    getAcknowledgementReport,
    getComments,
    addComment,
    removeComment,
    getAudienceMetadata
};
