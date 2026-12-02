const express = require("express");
const router = express.Router();
const ticketController = require("../controllers/ticketController.js");
const { verifyToken } = require("../middleware/authMiddleware.js");
const upload = require("../middleware/uploadMiddleware.js");

router.use(verifyToken);

// Metadata, Queues Summary, Reports & KB Suggestions (must precede /:id)
router.get("/metadata", ticketController.getTicketMetadata);
router.get("/queues/summary", ticketController.getTicketQueueSummary);
router.get("/reports", ticketController.getTicketReports);
router.get("/kb-suggestions", ticketController.getTicketKbSuggestions);
router.post("/deflection-event", ticketController.recordKbDeflection);

// Admin Settings: Categories, Queues, SLA Policies, Assignment Rules
router.post("/admin/categories", ticketController.saveCategory);
router.put("/admin/categories/:id", ticketController.saveCategory);
router.delete("/admin/categories/:id", ticketController.deleteCategory);

router.post("/admin/queues", ticketController.saveQueue);
router.put("/admin/queues/:id", ticketController.saveQueue);
router.delete("/admin/queues/:id", ticketController.deleteQueue);

router.post("/admin/sla-policies", ticketController.saveSlaPolicy);
router.put("/admin/sla-policies/:id", ticketController.saveSlaPolicy);
router.delete("/admin/sla-policies/:id", ticketController.deleteSlaPolicy);

router.post("/admin/rules", ticketController.saveAssignmentRule);
router.put("/admin/rules/:id", ticketController.saveAssignmentRule);
router.delete("/admin/rules/:id", ticketController.deleteAssignmentRule);

// Base Ticket CRUD
router.get("/", ticketController.getTickets);
router.post("/", upload.array("attachments", 10), ticketController.createTicket);
router.get("/:id", ticketController.getTicketById);
router.put("/:id", ticketController.updateTicket);
router.delete("/:id", ticketController.deleteTicket);

// Comments & Attachments
router.post("/:id/comments", upload.array("attachments", 10), ticketController.addTicketComment);
router.post("/:id/attachments", upload.array("attachments", 10), ticketController.uploadTicketAttachments);
router.delete("/:id/attachments/:attachmentId", ticketController.deleteTicketAttachment);

// Lifecycle Actions: Escalate, Merge, Duplicate, Reopen
router.post("/:id/escalate", ticketController.escalateTicket);
router.post("/:id/merge", ticketController.mergeTicket);
router.post("/:id/duplicate", ticketController.markDuplicateTicket);
router.post("/:id/reopen", ticketController.reopenTicket);

// KB & Task/Project Linking
router.post("/:id/kb-links", ticketController.linkKbArticle);
router.delete("/:id/kb-links/:articleId", ticketController.unlinkKbArticle);
router.post("/:id/tasks", ticketController.createOrLinkTask);
router.delete("/:id/tasks/:taskId", ticketController.unlinkTask);

module.exports = router;
