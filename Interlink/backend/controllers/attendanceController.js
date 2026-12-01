const db = require("../config/db.js");
const attendanceModel = require("../models/attendanceModel");

const isAdminRole = (role) => {
    const r = String(role || "").toLowerCase();
    return r === "admin" || r === "super admin" || r === "super_admin" || r === "developer";
};

const hasAttendanceManagerPermission = async (user, action = "update") => {
    if (!user) return false;
    if (isAdminRole(user.role)) return true;

    try {
        const col = action === "delete" ? "can_delete" : action === "write" ? "can_write" : "can_update";
        const [uRows] = await db.execute("SELECT user_type_id FROM users WHERE id = ?", [user.id]);
        if (!uRows.length || !uRows[0].user_type_id) return false;
        const [pRows] = await db.execute(
            `SELECT ${col} AS permitted FROM user_type_permissions WHERE user_type_id = ? AND master_name = 'attendance'`,
            [uRows[0].user_type_id]
        );
        return pRows.length > 0 && pRows[0].permitted === 1;
    } catch (_) {
        return false;
    }
};

const requireAttendanceManager = (action = "update") => async (req, res, next) => {
    const allowed = await hasAttendanceManagerPermission(req.user, action);
    if (!allowed) {
        return res.status(403).json({
            success: false,
            message: "Access Denied. Manager or Attendance Administrator privileges required."
        });
    }
    return next();
};

const escapeCsv = (val) => {
    const s = val === null || val === undefined ? "" : String(val);
    if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
};

/**
 * Return current user's effective attendance access capabilities
 */
const getMyAttendanceCapabilities = async (req, res) => {
    try {
        const canManage = await hasAttendanceManagerPermission(req.user, "update");
        const policy = await attendanceModel.getAttendancePolicy(req.user.organization_id || 1, req.user.company_id || 1);
        return res.status(200).json({
            success: true,
            capabilities: {
                canManageAttendance: canManage,
                preventSelfApproval: Boolean(policy.prevent_self_approval)
            }
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: "Failed to fetch capabilities" });
    }
};

/**
 * Record a clock-in, break-start, break-end, or clock-out event
 */
const recordClockEvent = async (req, res) => {
    try {
        const userId = req.user.id;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const { event_type, location_type, latitude, longitude, location_consent, notes } = req.body;

        if (!event_type || !["CLOCK_IN", "BREAK_START", "BREAK_END", "CLOCK_OUT"].includes(event_type)) {
            return res.status(400).json({ success: false, message: "Valid event_type is required." });
        }

        const ip_address = req.headers["x-forwarded-for"] || req.socket.remoteAddress;
        const device_info = req.headers["user-agent"] || null;

        await attendanceModel.recordAttendanceEvent(userId, organizationId, companyId, {
            event_type,
            location_type: location_type || "OFFICE",
            latitude,
            longitude,
            location_consent: Boolean(location_consent),
            notes,
            ip_address,
            device_info
        });

        const todayData = await attendanceModel.getTodayAttendance(userId, organizationId, companyId);

        return res.status(200).json({
            success: true,
            message: `Successfully recorded ${event_type.replace("_", " ")}`,
            data: todayData
        });
    } catch (error) {
        console.error("recordClockEvent error:", error);
        return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Failed to record clock event." });
    }
};

/**
 * Get current user's today attendance state, shift, policy & active timer
 */
const getTodayAttendance = async (req, res) => {
    try {
        const userId = req.user.id;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;

        const data = await attendanceModel.getTodayAttendance(userId, organizationId, companyId);
        return res.status(200).json({ success: true, data });
    } catch (error) {
        console.error("getTodayAttendance error:", error);
        return res.status(500).json({ success: false, message: "Failed to load today's attendance." });
    }
};

/**
 * Get monthly attendance history & calendar (strictly enforces self-only unless authorized manager)
 */
