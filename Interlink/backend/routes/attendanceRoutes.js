const express = require("express");
const router = express.Router();
const attendanceController = require("../controllers/attendanceController");
const { verifyToken } = require("../middleware/authMiddleware");

// Require authentication for all attendance routes
router.use(verifyToken);

// Effective capabilities (manager/self-approval policy)
router.get("/capabilities", attendanceController.getMyAttendanceCapabilities);

// Real-time clocking & today dashboard
router.post("/clock", attendanceController.recordClockEvent);
router.get("/today", attendanceController.getTodayAttendance);

// Calendar history (self or manager-scoped user_id)
router.get("/history", attendanceController.getAttendanceHistory);

// Regularization & adjustments (manager review strictly RBAC-protected)
router.post("/adjustments", attendanceController.requestAttendanceAdjustment);
router.get("/adjustments", attendanceController.getAttendanceAdjustments);
router.patch("/adjustments/:id", attendanceController.requireAttendanceManager("update"), attendanceController.reviewAttendanceAdjustment);

// Leave / Time-Off workflow
router.post("/leaves", attendanceController.createLeaveRequest);
router.get("/leaves", attendanceController.getLeaveRequests);
router.patch("/leaves/:id", attendanceController.requireAttendanceManager("update"), attendanceController.reviewLeaveRequest);

// Company Holidays
router.get("/holidays", attendanceController.getHolidays);
router.post("/holidays", attendanceController.requireAttendanceManager("update"), attendanceController.createHoliday);
router.delete("/holidays/:id", attendanceController.requireAttendanceManager("delete"), attendanceController.deleteHoliday);

// Attendance Policy & Disclosed Geofence Rules
router.get("/policy", attendanceController.getAttendancePolicy);
router.put("/policy", attendanceController.requireAttendanceManager("update"), attendanceController.updateAttendancePolicy);

// Work schedules & shift assignments
router.get("/schedules", attendanceController.getWorkSchedules);
router.post("/schedules", attendanceController.requireAttendanceManager("write"), attendanceController.createWorkSchedule);
router.put("/schedules/:id", attendanceController.requireAttendanceManager("update"), attendanceController.updateWorkSchedule);
router.delete("/schedules/:id", attendanceController.requireAttendanceManager("delete"), attendanceController.deleteWorkSchedule);
router.get("/schedule-assignments", attendanceController.requireAttendanceManager("read"), attendanceController.getScheduleAssignments);
router.post("/schedule-assignments", attendanceController.requireAttendanceManager("update"), attendanceController.assignUserSchedule);
router.delete("/schedule-assignments/:id", attendanceController.requireAttendanceManager("delete"), attendanceController.removeScheduleAssignment);

// Manager team presence board & anomaly reports
router.get("/team-board", attendanceController.requireAttendanceManager("read"), attendanceController.getTeamAttendanceBoard);
router.get("/anomalies", attendanceController.requireAttendanceManager("read"), attendanceController.getAnomalyReport);
router.get("/anomalies/export", attendanceController.requireAttendanceManager("read"), attendanceController.exportAnomalyReportCsv);

module.exports = router;
