const express = require("express");
const router = express.Router();
const { verifyToken, verifyPermission } = require("../middleware/authMiddleware.js");
const uploadMiddleware = require("../middleware/uploadMiddleware.js");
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

// Configure Multer for private chat file attachments (staged in _tmp, persisted via storageService)
const upload = uploadMiddleware.createScopedMulter({
    scope: "chat_private",
    prefix: "chat",
    maxBytes: 100 * 1024 * 1024 // Global max limit validated per company policy in sendMessage
});

// All chat routes require token
router.use(verifyToken);

// Conversation management
router.get("/conversations", verifyPermission("chat", "read"), getConversations);
router.post("/direct", verifyPermission("chat", "write"), startDirectChat);
router.post("/channels", verifyPermission("chat", "write"), createChannel);
router.put("/conversations/:conversationId/settings", verifyPermission("chat", "write"), updateChannelSettingsController);
router.post("/conversations/:conversationId/preferences", verifyPermission("chat", "read"), updateConversationPreferencesController);

// Message handling & Bookmarks / Search / Export
router.get("/search", verifyPermission("chat", "read"), searchChatMessagesController);
router.get("/bookmarks", verifyPermission("chat", "read"), getBookmarksController);
router.post("/messages/:messageId/bookmark", verifyPermission("chat", "read"), toggleBookmarkController);
router.post("/messages/:messageId/forward", verifyPermission("chat", "write"), forwardMessageController);
router.get("/conversations/:conversationId/export", verifyPermission("chat", "read"), exportChatMessagesController);
router.get("/conversations/:conversationId/messages", verifyPermission("chat", "read"), getMessages);
router.post("/conversations/:conversationId/messages", verifyPermission("chat", "write"), upload.single("file"), postMessage);
router.post("/conversations/:conversationId/read", verifyPermission("chat", "read"), markRead);
router.post("/messages/:messageId/reaction", verifyPermission("chat", "write"), reactMessage);
router.put("/messages/:messageId", verifyPermission("chat", "write"), editMessageController);
router.delete("/messages/:messageId", verifyPermission("chat", "write"), deleteMessageController);
router.post("/messages/:messageId/pin", verifyPermission("chat", "write"), togglePinMessageController);
router.post("/messages/:messageId/acknowledge", verifyPermission("chat", "read"), acknowledgeAnnouncementController);
router.get("/messages/:messageId/acknowledgements", verifyPermission("chat", "read"), getAnnouncementAcksController);
router.post("/messages/:messageId/report", verifyPermission("chat", "read"), reportChatMessageController);

// Secure permission-checked attachment streaming
router.get("/attachments/:messageId", verifyPermission("chat", "read"), getAttachmentFileController);

// Channel participants management
router.get("/conversations/:conversationId/participants", verifyPermission("chat", "read"), getChannelParticipantsController);
router.post("/conversations/:conversationId/participants", verifyPermission("chat", "write"), addChannelParticipantController);
router.put("/conversations/:conversationId/participants/:userId/role", verifyPermission("chat", "write"), updateParticipantRoleController);
router.delete("/conversations/:conversationId/participants/:userId", verifyPermission("chat", "write"), removeChannelParticipantController);

// User Master Directory, Online Presence & My Effective Permissions for Chat
router.get("/users", verifyPermission("chat", "read"), getAvailableUsers);
router.get("/online-users", verifyPermission("chat", "read"), getOnlineUsersController);
router.get("/my-permissions", verifyPermission("chat", "read"), getMyChatPermissionsController);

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
