const db = require("../config/db.js");
const { sendEmail, wrapInterlinkTemplate } = require("./emailService.js");
const { notifyUser } = require("../models/notificationModel.js");
const { createAuditLog } = require("../models/auditLogModel.js");
const { safeJsonParse } = require("../models/analyticsModel.js");
const { DASHBOARD_KEYS } = require("./analyticsMetricRegistry.js");
const { isUserPermittedForDashboard } = require("./analyticsScopeService.js");
const { generateAnalyticsExport } = require("./analyticsExportService.js");

let lastSweepAt = 0;
let isSweeping = false;

const VALID_FREQUENCIES = new Set(["DAILY", "WEEKLY", "MONTHLY"]);
const VALID_FORMATS = new Set(["CSV", "XLSX", "PDF"]);
const TIME_UTC_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

const escapeHtml = (str) =>
    String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");

const normalizeRunTimeUtc = (val, fallback = "08:00:00") => {
    if (val === undefined || val === null || val === "") return fallback;
    const raw = String(val).trim();
    if (!TIME_UTC_RE.test(raw)) {
        const err = new Error("run_time_utc must be a valid 24-hour time (HH:MM or HH:MM:SS).");
        err.statusCode = 400;
        throw err;
    }
    return raw.length === 5 ? `${raw}:00` : raw;
};

const parseBoundedInt = (val, min, max, label, fallback) => {
    if (val === undefined || val === null || val === "") return fallback;
    const n = Number(val);
    if (!Number.isInteger(n) || n < min || n > max) {
        const err = new Error(`${label} must be an integer between ${min} and ${max}.`);
        err.statusCode = 400;
        throw err;
    }
    return n;
};

/**
 * Compute next UTC run datetime from frequency, day_of_week (0=Sun..6=Sat), day_of_month (1..28), and run_time_utc (HH:MM:SS).
 */
const computeNextRunAt = ({ frequency, dayOfWeek = 1, dayOfMonth = 1, runTimeUtc = "08:00:00", fromDate = new Date() }) => {
    const [hh, mm, ss] = String(runTimeUtc || "08:00:00").split(":").map((n) => parseInt(n, 10) || 0);
    const next = new Date(Date.UTC(
        fromDate.getUTCFullYear(),
        fromDate.getUTCMonth(),
        fromDate.getUTCDate(),
        hh,
        mm,
        ss,
        0
    ));

    if (frequency === "DAILY") {
        if (next <= fromDate) {
            next.setUTCDate(next.getUTCDate() + 1);
        }
        return next;
    }

    if (frequency === "WEEKLY") {
        const targetDow = Math.min(6, Math.max(0, Number(dayOfWeek ?? 1)));
        const currentDow = next.getUTCDay();
        let diff = (targetDow - currentDow + 7) % 7;
        next.setUTCDate(next.getUTCDate() + diff);
        if (next <= fromDate) {
            next.setUTCDate(next.getUTCDate() + 7);
        }
        return next;
    }

    // MONTHLY (clamp day_of_month to 1..28 for deterministic calendar execution)
    const targetDom = Math.min(28, Math.max(1, Number(dayOfMonth ?? 1)));
    next.setUTCDate(targetDom);
    if (next <= fromDate) {
        next.setUTCMonth(next.getUTCMonth() + 1);
        next.setUTCDate(targetDom);
    }
    return next;
};

const toMysqlDatetime = (dt) => dt.toISOString().slice(0, 19).replace("T", " ");

/**
 * List internal active users who are approved & permitted to receive reports for a given dashboard.
 */
const listApprovedRecipients = async (organizationId, companyId, dashboardKey) => {
    if (!DASHBOARD_KEYS.includes(dashboardKey)) {
        const err = new Error(`Invalid dashboard_key '${dashboardKey}'.`);
        err.statusCode = 400;
        throw err;
    }

    const [users] = await db.execute(
        `SELECT DISTINCT u.id, u.name, u.email, u.role, d.department_name
         FROM users u
         LEFT JOIN departments d ON d.id = u.department_id
         LEFT JOIN user_companies uc ON uc.user_id = u.id AND uc.company_id = ?
         WHERE u.organization_id = ?
           AND u.active = 1
           AND (u.company_id = ? OR uc.company_id IS NOT NULL)
         ORDER BY u.name ASC`,
        [companyId, organizationId, companyId]
    );

    const approved = [];
    for (const u of users) {
        const check = await isUserPermittedForDashboard(u.id, organizationId, companyId, dashboardKey);
        if (check.permitted) {
            approved.push({
                id: u.id,
                name: u.name,
                email: u.email,
                role: u.role,
                department_name: u.department_name || null
            });
        }
    }
    return approved;
};

