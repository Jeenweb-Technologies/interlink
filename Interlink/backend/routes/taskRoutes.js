const express = require("express");
const router = express.Router();
const taskController = require("../controllers/taskController.js");
const { verifyToken, verifyPermission } = require("../middleware/authMiddleware.js");

// Apply verifyToken to all task routes
router.use(verifyToken);

// Dynamic permission check for bulk operations (delete requires 'delete', others require 'update')
const verifyBulkTaskPermission = (req, res, next) => {
    const action = req.body?.action === "delete" ? "delete" : "update";
    return verifyPermission("tasks", action)(req, res, next);
};

// Special endpoints (must be defined before /:id)
router.get("/dashboard", verifyPermission("tasks", "read"), taskController.getDashboardMetrics);
router.get("/metadata", verifyPermission("tasks", "read"), taskController.getTaskMetadata);
router.get("/saved-views", verifyPermission("tasks", "read"), taskController.getSavedViews);
router.post("/saved-views", verifyPermission("tasks", "write"), taskController.createSavedView);
router.get("/templates", verifyPermission("tasks", "read"), taskController.getTemplates);
router.post("/templates", verifyPermission("tasks", "write"), taskController.createTemplate);
router.post("/bulk", verifyBulkTaskPermission, taskController.bulkUpdateTasks);
router.post("/dependencies", verifyPermission("tasks", "update"), taskController.addDependency);
router.delete("/dependencies/:id", verifyPermission("tasks", "update"), taskController.deleteDependency);
router.get("/time/active", verifyPermission("tasks", "read"), taskController.getActiveTimer);
router.delete("/time/discard", verifyPermission("tasks", "update"), taskController.discardTimer);
router.post("/time/stop", verifyPermission("tasks", "update"), taskController.stopTimer);
router.delete("/time-entries/:id", verifyPermission("tasks", "update"), taskController.deleteTimeEntry);
router.put("/checklists/:id/toggle", verifyPermission("tasks", "update"), taskController.toggleChecklistItem);
router.put("/checklists/:id", verifyPermission("tasks", "update"), taskController.updateChecklistItem);
router.delete("/checklists/:id", verifyPermission("tasks", "update"), taskController.deleteChecklistItem);

// Base Task CRUD
router.get("/", verifyPermission("tasks", "read"), taskController.getTasks);
router.post("/", verifyPermission("tasks", "write"), taskController.createTask);
router.get("/:id", verifyPermission("tasks", "read"), taskController.getTaskById);
router.put("/:id", verifyPermission("tasks", "update"), taskController.updateTask);
router.delete("/:id", verifyPermission("tasks", "delete"), taskController.deleteTask);

// Task sub-resources
router.get("/:id/subtasks", verifyPermission("tasks", "read"), taskController.getSubtasks);
router.post("/:id/checklists", verifyPermission("tasks", "update"), taskController.addChecklistItem);
router.post("/:id/comments", verifyPermission("tasks", "read"), taskController.addComment);
router.post("/:id/time/start", verifyPermission("tasks", "update"), taskController.startTimer);
router.post("/:id/time/manual", verifyPermission("tasks", "update"), taskController.logManualTime);

module.exports = router;
