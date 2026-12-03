const express = require("express");
const router = express.Router();
const { verifyToken, verifyAdmin } = require("../middleware/authMiddleware.js");
const ctrl = require("../controllers/workflowController.js");

// Require valid JWT across all workflow endpoints
router.use(verifyToken);

// Metadata & capabilities
router.get("/meta", ctrl.getWorkflowMeta);

// Workflow Templates (WF-04)
router.get("/templates", verifyAdmin, ctrl.listTemplates);
router.post("/templates/:id/clone", verifyAdmin, ctrl.cloneTemplate);

// Workflow Definitions & Immutable Versions (WF-02)
router.get("/definitions", verifyAdmin, ctrl.listDefinitions);
router.get("/definitions/:id", verifyAdmin, ctrl.getDefinitionDetail);
router.post("/definitions", verifyAdmin, ctrl.createDefinition);
router.patch("/definitions/:id", verifyAdmin, ctrl.updateDefinitionMeta);
router.post("/definitions/:id/versions", verifyAdmin, ctrl.createDraftVersionHandler);
router.put("/versions/:versionId", verifyAdmin, ctrl.updateDraftVersionHandler);
router.post("/versions/:versionId/publish", verifyAdmin, ctrl.publishVersionHandler);

// Central Approval Inbox & Request Detail (WF-01, WF-03)
router.get("/inbox", ctrl.getApprovalInbox);
router.get("/instances/:id", ctrl.getInstanceDetail);
router.post("/instances/start", ctrl.startWorkflowInstanceHandler);
router.post("/instances/:id/tasks/:taskId/approve", ctrl.approveTaskHandler);
router.post("/instances/:id/tasks/:taskId/reject", ctrl.rejectTaskHandler);
router.post("/instances/:id/tasks/:taskId/request-changes", ctrl.requestChangesTaskHandler);
router.post("/instances/:id/tasks/:taskId/reassign", ctrl.reassignTaskHandler);
router.post("/instances/:id/resubmit", ctrl.resubmitWorkflowHandler);

// Delegation Settings & Approval Limits (WF-05)
router.get("/delegations", ctrl.listDelegations);
router.post("/delegations", ctrl.createDelegation);
router.patch("/delegations/:id", ctrl.updateDelegation);
router.delete("/delegations/:id", ctrl.deleteDelegation);
router.get("/limits", verifyAdmin, ctrl.listApprovalLimits);
router.put("/limits", verifyAdmin, ctrl.upsertApprovalLimit);

// Workflow History & Reports (WF-06)
router.get("/history", verifyAdmin, ctrl.getWorkflowHistory);
router.get("/reports/summary", verifyAdmin, ctrl.getWorkflowReportsSummary);

module.exports = router;