const getAttendanceHistory = async (req, res) => {
    try {
        const requestedUserId = req.query.user_id ? parseInt(req.query.user_id, 10) : null;
        let targetUserId = req.user.id;
        if (requestedUserId && requestedUserId !== Number(req.user.id)) {
            const allowed = await hasAttendanceManagerPermission(req.user, "update");
            if (!allowed) {
                return res.status(403).json({ success: false, message: "Access Denied. Cannot view another employee's attendance history." });
            }
            targetUserId = requestedUserId;
        }

        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const { month } = req.query;

        const data = await attendanceModel.getAttendanceHistory(targetUserId, organizationId, companyId, month);
        return res.status(200).json({ success: true, data });
    } catch (error) {
        console.error("getAttendanceHistory error:", error);
        return res.status(500).json({ success: false, message: "Failed to load attendance history." });
    }
};

/**
 * Submit an attendance correction request
 */
const requestAttendanceAdjustment = async (req, res) => {
    try {
        const userId = req.user.id;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const { work_date, requested_clock_in, requested_clock_out, reason } = req.body;

        if (!work_date || !requested_clock_in || !requested_clock_out || !reason) {
            return res.status(400).json({ success: false, message: "work_date, requested_clock_in, requested_clock_out, and reason are required." });
        }

        const requestId = await attendanceModel.requestAttendanceAdjustment(userId, organizationId, companyId, {
            work_date,
            requested_clock_in,
            requested_clock_out,
            reason
        });

        return res.status(201).json({ success: true, message: "Attendance adjustment request submitted.", requestId });
    } catch (error) {
        console.error("requestAttendanceAdjustment error:", error);
        return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Failed to submit adjustment request." });
    }
};

/**
 * Get attendance adjustments (self or verified manager queue)
 */
const getAttendanceAdjustments = async (req, res) => {
    try {
        const userId = req.user.id;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;

        let isManagerQueue = false;
        if (req.query.queue === "manager") {
            const canManage = await hasAttendanceManagerPermission(req.user, "update");
            if (!canManage) {
                return res.status(403).json({ success: false, message: "Access Denied. Manager queue requires attendance admin permissions." });
            }
            isManagerQueue = true;
        }

        const { status } = req.query;
        const data = await attendanceModel.getAttendanceAdjustments(userId, organizationId, companyId, isManagerQueue, status);
        return res.status(200).json({ success: true, adjustments: data });
    } catch (error) {
        console.error("getAttendanceAdjustments error:", error);
        return res.status(500).json({ success: false, message: "Failed to load adjustments." });
    }
};

/**
 * Review an attendance adjustment (Approve / Reject) — requires manager permission & blocks self-approval
 */
const reviewAttendanceAdjustment = async (req, res) => {
    try {
        const { id } = req.params;
        const reviewerId = req.user.id;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const { status, reviewer_comment } = req.body;

        if (!["APPROVED", "REJECTED"].includes(status)) {
            return res.status(400).json({ success: false, message: "Status must be APPROVED or REJECTED." });
        }

        await attendanceModel.reviewAttendanceAdjustment(parseInt(id, 10), reviewerId, organizationId, companyId, {
            status,
            reviewer_comment
        });

        return res.status(200).json({ success: true, message: `Request successfully ${status.toLowerCase()}.` });
    } catch (error) {
        console.error("reviewAttendanceAdjustment error:", error);
        return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Failed to review request." });
    }
};

/**
 * Manager Team Attendance Presence Board
 */
const getTeamAttendanceBoard = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const { department_id } = req.query;

        const board = await attendanceModel.getTeamAttendanceBoard(organizationId, companyId, department_id || null);
        return res.status(200).json({ success: true, board });
    } catch (error) {
        console.error("getTeamAttendanceBoard error:", error);
        return res.status(500).json({ success: false, message: "Failed to load team attendance board." });
    }
};

/**
 * Work Schedules & Shifts CRUD + User Assignments
 */
const getWorkSchedules = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const schedules = await attendanceModel.getWorkSchedules(organizationId, companyId);
        return res.status(200).json({ success: true, schedules });
    } catch (error) {
        console.error("getWorkSchedules error:", error);
        return res.status(500).json({ success: false, message: "Failed to load work schedules." });
    }
};