/**
 * Validate recipient user IDs against active, company-scoped, dashboard-permitted users.
 */
const validateApprovedRecipients = async (recipientUserIds, organizationId, companyId, dashboardKey) => {
    if (!Array.isArray(recipientUserIds) || recipientUserIds.length === 0) {
        const err = new Error("At least one approved internal recipient is required.");
        err.statusCode = 400;
        throw err;
    }

    const uniqueIds = Array.from(new Set(recipientUserIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)));
    if (uniqueIds.length === 0) {
        const err = new Error("Valid recipient user IDs are required.");
        err.statusCode = 400;
        throw err;
    }

    const validated = [];
    for (const uid of uniqueIds) {
        const check = await isUserPermittedForDashboard(uid, organizationId, companyId, dashboardKey);
        if (!check.permitted) {
            const err = new Error(`Recipient user ID ${uid} is not an approved/permitted recipient for '${dashboardKey}' reports (${check.reason}).`);
            err.statusCode = 403;
            throw err;
        }
        validated.push(uid);
    }
    return validated;
};

const createScheduledReport = async (ctx, payload) => {
    const name = String(payload.name || "").trim();
    const dashboardKey = String(payload.dashboard_key || "").trim();
    const exportFormat = String(payload.export_format || "PDF").toUpperCase();
    const frequency = String(payload.frequency || "WEEKLY").toUpperCase();
    const dayOfWeek = parseBoundedInt(payload.day_of_week, 0, 6, "day_of_week", 1);
    const dayOfMonth = parseBoundedInt(payload.day_of_month, 1, 28, "day_of_month", 1);
    const runTimeUtc = normalizeRunTimeUtc(payload.run_time_utc, "08:00:00");

    if (!name) {
        const err = new Error("Schedule name is required.");
        err.statusCode = 400;
        throw err;
    }
    if (!DASHBOARD_KEYS.includes(dashboardKey)) {
        const err = new Error(`Invalid dashboard_key '${dashboardKey}'.`);
        err.statusCode = 400;
        throw err;
    }
    if (!VALID_FORMATS.has(exportFormat)) {
        const err = new Error("export_format must be CSV, XLSX, or PDF.");
        err.statusCode = 400;
        throw err;
    }
    if (!VALID_FREQUENCIES.has(frequency)) {
        const err = new Error("frequency must be DAILY, WEEKLY, or MONTHLY.");
        err.statusCode = 400;
        throw err;
    }

    // Creator must also have permission on the target dashboard
    const creatorPerm = await isUserPermittedForDashboard(ctx.userId, ctx.organizationId, ctx.companyId, dashboardKey);
    if (!creatorPerm.permitted) {
        const err = new Error(`You do not have permission to schedule '${dashboardKey}' reports.`);
        err.statusCode = 403;
        throw err;
    }

    const approvedIds = await validateApprovedRecipients(
        payload.recipient_user_ids,
        ctx.organizationId,
        ctx.companyId,
        dashboardKey
    );

    const nextRun = computeNextRunAt({ frequency, dayOfWeek, dayOfMonth, runTimeUtc });

    const [res] = await db.execute(
        `INSERT INTO scheduled_reports
            (organization_id, company_id, name, dashboard_key, export_format, filters_json,
             frequency, day_of_week, day_of_month, run_time_utc, recipient_user_ids_json, created_by, is_active, next_run_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            ctx.organizationId,
            ctx.companyId,
            name,
            dashboardKey,
            exportFormat,
            JSON.stringify(payload.filters || {}),
            frequency,
            dayOfWeek,
            dayOfMonth,
            runTimeUtc,
            JSON.stringify(approvedIds),
            ctx.userId,
            payload.is_active === false ? 0 : 1,
            toMysqlDatetime(nextRun)
        ]
    );

    await createAuditLog(
        ctx.userId,
        ctx.username,
        ctx.deviceId,
        "scheduled_reports",
        "created",
        null,
        { id: res.insertId, name, dashboard_key: dashboardKey, export_format: exportFormat, frequency, recipient_user_ids: approvedIds },
        null,
        ctx.companyId
    );

    return res.insertId;
};

const updateScheduledReport = async (ctx, scheduleId, payload) => {
    const [existingRows] = await db.execute(
        `SELECT * FROM scheduled_reports WHERE id = ? AND organization_id = ? AND company_id = ? LIMIT 1`,
        [scheduleId, ctx.organizationId, ctx.companyId]
    );
    if (!existingRows.length) {
        const err = new Error("Scheduled report not found.");
        err.statusCode = 404;
        throw err;
    }
    const existing = existingRows[0];
    if (!ctx.isAdmin && Number(existing.created_by) !== ctx.userId) {
        const err = new Error("Forbidden: only administrators or the schedule creator can modify this schedule.");
        err.statusCode = 403;
        throw err;
    }

    const name = payload.name !== undefined ? String(payload.name || "").trim() : existing.name;
    const dashboardKey = payload.dashboard_key !== undefined ? String(payload.dashboard_key).trim() : existing.dashboard_key;
    const exportFormat = payload.export_format !== undefined ? String(payload.export_format).toUpperCase() : existing.export_format;
    const frequency = payload.frequency !== undefined ? String(payload.frequency).toUpperCase() : existing.frequency;
    const dayOfWeek = payload.day_of_week !== undefined
        ? parseBoundedInt(payload.day_of_week, 0, 6, "day_of_week", 1)
        : Number(existing.day_of_week ?? 1);
    const dayOfMonth = payload.day_of_month !== undefined
        ? parseBoundedInt(payload.day_of_month, 1, 28, "day_of_month", 1)
        : Number(existing.day_of_month ?? 1);
    const runTimeUtc = payload.run_time_utc !== undefined
        ? normalizeRunTimeUtc(payload.run_time_utc, existing.run_time_utc || "08:00:00")
        : existing.run_time_utc;
    const isActive = payload.is_active !== undefined ? (payload.is_active ? 1 : 0) : existing.is_active;
    const filters = payload.filters !== undefined ? payload.filters : safeJsonParse(existing.filters_json, {});

    if (!name) {
        const err = new Error("Schedule name is required.");
        err.statusCode = 400;
        throw err;
    }
    if (!DASHBOARD_KEYS.includes(dashboardKey) || !VALID_FORMATS.has(exportFormat) || !VALID_FREQUENCIES.has(frequency)) {
        const err = new Error("Invalid dashboard_key, export_format, or frequency.");
        err.statusCode = 400;
        throw err;
    }

    if (dashboardKey !== existing.dashboard_key) {
        const permCheck = await isUserPermittedForDashboard(ctx.userId, ctx.organizationId, ctx.companyId, dashboardKey);
        if (!permCheck.permitted) {
            const err = new Error(`You do not have permission to schedule '${dashboardKey}' reports.`);
            err.statusCode = 403;
            throw err;
        }
    }

    const rawRecipients = payload.recipient_user_ids !== undefined
        ? payload.recipient_user_ids
        : safeJsonParse(existing.recipient_user_ids_json, []);

    const approvedIds = await validateApprovedRecipients(
        rawRecipients,
        ctx.organizationId,
        ctx.companyId,
        dashboardKey
    );

    const nextRun = computeNextRunAt({ frequency, dayOfWeek, dayOfMonth, runTimeUtc });

    await db.execute(
        `UPDATE scheduled_reports
         SET name = ?, dashboard_key = ?, export_format = ?, filters_json = ?,
             frequency = ?, day_of_week = ?, day_of_month = ?, run_time_utc = ?,
             recipient_user_ids_json = ?, is_active = ?, next_run_at = ?
         WHERE id = ?`,
        [
            name,
            dashboardKey,
            exportFormat,
            JSON.stringify(filters || {}),
            frequency,
            dayOfWeek,
            dayOfMonth,
            runTimeUtc,
            JSON.stringify(approvedIds),
            isActive,
            toMysqlDatetime(nextRun),
            scheduleId
        ]
    );

    await createAuditLog(
        ctx.userId,
        ctx.username,
        ctx.deviceId,
        "scheduled_reports",
        "updated",
        existing,
        { id: scheduleId, name, dashboard_key: dashboardKey, export_format: exportFormat, frequency, is_active: isActive, recipient_user_ids: approvedIds },
        null,
        ctx.companyId
    );
};

const deleteScheduledReport = async (ctx, scheduleId) => {
    const [existingRows] = await db.execute(
        `SELECT * FROM scheduled_reports WHERE id = ? AND organization_id = ? AND company_id = ? LIMIT 1`,
        [scheduleId, ctx.organizationId, ctx.companyId]
    );
    if (!existingRows.length) {
        const err = new Error("Scheduled report not found.");
        err.statusCode = 404;
        throw err;
    }
    const existing = existingRows[0];
    if (!ctx.isAdmin && Number(existing.created_by) !== ctx.userId) {
        const err = new Error("Forbidden: only administrators or the schedule creator can delete this schedule.");
        err.statusCode = 403;
        throw err;
    }

    await db.execute(`DELETE FROM scheduled_reports WHERE id = ?`, [scheduleId]);

    await createAuditLog(
        ctx.userId,
        ctx.username,
        ctx.deviceId,
        "scheduled_reports",
        "deleted",
        existing,
        null,
        null,
        ctx.companyId
    );
};

const listScheduledReports = async (ctx) => {
    const where = ["sr.organization_id = ?", "sr.company_id = ?"];
    const params = [ctx.organizationId, ctx.companyId];
    if (!ctx.isAdmin) {
        where.push("sr.created_by = ?");
        params.push(ctx.userId);
    }

    const [rows] = await db.execute(
        `SELECT sr.*, u.name AS created_by_name,
                (SELECT status FROM scheduled_report_runs r WHERE r.scheduled_report_id = sr.id ORDER BY r.started_at DESC LIMIT 1) AS last_run_status
         FROM scheduled_reports sr
         LEFT JOIN users u ON u.id = sr.created_by
         WHERE ${where.join(" AND ")}
         ORDER BY sr.created_at DESC`,
        params
    );

    const allRecipientIds = new Set();
    for (const r of rows) {
        const ids = safeJsonParse(r.recipient_user_ids_json, []);
        ids.forEach((id) => allRecipientIds.add(Number(id)));
    }

    const userMap = new Map();
    if (allRecipientIds.size > 0) {
        const idsArr = Array.from(allRecipientIds);
        const [uRows] = await db.execute(
            `SELECT id, name, email FROM users WHERE id IN (${idsArr.map(() => "?").join(",")})`,
            idsArr
        );
        uRows.forEach((u) => userMap.set(Number(u.id), u));
    }

    return rows.map((r) => {
        const rIds = safeJsonParse(r.recipient_user_ids_json, []);
        return {
            ...r,
            is_active: Boolean(r.is_active),
            filters: safeJsonParse(r.filters_json, {}),
            recipient_user_ids: rIds,
            recipients: rIds.map((id) => userMap.get(Number(id)) || { id, name: `User #${id}`, email: "" })
        };
    });
};

