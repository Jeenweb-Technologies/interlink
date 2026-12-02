const express = require("express");
const router = express.Router();
const { verifyToken, verifyPermission, verifyAdmin } = require("../middleware/authMiddleware.js");
const { docUpload } = require("../middleware/docUploadMiddleware.js");
const {
    getRepositoryOverview,
    getSharedWithMeHandler,
    getTeamsHandler,
    createTeamHandler,
    browseSpaceHandler,
    createFolderHandler,
    renameFolderHandler,
    moveFolderHandler,
    deleteFolderHandler,
    uploadDocumentsBatchHandler,
    getDocumentDetailHandler,
    updateDocumentHandler,
    moveDocumentHandler,
    archiveDocumentHandler,
    trashDocumentHandler,
    restoreDocumentHandler,
    purgeDocumentHandler,
    searchDocumentsHandler,
    streamDocumentContentHandler,
    getStoragePoliciesHandler,
    upsertStoragePolicyHandler
} = require("../controllers/documentController.js");
const {
    getClassificationPoliciesHandler,
    updateClassificationPolicyHandler,
    getPrincipalDirectoryHandler,
    getDocumentPermissionsHandler,
    upsertDocumentPermissionHandler,
    revokeDocumentPermissionHandler,
    requestDocumentMfaHandler,
    verifyDocumentMfaHandler,
    getDocumentShareLinksHandler,
    createDocumentShareLinkHandler,
    revokeShareLinkHandler,
    accessSharedLinkHandler,
    submitAccessRequestHandler,
    listAccessRequestsHandler,
    decideAccessRequestHandler,
    listAccessReviewsHandler,
    createAccessReviewCampaignHandler,
    getAccessReviewItemsHandler,
    decideAccessReviewItemHandler
} = require("../controllers/docGovernanceController.js");
const {
    getWatermarkPolicyHandler,
    updateWatermarkPolicyHandler,
    createViewerSessionHandler,
    streamViewerPageHandler,
    viewerHeartbeatHandler,
    closeViewerSessionHandler,
    recordViewerTelemetryHandler
} = require("../controllers/docViewerController.js");
const {
    getDocumentVersionsHandler,
    uploadNewVersionHandler,
    compareDocumentVersionsHandler,
    restoreDocumentVersionHandler,
    getDocumentCommentsHandler,
    addDocumentCommentHandler,
    resolveDocumentCommentHandler,
    submitDocumentForApprovalHandler,
    listApprovalWorkflowsHandler,
    decideApprovalStepHandler,
    listRetentionPoliciesHandler,
    createRetentionPolicyHandler,
    assignDocumentRetentionHandler,
    getRetentionGovernanceDashboardHandler,
    createLegalHoldHandler,
    releaseLegalHoldHandler,
    triggerGovernanceSweepHandler
} = require("../controllers/docLifecycleController.js");
const {
    getDocAuditLogsHandler,
    getDlpDashboardHandler,
    updateDlpPolicyHandler,
    updateSecurityAlertStatusHandler,
    revokeUserDocSessionsHandler,
    syncMdmDeviceHandler,
    getDocumentReportHandler
} = require("../controllers/docAuditDlpController.js");

router.use(verifyToken);

// Repository overview, shared-with-me, search, directory & teams
router.get("/overview", verifyPermission("documents", "read"), getRepositoryOverview);
router.get("/shared-with-me", verifyPermission("documents", "read"), getSharedWithMeHandler);
router.get("/search", verifyPermission("documents", "read"), searchDocumentsHandler);
router.get("/principals", verifyPermission("documents", "read"), getPrincipalDirectoryHandler);
router.get("/teams", verifyPermission("documents", "read"), getTeamsHandler);
router.post("/teams", verifyPermission("documents", "write"), createTeamHandler);

