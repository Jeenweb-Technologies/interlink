const express = require("express");
const router = express.Router();
const { verifyToken, verifyPermission } = require("../middleware/authMiddleware.js");
const upload = require("../middleware/uploadMiddleware.js");
const expenseController = require("../controllers/expenseController.js");

router.use(verifyToken);

// Metadata & Allowances
router.get("/metadata", expenseController.getExpenseMetadata);
router.get("/my-allowances", expenseController.getMyAllowances);

// Receipts (Upload & Duplicate Hash Check)
router.post("/receipts/upload", verifyPermission("expenses", "write"), upload.single("receipt"), expenseController.uploadReceipt);
router.delete("/receipts/:id", verifyPermission("expenses", "write"), expenseController.deleteReceipt);

// Approval Queue
router.get("/approvals/queue", expenseController.getApprovalQueue);

// Finance Review, Reimbursements & Accounting Exports
router.get("/finance/queue", expenseController.getFinanceQueue);
router.post("/finance/:id/verify", expenseController.financeVerifyAndApprove);
router.get("/finance/export", expenseController.exportForFinance);

router.get("/reimbursements", expenseController.getReimbursements);
router.post("/reimbursements/batches", expenseController.createReimbursementBatch);
router.post("/reimbursements/batches/:batchId/mark-paid", expenseController.markBatchPaid);
router.post("/reimbursements/:id/mark-paid", expenseController.markClaimPaid);

// Settings (Allowance Policies, Categories, Approval Rules, FX Rates)
router.get("/settings/bundle", expenseController.getSettingsBundle);
router.put("/settings/general", expenseController.updateGeneralSettings);
router.post("/settings/categories", expenseController.saveCategory);
router.delete("/settings/categories/:id", expenseController.deleteCategory);
router.post("/settings/policies", expenseController.saveAllowancePolicy);
router.delete("/settings/policies/:id", expenseController.deleteAllowancePolicy);
router.post("/settings/approval-rules", expenseController.saveApprovalRule);
router.delete("/settings/approval-rules/:id", expenseController.deleteApprovalRule);
router.post("/settings/fx-rates", expenseController.saveFxRate);
router.delete("/settings/fx-rates/:id", expenseController.deleteFxRate);

// Reports
router.get("/reports/summary", expenseController.getExpenseReportsSummary);

// Claims CRUD & Workflow Transitions
router.get("/claims", expenseController.listClaims);
router.post("/claims", verifyPermission("expenses", "write"), expenseController.createClaim);
router.get("/claims/:id", expenseController.getClaimById);
router.put("/claims/:id", verifyPermission("expenses", "update"), expenseController.updateClaim);
router.delete("/claims/:id", verifyPermission("expenses", "delete"), expenseController.cancelOrDeleteClaim);

router.post("/claims/:id/submit", verifyPermission("expenses", "write"), expenseController.submitClaim);
router.post("/claims/:id/clarify-reply", verifyPermission("expenses", "write"), expenseController.replyClarification);
router.post("/claims/:id/approve", expenseController.approveClaimStep);
router.post("/claims/:id/reject", expenseController.rejectClaimStep);
router.post("/claims/:id/request-clarification", expenseController.requestClarification);

module.exports = router;
