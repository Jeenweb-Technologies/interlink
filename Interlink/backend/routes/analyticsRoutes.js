const express = require("express");
const { verifyToken, verifyPermission } = require("../middleware/authMiddleware.js");
const {
    getAnalyticsMeta,
    getDashboard,
    exportDashboard,
    getExportLogs,
    getApprovedRecipients,
    listSchedules,
    createSchedule,
    updateSchedule,
    deleteSchedule,
    getScheduleRuns
} = require("../controllers/analyticsController.js");

const router = express.Router();

router.use(verifyToken);

router.get("/meta", verifyPermission("analytics_reports", "read"), getAnalyticsMeta);
router.get("/dashboards/:dashboardKey", verifyPermission("analytics_reports", "read"), getDashboard);
router.post("/export", verifyPermission("analytics_reports", "read"), exportDashboard);
router.get("/export-logs", verifyPermission("analytics_reports", "read"), getExportLogs);

router.get("/approved-recipients", verifyPermission("scheduled_reports", "read"), getApprovedRecipients);
router.get("/schedules", verifyPermission("scheduled_reports", "read"), listSchedules);
router.post("/schedules", verifyPermission("scheduled_reports", "write"), createSchedule);
router.put("/schedules/:id", verifyPermission("scheduled_reports", "update"), updateSchedule);
router.delete("/schedules/:id", verifyPermission("scheduled_reports", "delete"), deleteSchedule);
router.get("/schedules/:id/runs", verifyPermission("scheduled_reports", "read"), getScheduleRuns);

module.exports = router;