// Storage quotas & Classification policies (DOC-07)
router.get("/policies/storage", verifyPermission("documents", "read"), getStoragePoliciesHandler);
router.put("/policies/storage", verifyAdmin, upsertStoragePolicyHandler);
router.get("/policies/classifications", verifyPermission("documents", "read"), getClassificationPoliciesHandler);
router.put("/policies/classifications/:levelKey", verifyPermission("document_policies", "update"), updateClassificationPolicyHandler);
router.get("/policies/watermark", verifyPermission("documents", "read"), getWatermarkPolicyHandler);
router.put("/policies/watermark", verifyPermission("document_policies", "update"), updateWatermarkPolicyHandler);

// Secure Viewer Tokenized Streaming & Anti-Exfiltration Telemetry (DOC-04)
router.get("/viewer/:sessionId/page/:pageNum", verifyPermission("documents", "read"), streamViewerPageHandler);
router.post("/viewer/:sessionId/heartbeat", verifyPermission("documents", "read"), viewerHeartbeatHandler);
router.post("/viewer/:sessionId/close", verifyPermission("documents", "read"), closeViewerSessionHandler);
router.post("/viewer/:sessionId/telemetry", verifyPermission("documents", "read"), recordViewerTelemetryHandler);

// Access Requests & Periodic Access Reviews (DOC-12)
router.get("/access-requests", verifyPermission("documents", "read"), listAccessRequestsHandler);
router.post("/access-requests/:reqId/decide", verifyPermission("documents", "read"), decideAccessRequestHandler);
router.get("/access-reviews", verifyPermission("document_policies", "read"), listAccessReviewsHandler);
router.post("/access-reviews", verifyPermission("document_policies", "write"), createAccessReviewCampaignHandler);
router.get("/access-reviews/:reviewId/items", verifyPermission("document_policies", "read"), getAccessReviewItemsHandler);
router.post("/access-reviews/items/:itemId/decide", verifyPermission("document_policies", "update"), decideAccessReviewItemHandler);

// Multi-Stage Document Approval Center (DOC-10)
router.get("/approvals", verifyPermission("documents", "read"), listApprovalWorkflowsHandler);
router.post("/approvals/:workflowId/decide", verifyPermission("documents", "read"), decideApprovalStepHandler);

// Retention, Expiry & Legal Holds (DOC-15)
router.get("/retention/dashboard", verifyPermission("document_retention", "read"), getRetentionGovernanceDashboardHandler);
router.get("/retention/policies", verifyPermission("documents", "read"), listRetentionPoliciesHandler);
router.post("/retention/policies", verifyPermission("document_retention", "write"), createRetentionPolicyHandler);
router.post("/retention/sweep", verifyPermission("document_retention", "update"), triggerGovernanceSweepHandler);
router.post("/legal-holds", verifyPermission("document_retention", "write"), createLegalHoldHandler);
router.post("/legal-holds/:holdId/release", verifyPermission("document_retention", "update"), releaseLegalHoldHandler);

// Enterprise Audit Center (DOC-13), DLP & Security Alerts (DOC-14), and Reports
router.get("/audit", verifyPermission("document_audit", "read"), getDocAuditLogsHandler);
router.get("/security/dlp", verifyPermission("document_audit", "read"), getDlpDashboardHandler);
router.put("/security/dlp/policies/:policyId", verifyPermission("document_audit", "update"), updateDlpPolicyHandler);
router.patch("/security/alerts/:alertId/status", verifyPermission("document_audit", "update"), updateSecurityAlertStatusHandler);
router.post("/security/users/:userId/revoke-sessions", verifyPermission("document_audit", "update"), revokeUserDocSessionsHandler);
router.post("/security/mdm/sync", verifyPermission("document_audit", "update"), syncMdmDeviceHandler);
router.get("/reports/:reportType", verifyPermission("document_audit", "read"), getDocumentReportHandler);

// Authenticated Share Link Resolution (DOC-11)
router.post("/shared/:token/access", verifyPermission("documents", "read"), accessSharedLinkHandler);

