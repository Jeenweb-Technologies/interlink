const express = require("express");
const router = express.Router();
const path = require("path");
const multer = require("multer");
const { verifyToken, verifyPermission } = require("../middleware/authMiddleware.js");
const uploadConfig = require("../config/uploadConfig.js");
const {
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
    getAllDepartmentPermissionsController,
    saveDepartmentPermissionController,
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
    forwardMessageController,
    searchChatMessagesController,
    exportChatMessagesController
} = require("../controllers/chatController.js");

// Configure Multer for private chat file attachments (served exclusively via permission-checked route)
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadConfig.privateChatDir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
        cb(null, "chat-" + uniqueSuffix + path.extname(file.originalname));
    }
});
const upload = multer({
    storage,
    limits: { fileSize: 100 * 1024 * 1024 } // Global max limit validated per company policy in sendMessage
});

// All chat routes require token
router.use(verifyToken);

// Conversation management
router.get("/conversations", getConversations);
router.post("/direct", startDirectChat);
router.post("/channels", createChannel);
router.put("/conversations/:conversationId/settings", updateChannelSettingsController);
router.post("/conversations/:conversationId/preferences", updateConversationPreferencesController);

// Message handling & Bookmarks / Search / Export
router.get("/search", searchChatMessagesController);
router.get("/bookmarks", getBookmarksController);
router.post("/messages/:messageId/bookmark", toggleBookmarkController);
router.post("/messages/:messageId/forward", forwardMessageController);
router.get("/conversations/:conversationId/export", exportChatMessagesController);
router.get("/conversations/:conversationId/messages", getMessages);
router.post("/conversations/:conversationId/messages", upload.single("file"), postMessage);
router.post("/conversations/:conversationId/read", markRead);
router.post("/messages/:messageId/reaction", reactMessage);
router.put("/messages/:messageId", editMessageController);
router.delete("/messages/:messageId", deleteMessageController);
router.post("/messages/:messageId/pin", togglePinMessageController);
router.post("/messages/:messageId/acknowledge", acknowledgeAnnouncementController);
router.get("/messages/:messageId/acknowledgements", getAnnouncementAcksController);
router.post("/messages/:messageId/report", reportChatMessageController);

// Secure permission-checked attachment streaming
router.get("/attachments/:messageId", getAttachmentFileController);

// Channel participants management
router.get("/conversations/:conversationId/participants", getChannelParticipantsController);
router.post("/conversations/:conversationId/participants", addChannelParticipantController);
router.put("/conversations/:conversationId/participants/:userId/role", updateParticipantRoleController);
router.delete("/conversations/:conversationId/participants/:userId", removeChannelParticipantController);

// User Master Directory, Online Presence & My Effective Permissions for Chat
router.get("/users", getAvailableUsers);
router.get("/online-users", getOnlineUsersController);
router.get("/my-permissions", getMyChatPermissionsController);

// Chat Settings Master (Company Governance & Moderation - Protected by chat_settings_master permission)
router.get("/settings", verifyPermission("chat_settings_master", "read"), getSettings);
router.put("/settings", verifyPermission("chat_settings_master", "update"), updateSettings);
router.get("/permissions", verifyPermission("chat_settings_master", "read"), getUserTypePermissions);
router.put("/permissions/:userTypeId", verifyPermission("chat_settings_master", "update"), saveUserTypePermission);
router.get("/reports", verifyPermission("chat_settings_master", "read"), getChatReportsController);
router.put("/reports/:reportId", verifyPermission("chat_settings_master", "update"), moderateChatReportController);

// User Chat Scope & Department Cross-Communication Permissions
router.get("/user-permissions", verifyPermission("chat_settings_master", "read"), getAllUserPermissionsController);
router.put("/user-permissions/:userId", verifyPermission("chat_settings_master", "update"), saveUserPermissionController);

// Department-Level Chat Rules (Within-Dept Chat + Cross-Dept Matrix + Capability Overrides)
router.get("/department-permissions", verifyPermission("chat_settings_master", "read"), getAllDepartmentPermissionsController);
router.put("/department-permissions/:departmentId", verifyPermission("chat_settings_master", "update"), saveDepartmentPermissionController);

module.exports = router;
