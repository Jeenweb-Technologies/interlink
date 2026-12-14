const db = require("../config/db.js");
const { resolveAnalyticsContext } = require("../services/analyticsScopeService.js");
const { getFilterOptions, getDashboardData } = require("../services/analyticsQueryService.js");
const { generateAnalyticsExport } = require("../services/analyticsExportService.js");
const {
    listApprovedRecipients,
    createScheduledReport,
    updateScheduledReport,
    deleteScheduledReport,
    listScheduledReports,
    listScheduleRuns
} = require("../services/scheduledReportService.js");
const { safeJsonParse } = require("../models/analyticsModel.js");

exports.getAnalyticsMeta = async (req, res) => {
    try {
        const ctx = await resolveAnalyticsContext(req.user);
        if (!ctx.canReadAnalytics) {
            return res.status(403).json({
                success: false,
                message: "Access Denied. You do not have permission to view Reporting & Analytics."
            });
        }
        const meta = await getFilterOptions(ctx);
        return res.status(200).json({
            success: true,
            data: {
                ...meta,
                isAdmin: ctx.isAdmin,
                canManageSchedules: ctx.canManageSchedules,
                schedulePermissions: ctx.perms.scheduled_reports || {
                    read: ctx.isAdmin,
                    write: ctx.isAdmin,
                    update: ctx.isAdmin,
                    delete: ctx.isAdmin
                }
            }
        });
    } catch (err) {
        console.error("[Analytics] getAnalyticsMeta error:", err);
        return res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to load analytics metadata."
        });
    }
};

exports.getDashboard = async (req, res) => {
    try {
        const ctx = await resolveAnalyticsContext(req.user);
        const dashboardKey = String(req.params.dashboardKey || "work").toLowerCase();
        const data = await getDashboardData(ctx, dashboardKey, req.query || {});
        return res.status(200).json({ success: true, data });
    } catch (err) {
        if (!err.statusCode || err.statusCode >= 500) {
            console.error("[Analytics] getDashboard error:", err);
        }
        return res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to load analytics dashboard."
        });
    }
};

exports.exportDashboard = async (req, res) => {
    try {
        const ctx = await resolveAnalyticsContext(req.user);
        const { dashboard_key, format, filters } = req.body || {};
        const dashboardKey = String(dashboard_key || "work").toLowerCase();

        const result = await generateAnalyticsExport(ctx, {
            dashboardKey,
            format: format || "CSV",
            filters: filters || {}
        });

        res.setHeader("Content-Type", result.contentType);
        res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
        return res.status(200).send(result.buffer);
    } catch (err) {
        if (!err.statusCode || err.statusCode >= 500) {
            console.error("[Analytics] exportDashboard error:", err);
        }
        return res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to export report."
        });
    }
};

exports.getExportLogs = async (req, res) => {
    try {
        const ctx = await resolveAnalyticsContext(req.user);
        if (!ctx.canReadAnalytics) {
            return res.status(403).json({ success: false, message: "Access Denied." });
        }

        const where = ["organization_id = ?", "company_id = ?"];
        const params = [ctx.organizationId, ctx.companyId];
        if (!ctx.isAdmin) {
            where.push("user_id = ?");
            params.push(ctx.userId);
        }

        const [rows] = await db.execute(
            `SELECT id, user_id, username, dashboard_key, export_format, filters_json, row_count, status, denial_reason, created_at
             FROM report_export_logs
             WHERE ${where.join(" AND ")}
             ORDER BY created_at DESC
             LIMIT 100`,
            params
        );

        return res.status(200).json({
            success: true,
            data: rows.map((r) => ({
                ...r,
                filters: safeJsonParse(r.filters_json, {})
            }))
        });
    } catch (err) {
        console.error("[Analytics] getExportLogs error:", err);
        return res.status(500).json({ success: false, message: "Failed to load export logs." });
    }
};

exports.getApprovedRecipients = async (req, res) => {
    try {
        const ctx = await resolveAnalyticsContext(req.user);
        const dashboardKey = String(req.query.dashboard_key || "work").toLowerCase();
        const recipients = await listApprovedRecipients(ctx.organizationId, ctx.companyId, dashboardKey);
        return res.status(200).json({ success: true, data: recipients });
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to fetch approved recipients."
        });
    }
};

exports.listSchedules = async (req, res) => {
    try {
        const ctx = await resolveAnalyticsContext(req.user);
        const schedules = await listScheduledReports(ctx);
        return res.status(200).json({ success: true, data: schedules });
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to load scheduled reports."
        });
    }
};

exports.createSchedule = async (req, res) => {
    try {
        const ctx = await resolveAnalyticsContext(req.user);
        const id = await createScheduledReport(ctx, req.body || {});
        return res.status(201).json({ success: true, id, message: "Scheduled report created." });
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to create scheduled report."
        });
    }
};

const parsePositiveIntParam = (val) => {
    const n = Number(val);
    return Number.isInteger(n) && n > 0 ? n : null;
};

exports.updateSchedule = async (req, res) => {
    try {
        const scheduleId = parsePositiveIntParam(req.params.id);
        if (!scheduleId) {
            return res.status(400).json({ success: false, message: "Invalid schedule ID." });
        }
        const ctx = await resolveAnalyticsContext(req.user);
        await updateScheduledReport(ctx, scheduleId, req.body || {});
        return res.status(200).json({ success: true, message: "Scheduled report updated." });
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to update scheduled report."
        });
    }
};

exports.deleteSchedule = async (req, res) => {
    try {
        const scheduleId = parsePositiveIntParam(req.params.id);
        if (!scheduleId) {
            return res.status(400).json({ success: false, message: "Invalid schedule ID." });
        }
        const ctx = await resolveAnalyticsContext(req.user);
        await deleteScheduledReport(ctx, scheduleId);
        return res.status(200).json({ success: true, message: "Scheduled report deleted." });
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to delete scheduled report."
        });
    }
};

exports.getScheduleRuns = async (req, res) => {
    try {
        const scheduleId = parsePositiveIntParam(req.params.id);
        if (!scheduleId) {
            return res.status(400).json({ success: false, message: "Invalid schedule ID." });
        }
        const ctx = await resolveAnalyticsContext(req.user);
        const runs = await listScheduleRuns(ctx, scheduleId);
        return res.status(200).json({ success: true, data: runs });
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to load schedule run history."
        });
    }
};