const createWorkSchedule = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const schedule = await attendanceModel.createWorkSchedule(organizationId, companyId, req.body);
        return res.status(201).json({ success: true, schedule, message: "Work shift created successfully." });
    } catch (error) {
        return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Failed to create work shift." });
    }
};

const updateWorkSchedule = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const schedule = await attendanceModel.updateWorkSchedule(parseInt(req.params.id, 10), organizationId, companyId, req.body);
        return res.status(200).json({ success: true, schedule, message: "Work shift updated successfully." });
    } catch (error) {
        return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Failed to update work shift." });
    }
};

const deleteWorkSchedule = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        await attendanceModel.deleteWorkSchedule(parseInt(req.params.id, 10), organizationId);
        return res.status(200).json({ success: true, message: "Work shift archived." });
    } catch (error) {
        return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Failed to delete work shift." });
    }
};

const getScheduleAssignments = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const assignments = await attendanceModel.getScheduleAssignments(organizationId, companyId, req.query.schedule_id || null);
        return res.status(200).json({ success: true, assignments });
    } catch (error) {
        return res.status(500).json({ success: false, message: "Failed to load shift assignments." });
    }
};

const assignUserSchedule = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const result = await attendanceModel.assignUserSchedule(organizationId, companyId, req.body);
        return res.status(201).json({ success: true, ...result, message: `Shift assigned to ${result.assignedCount} employee(s).` });
    } catch (error) {
        return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Failed to assign shift." });
    }
};

const removeScheduleAssignment = async (req, res) => {
    try {
        await attendanceModel.removeScheduleAssignment(req.params.id, req.user.organization_id || 1);
        return res.status(200).json({ success: true, message: "Shift assignment removed." });
    } catch (error) {
        return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Failed to remove shift assignment." });
    }
};

/**
 * Holidays CRUD
 */
const getHolidays = async (req, res) => {
    try {
        const holidays = await attendanceModel.getHolidays(req.user.organization_id || 1, req.user.company_id || 1, req.query.year || null);
        return res.status(200).json({ success: true, holidays });
    } catch (error) {
        return res.status(500).json({ success: false, message: "Failed to load holidays." });
    }
};

const createHoliday = async (req, res) => {
    try {
        const holiday = await attendanceModel.createHoliday(req.user.organization_id || 1, req.user.company_id || 1, req.body);
        return res.status(201).json({ success: true, holiday, message: "Holiday saved successfully." });
    } catch (error) {
        return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Failed to create holiday." });
    }
};

const deleteHoliday = async (req, res) => {
    try {
        await attendanceModel.deleteHoliday(req.params.id, req.user.organization_id || 1);
        return res.status(200).json({ success: true, message: "Holiday deleted." });
    } catch (error) {
        return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Failed to delete holiday." });
    }
};

/**
 * Leave / Time-Off Requests
 */
const createLeaveRequest = async (req, res) => {
    try {
        const leaveId = await attendanceModel.createLeaveRequest(
            req.user.id,
            req.user.organization_id || 1,
            req.user.company_id || 1,
            req.body
        );
        return res.status(201).json({ success: true, leaveId, message: "Leave request submitted." });
    } catch (error) {
        return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Failed to submit leave request." });
    }
};

const getLeaveRequests = async (req, res) => {
    try {
        let isManagerQueue = false;
        if (req.query.queue === "manager") {
            const canManage = await hasAttendanceManagerPermission(req.user, "update");
            if (!canManage) {
                return res.status(403).json({ success: false, message: "Access Denied. Manager queue requires attendance admin permissions." });
            }
            isManagerQueue = true;
        }
        const leaves = await attendanceModel.getLeaveRequests(
            req.user.id,
            req.user.organization_id || 1,
            req.user.company_id || 1,
            isManagerQueue,
            req.query.status || null
        );
        return res.status(200).json({ success: true, leaves });
    } catch (error) {
        return res.status(500).json({ success: false, message: "Failed to load leave requests." });
    }
};