const listScheduleRuns = async (ctx, scheduleId) => {
    const [sched] = await db.execute(
        `SELECT id, created_by FROM scheduled_reports WHERE id = ? AND organization_id = ? AND company_id = ? LIMIT 1`,
        [scheduleId, ctx.organizationId, ctx.companyId]
    );
    if (!sched.length) {
        const err = new Error("Scheduled report not found.");
        err.statusCode = 404;
        throw err;
    }
    if (!ctx.isAdmin && Number(sched[0].created_by) !== ctx.userId) {
        const err = new Error("Forbidden.");
        err.statusCode = 403;
        throw err;
    }

    const [runs] = await db.execute(
        `SELECT * FROM scheduled_report_runs WHERE scheduled_report_id = ? ORDER BY started_at DESC LIMIT 50`,
        [scheduleId]
    );
    return runs;
};

/**
 * Execute one due scheduled report, generating exports per recipient's own permitted scope
 * so unauthorized personal/sensitive records are never exposed.
 */
const executeScheduledReport = async (sched, io = null) => {
    const startedAt = new Date();
    const recipientIds = safeJsonParse(sched.recipient_user_ids_json, []);
    const filters = safeJsonParse(sched.filters_json, {});

    let deliveredCount = 0;
    const errors = [];

    for (const rid of recipientIds) {
        try {
            const check = await isUserPermittedForDashboard(
                rid,
                sched.organization_id,
                sched.company_id,
                sched.dashboard_key
            );
            if (!check.permitted || !check.ctx?.userEmail) {
                errors.push(`User ${rid}: ${check.reason || "No email / not permitted"}`);
                continue;
            }

            const exportResult = await generateAnalyticsExport(check.ctx, {
                dashboardKey: sched.dashboard_key,
                format: sched.export_format,
                filters,
                skipAudit: false
            });

            const safeName = escapeHtml(sched.name);
            const safeUserName = escapeHtml(check.ctx.userName || "User");
            const safeDashboard = escapeHtml(String(sched.dashboard_key || "").toUpperCase());
            const safeFormat = escapeHtml(sched.export_format);
            const safeScope = escapeHtml(exportResult.reportData.effective_scope);
            const safeDataAsOf = escapeHtml(exportResult.reportData.freshness?.data_as_of || "");

            const html = wrapInterlinkTemplate({
                title: `Scheduled Report: ${safeName}`,
                preheader: `${safeDashboard} analytics report (${safeFormat})`,
                contentHtml: `
                    <p>Hello ${safeUserName},</p>
                    <p>Your scheduled report <strong>${safeName}</strong> (${safeDashboard}) has been generated.</p>
                    <ul>
                        <li><strong>Format:</strong> ${safeFormat}</li>
                        <li><strong>Scope:</strong> ${safeScope}</li>
                        <li><strong>Data As Of:</strong> ${safeDataAsOf}</li>
                        <li><strong>Records Included:</strong> ${exportResult.rowCount}</li>
                    </ul>
                    <p>The report file is attached to this email.</p>
                `
            });

            await sendEmail({
                to: check.ctx.userEmail,
                subject: `[Interlink Report] ${sched.name} (${sched.export_format})`,
                text: `Scheduled report "${sched.name}" (${sched.dashboard_key}) is attached. Data as of ${exportResult.reportData.freshness?.data_as_of}.`,
                html,
                attachments: [
                    {
                        filename: exportResult.filename,
                        content: exportResult.buffer,
                        contentType: exportResult.contentType
                    }
                ]
            });

            await notifyUser({
                io,
                organization_id: sched.organization_id,
                company_id: sched.company_id,
                user_id: rid,
                type: "scheduled_report",
                title: `Scheduled Report Delivered: ${sched.name}`,
                message: `${sched.dashboard_key.toUpperCase()} (${sched.export_format}) sent to ${check.ctx.userEmail}`,
                source_type: "scheduled_report",
                source_id: sched.id,
                deep_link: `/reports/${sched.dashboard_key}`
            });

            deliveredCount++;
        } catch (err) {
            errors.push(`User ${rid}: ${err.message}`);
        }
    }

    const completedAt = new Date();
    const status = recipientIds.length === 0
        ? "SKIPPED"
        : deliveredCount === recipientIds.length
            ? "SUCCESS"
            : deliveredCount > 0
                ? "PARTIAL"
                : "FAILED";

    const nextRun = computeNextRunAt({
        frequency: sched.frequency,
        dayOfWeek: sched.day_of_week,
        dayOfMonth: sched.day_of_month,
        runTimeUtc: sched.run_time_utc,
        fromDate: completedAt
    });

    await db.execute(
        `UPDATE scheduled_reports SET last_run_at = ?, next_run_at = ? WHERE id = ?`,
        [toMysqlDatetime(completedAt), toMysqlDatetime(nextRun), sched.id]
    );

    await db.execute(
        `INSERT INTO scheduled_report_runs
            (scheduled_report_id, organization_id, company_id, status, recipient_count, delivered_count, error_message, started_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            sched.id,
            sched.organization_id,
            sched.company_id,
            status,
            recipientIds.length,
            deliveredCount,
            errors.length ? errors.join(" | ").slice(0, 2000) : null,
            toMysqlDatetime(startedAt),
            toMysqlDatetime(completedAt)
        ]
    );
};

/**
 * Throttled 60s background sweep invoked by reminderDaemon.js.
 */
const runScheduledReportsSweep = async (io = null, force = false) => {
    const nowMs = Date.now();
    if (!force && (isSweeping || nowMs - lastSweepAt < 60000)) {
        return;
    }
    isSweeping = true;
    lastSweepAt = nowMs;

    try {
        const [dueSchedules] = await db.execute(
            `SELECT * FROM scheduled_reports
             WHERE is_active = 1 AND next_run_at <= UTC_TIMESTAMP()
             ORDER BY next_run_at ASC
             LIMIT 10`
        );

        for (const sched of dueSchedules) {
            await executeScheduledReport(sched, io);
        }
    } catch (err) {
        if (err.code !== "ER_NO_SUCH_TABLE") {
            console.error("[ScheduledReports] Sweep error:", err.message);
        }
    } finally {
        isSweeping = false;
    }
};

module.exports = {
    listApprovedRecipients,
    createScheduledReport,
    updateScheduledReport,
    deleteScheduledReport,
    listScheduledReports,
    listScheduleRuns,
    runScheduledReportsSweep
};