// Spaces & nested folders
router.get("/spaces/:spaceId/browse", verifyPermission("documents", "read"), browseSpaceHandler);
router.get("/browse", verifyPermission("documents", "read"), browseSpaceHandler);
router.post("/folders", verifyPermission("documents", "write"), createFolderHandler);
router.put("/folders/:folderId/rename", verifyPermission("documents", "update"), renameFolderHandler);
router.put("/folders/:folderId/move", verifyPermission("documents", "update"), moveFolderHandler);
router.delete("/folders/:folderId", verifyPermission("documents", "delete"), deleteFolderHandler);

// Bulk upload & document operations
router.post("/upload-batch", verifyPermission("documents", "write"), docUpload.array("files", 20), uploadDocumentsBatchHandler);

// Document-specific Permissions, MFA, Sharing & Access Requests
router.get("/:id/permissions", verifyPermission("documents", "read"), getDocumentPermissionsHandler);
router.post("/:id/permissions", verifyPermission("documents", "read"), upsertDocumentPermissionHandler);
router.delete("/:id/permissions/:permId", verifyPermission("documents", "read"), revokeDocumentPermissionHandler);

router.post("/:id/mfa/request", verifyPermission("documents", "read"), requestDocumentMfaHandler);
router.post("/:id/mfa/verify", verifyPermission("documents", "read"), verifyDocumentMfaHandler);

router.get("/:id/shares", verifyPermission("documents", "read"), getDocumentShareLinksHandler);
router.post("/:id/shares", verifyPermission("documents", "read"), createDocumentShareLinkHandler);
router.delete("/:id/shares/:linkId", verifyPermission("documents", "read"), revokeShareLinkHandler);

router.post("/:id/access-requests", verifyPermission("documents", "read"), submitAccessRequestHandler);
router.post("/:id/viewer-session", verifyPermission("documents", "read"), createViewerSessionHandler);

// Version History (DOC-09), Comments, Approvals & Retention Assignment
router.get("/:id/versions", verifyPermission("documents", "read"), getDocumentVersionsHandler);
router.post("/:id/versions", verifyPermission("documents", "write"), docUpload.single("file"), uploadNewVersionHandler);
router.get("/:id/versions/compare", verifyPermission("documents", "read"), compareDocumentVersionsHandler);
router.post("/:id/versions/:versionId/restore", verifyPermission("documents", "update"), restoreDocumentVersionHandler);

router.get("/:id/comments", verifyPermission("documents", "read"), getDocumentCommentsHandler);
router.post("/:id/comments", verifyPermission("documents", "read"), addDocumentCommentHandler);
router.patch("/comments/:commentId/resolve", verifyPermission("documents", "read"), resolveDocumentCommentHandler);

router.post("/:id/approvals/submit", verifyPermission("documents", "update"), submitDocumentForApprovalHandler);
router.put("/:id/retention", verifyPermission("documents", "update"), assignDocumentRetentionHandler);

// Document CRUD & content streaming / protected download
router.get("/:id", verifyPermission("documents", "read"), getDocumentDetailHandler);
router.put("/:id", verifyPermission("documents", "update"), updateDocumentHandler);
router.put("/:id/move", verifyPermission("documents", "update"), moveDocumentHandler);
router.post("/:id/archive", verifyPermission("documents", "update"), archiveDocumentHandler);
router.delete("/:id", verifyPermission("documents", "delete"), trashDocumentHandler);
router.post("/:id/restore", verifyPermission("documents", "update"), restoreDocumentHandler);
router.delete("/:id/purge", verifyPermission("documents", "delete"), purgeDocumentHandler);
router.get("/:id/stream", verifyPermission("documents", "read"), streamDocumentContentHandler);
router.get("/:id/download", verifyPermission("documents", "read"), (req, res, next) => {
    req.query.mode = "download";
    next();
}, streamDocumentContentHandler);

module.exports = router;