const reviewLeaveRequest = async (req, res) => {
    try {
        const { status, reviewer_comment } = req.body;
        if (!["APPROVED", "REJECTED"].includes(status)) {
            return res.status(400).json({ success: false, message: "Status must be APPROVED or REJECTED." });
        }
        await attendanceModel.reviewLeaveRequest(
            req.params.id,
            req.user.id,
            req.user.organization_id || 1,
            req.user.company_id || 1,
            { status, reviewer_comment }
        );
        return res.status(200).json({ success: true, message: `Leave request ${status.toLowerCase()}.` });
    } catch (error) {
        return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Failed to review leave request." });
    }
};

/**
 * Attendance Policy & Disclosed Location/Geofencing Settings
 */
const getAttendancePolicy = async (req, res) => {
    try {
        const policy = await attendanceModel.getAttendancePolicy(req.user.organization_id || 1, req.user.company_id || 1);
        return res.status(200).json({ success: true, policy });
    } catch (error) {
        return res.status(500).json({ success: false, message: "Failed to load attendance policy." });
    }
};

const updateAttendancePolicy = async (req, res) => {
    try {
        const policy = await attendanceModel.updateAttendancePolicy(req.user.organization_id || 1, req.user.company_id || 1, req.body);
        return res.status(200).json({ success: true, policy, message: "Attendance & location policy updated." });
    } catch (error) {
        return res.status(500).json({ success: false, message: "Failed to update attendance policy." });
    }
};

/**
 * Anomaly & Overtime Reports + CSV Export
 */
const getAnomalyReport = async (req, res) => {
    try {
        const report = await attendanceModel.getAnomalyReport(req.user.organization_id || 1, req.user.company_id || 1, {
            startDate: req.query.start_date,
            endDate: req.query.end_date,
            departmentId: req.query.department_id
        });
        return res.status(200).json({ success: true, report });
    } catch (error) {
        console.error("getAnomalyReport error:", error);
        return res.status(500).json({ success: false, message: "Failed to generate anomaly report." });
    }
};

const exportAnomalyReportCsv = async (req, res) => {
    try {
        const report = await attendanceModel.getAnomalyReport(req.user.organization_id || 1, req.user.company_id || 1, {
            startDate: req.query.start_date,
            endDate: req.query.end_date,
            departmentId: req.query.department_id
        });
        const headers = ["Date", "Employee", "Department", "Shift", "Status", "Work Hours", "Late (min)", "Early Exit (min)", "Overtime (min)", "Flags"];
        const rows = report.anomalies.map((a) => [
            a.work_date,
            a.user_name,
            a.department_name || "General",
            a.schedule_name || "-",
            a.status,
            (Number(a.total_work_minutes || 0) / 60).toFixed(2),
            a.late_minutes || 0,
            a.early_exit_minutes || 0,
            a.overtime_minutes || 0,
            (a.flags || []).join(" | ")
        ].map(escapeCsv).join(","));

        const csv = [headers.join(","), ...rows].join("\r\n");
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="attendance-anomalies-${report.startDate}-to-${report.endDate}.csv"`);
        return res.status(200).send(csv);
    } catch (error) {
        return res.status(500).json({ success: false, message: "Failed to export anomaly report." });
    }
};

module.exports = {
    requireAttendanceManager,
    getMyAttendanceCapabilities,
    recordClockEvent,
    getTodayAttendance,
    getAttendanceHistory,
    requestAttendanceAdjustment,
    getAttendanceAdjustments,
    reviewAttendanceAdjustment,
    getTeamAttendanceBoard,
    getWorkSchedules,
    createWorkSchedule,
    updateWorkSchedule,
    deleteWorkSchedule,
    getScheduleAssignments,
    assignUserSchedule,
    removeScheduleAssignment,
    getHolidays,
    createHoliday,
    deleteHoliday,
    createLeaveRequest,
    getLeaveRequests,
    reviewLeaveRequest,
    getAttendancePolicy,
    updateAttendancePolicy,
    getAnomalyReport,
    exportAnomalyReportCsv
};
