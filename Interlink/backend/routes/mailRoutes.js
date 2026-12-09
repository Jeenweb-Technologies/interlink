const express = require("express");
const mailController = require("../controllers/mailController.js");
const { verifyPermission } = require("../middleware/authMiddleware.js");

const router = express.Router();
const publicRouter = express.Router();

// Public OAuth callback & webhook endpoints (validated via signed state / handshake token)
publicRouter.get("/oauth/callback", mailController.handleOAuthCallback);
publicRouter.post("/webhooks/:provider", mailController.handleProviderWebhook);
publicRouter.get("/webhooks/:provider", mailController.handleProviderWebhook);

// Provider Catalog
router.get("/providers", verifyPermission("mail", "read"), mailController.getProviderCatalog);

// Mailbox Connections (MAIL-04)
router.get("/connections", verifyPermission("mail_connections", "read"), mailController.listConnections);
router.post("/connections/oauth/:provider/start", verifyPermission("mail_connections", "write"), mailController.startOAuthConnection);
router.post("/connections/imap", verifyPermission("mail_connections", "write"), mailController.createImapConnection);
router.post("/connections/:id/validate", verifyPermission("mail_connections", "update"), mailController.validateConnection);
router.post("/connections/:id/renew-token", verifyPermission("mail_connections", "update"), mailController.renewConnectionToken);
router.patch("/connections/:id", verifyPermission("mail_connections", "update"), mailController.updateConnectionSettings);
router.post("/connections/:id/sync", verifyPermission("mail", "read"), mailController.triggerConnectionSync);
router.delete("/connections/:id", verifyPermission("mail_connections", "update"), mailController.disconnectConnection);
router.put("/connections/:id/members", verifyPermission("mail_connections", "update"), mailController.updateConnectionMembers);

// Unified Mailbox, Messages, Detail & Compose (MAIL-01..03)
router.get("/folders", verifyPermission("mail", "read"), mailController.listFolders);
router.get("/messages", verifyPermission("mail", "read"), mailController.listMessages);
router.get("/messages/:connectionId/:messageId", verifyPermission("mail", "read"), mailController.getMessageDetail);
router.get("/attachments/:connectionId/:messageId/:attachmentId", verifyPermission("mail", "read"), mailController.downloadAttachment);
router.post("/messages/send", verifyPermission("mail", "write"), mailController.sendMessage);
router.post("/messages/drafts", verifyPermission("mail", "write"), mailController.saveDraft);
router.patch("/messages/:connectionId/:messageId/state", verifyPermission("mail", "update"), mailController.updateMessageState);

// User-confirmed Email-to-Task / Ticket / KB Actions
router.get("/messages/:connectionId/:messageId/kb-suggestions", verifyPermission("mail", "read"), mailController.getKbSuggestions);
router.post("/messages/:connectionId/:messageId/confirm-action", verifyPermission("mail", "write"), mailController.confirmEmailAction);

// Automation Rules & Automatic CC/BCC (MAIL-05)
router.get("/rules", verifyPermission("mail", "read"), mailController.listRules);
router.post("/rules", verifyPermission("mail_rules", "write"), mailController.createRule);
router.put("/rules/:id", verifyPermission("mail_rules", "update"), mailController.updateRule);
router.post("/rules/:id/approve", verifyPermission("mail_rules", "update"), mailController.approveRule);
router.delete("/rules/:id", verifyPermission("mail_rules", "delete"), mailController.deleteRule);
router.post("/rules/preview", verifyPermission("mail", "read"), mailController.previewCcBccRules);
router.get("/rules/executions", verifyPermission("mail_rules", "read"), mailController.listRuleExecutions);

// Auto-Reply Settings (MAIL-08)
router.get("/auto-reply/:connectionId", verifyPermission("mail_connections", "read"), mailController.getAutoReplyConfig);
router.put("/auto-reply/:connectionId", verifyPermission("mail_connections", "update"), mailController.saveAutoReplyConfig);

// Company Mail Directory (MAIL-06)
router.get("/directory", verifyPermission("mail_directory", "read"), mailController.getDirectory);
router.post("/directory", verifyPermission("mail_directory", "write"), mailController.createDirectoryEntry);
router.delete("/directory/:id", verifyPermission("mail_directory", "delete"), mailController.deleteDirectoryEntry);
router.post("/directory/sync", verifyPermission("mail_directory", "write"), mailController.syncDirectory);

// Mailbox Activity, Sync Health & Governance Policy (MAIL-07)
router.get("/activity", verifyPermission("mail", "read"), mailController.getActivityAndHealth);
router.get("/policy", verifyPermission("mail", "read"), mailController.getTenantPolicy);
router.put("/policy", verifyPermission("mail_audit", "update"), mailController.updateTenantPolicy);

module.exports = {
    mailRoutes: router,
    mailPublicRoutes: publicRouter
};
