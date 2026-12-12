const XLSX = require("xlsx");
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
const db = require("../config/db.js");
const { createAuditLog } = require("../models/auditLogModel.js");
const { DASHBOARD_KEYS } = require("./analyticsMetricRegistry.js");
const { getDashboardData } = require("./analyticsQueryService.js");

const VALID_FORMATS = new Set(["CSV", "XLSX", "PDF"]);

const neutralizeFormula = (str) => {
    if (str && /^[=+\-@\t\r]/.test(str)) {
        return `'${str}`;
    }
    return str;
};

const escapeCsvField = (val) => {
    const raw = val === null || val === undefined ? "" : typeof val === "object" ? JSON.stringify(val) : String(val);
    const str = neutralizeFormula(raw);
    if (/[",\n\r]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
};

const formatCell = (val) => {
    if (val === null || val === undefined) return "";
    if (val instanceof Date) return val.toISOString();
    if (typeof val === "object") return JSON.stringify(val);
    return String(val);
};

/**
 * Record export attempt (SUCCESS or DENIED) in both report_export_logs and audit_logs.
 */
const logReportExport = async ({
    ctx,
    dashboardKey,
    format,
    filters = {},
    rowCount = 0,
    status = "SUCCESS",
    denialReason = null
}) => {
    if (DASHBOARD_KEYS.includes(dashboardKey)) {
        try {
            await db.execute(
                `INSERT INTO report_export_logs
                    (organization_id, company_id, user_id, username, device_id, dashboard_key, export_format, filters_json, row_count, status, denial_reason)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    ctx.organizationId,
                    ctx.companyId,
                    ctx.userId || null,
                    ctx.username || null,
                    ctx.deviceId || null,
                    dashboardKey,
                    format,
                    JSON.stringify(filters || {}),
                    rowCount,
                    status,
                    denialReason
                ]
            );
        } catch (err) {
            console.error("[AnalyticsExport] report_export_logs insert failed:", err.message);
        }
    }

    try {
        await createAuditLog(
            ctx.userId || null,
            ctx.username || null,
            ctx.deviceId || null,
            "analytics_export",
            status === "SUCCESS" ? "exported" : "export_denied",
            null,
            {
                dashboard_key: dashboardKey,
                export_format: format,
                filters,
                row_count: rowCount,
                status,
                denial_reason: denialReason
            },
            null,
            ctx.companyId
        );
    } catch (err) {
        console.error("[AnalyticsExport] audit_logs insert failed:", err.message);
    }
};

const buildCsvBuffer = (reportData) => {
    const rows = Array.isArray(reportData.rows) ? reportData.rows : [];
    const lines = [
        `# Dashboard,${escapeCsvField(reportData.dashboard)}`,
        `# Scope,${escapeCsvField(reportData.effective_scope)}`,
        `# Data As Of,${escapeCsvField(reportData.freshness?.data_as_of || "")}`,
        ""
    ];

    if (rows.length === 0) {
        lines.push("Metric,Value");
        for (const [k, v] of Object.entries(reportData.summary_kpis || {})) {
            lines.push(`${escapeCsvField(k)},${escapeCsvField(v)}`);
        }
    } else {
        const headers = Object.keys(rows[0]);
        lines.push(headers.map(escapeCsvField).join(","));
        for (const r of rows) {
            lines.push(headers.map((h) => escapeCsvField(formatCell(r[h]))).join(","));
        }
    }

    return Buffer.from(lines.join("\n"), "utf8");
};

const buildXlsxBuffer = (reportData) => {
    const wb = XLSX.utils.book_new();

    // Sheet 1: Summary KPIs & Freshness
    const summaryRows = [
        { Field: "Dashboard", Value: reportData.dashboard },
        { Field: "Effective Scope", Value: reportData.effective_scope },
        { Field: "Freshness Mode", Value: reportData.freshness?.mode || "REALTIME_QUERY" },
        { Field: "Data As Of", Value: reportData.freshness?.data_as_of || "" },
        { Field: "Applied Filters", Value: JSON.stringify(reportData.applied_filters || {}) },
        { Field: "", Value: "" },
        ...Object.entries(reportData.summary_kpis || {}).map(([k, v]) => ({
            Field: k,
            Value: v === null || v === undefined ? "" : v
        }))
    ];
    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    XLSX.utils.book_append_sheet(wb, wsSummary, "Summary");

    // Sheet 2: Data Rows
    const dataRows = (reportData.rows || []).map((r) => {
        const clean = {};
        for (const [k, v] of Object.entries(r)) {
            clean[k] = neutralizeFormula(formatCell(v));
        }
        return clean;
    });
    const wsData = dataRows.length > 0
        ? XLSX.utils.json_to_sheet(dataRows)
        : XLSX.utils.json_to_sheet([{ Notice: "No detail rows matched the selected filters." }]);
    XLSX.utils.book_append_sheet(wb, wsData, "Data");

    // Sheet 3: Metric Definitions
    const defRows = (reportData.metric_definitions || []).map((m) => ({
        Metric: m.label,
        Domain: m.domain,
        Unit: m.unit,
        Formula: m.formula,
        Inclusions: m.inclusions,
        Exclusions: m.exclusions
    }));
    const wsDefs = XLSX.utils.json_to_sheet(defRows.length ? defRows : [{ Notice: "No definitions" }]);
    XLSX.utils.book_append_sheet(wb, wsDefs, "Metric Formulas");

    return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
};

const sanitizePdfText = (str) =>
    String(str ?? "")
        .replace(/₹/g, "INR ")
        .replace(/[—–]/g, "-")
        .replace(/•/g, "*")
        .replace(/[^\x20-\x7E]/g, " ");

const truncateText = (str, maxLen = 28) => {
    const s = sanitizePdfText(str);
    return s.length > maxLen ? `${s.slice(0, maxLen - 3)}...` : s;
};

const buildPdfBuffer = async (reportData) => {
    const pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const pageWidth = 842; // A4 landscape
    const pageHeight = 595;
    const margin = 36;
    const lineHeight = 14;

    let page = pdfDoc.addPage([pageWidth, pageHeight]);
    let y = pageHeight - margin;

    const addPage = () => {
        page = pdfDoc.addPage([pageWidth, pageHeight]);
        y = pageHeight - margin;
    };

    const drawText = (text, x, size = 9, bold = false, color = rgb(0.1, 0.14, 0.2)) => {
        if (y < margin + 20) addPage();
        page.drawText(sanitizePdfText(text), {
            x,
            y,
            size,
            font: bold ? fontBold : fontRegular,
            color
        });
    };

    // Title
    drawText(`Interlink Analytics Report - ${String(reportData.dashboard).toUpperCase()}`, margin, 15, true, rgb(0.09, 0.21, 0.36));
    y -= 18;
    drawText(
        `Scope: ${reportData.effective_scope} | Data As Of: ${reportData.freshness?.data_as_of || ""} | Mode: ${reportData.freshness?.mode || ""}`,
        margin,
        8.5,
        false,
        rgb(0.35, 0.4, 0.48)
    );
    y -= 14;

    const activeFilters = Object.entries(reportData.applied_filters || {})
        .filter(([, v]) => v !== null && v !== undefined && v !== "")
        .map(([k, v]) => `${k}=${v}`)
        .join(", ");
    drawText(`Filters: ${activeFilters || "None"}`, margin, 8.5, false, rgb(0.35, 0.4, 0.48));
    y -= 20;

    // KPI Summary
    drawText("Summary KPIs", margin, 11, true);
    y -= 15;
    const kpiEntries = Object.entries(reportData.summary_kpis || {});
    for (let i = 0; i < kpiEntries.length; i += 2) {
        const [k1, v1] = kpiEntries[i];
        drawText(`${k1}: ${v1 ?? "N/A"}`, margin, 9, false);
        if (kpiEntries[i + 1]) {
            const [k2, v2] = kpiEntries[i + 1];
            drawText(`${k2}: ${v2 ?? "N/A"}`, margin + 380, 9, false);
        }
        y -= lineHeight;
    }

    y -= 10;

    // Data Table
    const rows = Array.isArray(reportData.rows) ? reportData.rows : [];
    if (rows.length > 0) {
        drawText(`Detail Records (${rows.length} rows)`, margin, 11, true);
        y -= 16;

        const cols = Object.keys(rows[0]).slice(0, 7);
        const colWidth = Math.floor((pageWidth - margin * 2) / cols.length);

        // Header row
        cols.forEach((col, idx) => {
            drawText(truncateText(col, 18), margin + idx * colWidth, 8, true);
        });
        y -= lineHeight;

        const maxRows = Math.min(rows.length, 150);
        for (let rIdx = 0; rIdx < maxRows; rIdx++) {
            const row = rows[rIdx];
            if (y < margin + 20) {
                addPage();
                cols.forEach((col, idx) => {
                    drawText(truncateText(col, 18), margin + idx * colWidth, 8, true);
                });
                y -= lineHeight;
            }
            cols.forEach((col, idx) => {
                drawText(truncateText(formatCell(row[col]), 20), margin + idx * colWidth, 8, false);
            });
            y -= lineHeight;
        }
        if (rows.length > maxRows) {
            drawText(
                `Showing first ${maxRows} of ${rows.length} rows. Export CSV or XLSX for complete records.`,
                margin,
                8,
                true,
                rgb(0.45, 0.25, 0.1)
            );
            y -= lineHeight;
        }
    }

    y -= 10;
    if (y < margin + 60) addPage();
    drawText("Metric Definitions & Formulas", margin, 11, true);
    y -= 15;
    for (const def of reportData.metric_definitions || []) {
        if (y < margin + 24) addPage();
        drawText(`${def.label} (${def.unit}): ${truncateText(def.formula, 110)}`, margin, 7.5, false, rgb(0.3, 0.35, 0.42));
        y -= 11;
    }

    const bytes = await pdfDoc.save();
    return Buffer.from(bytes);
};

/**
 * Generate an export file buffer with strict permission check & audit logging.
 */
const generateAnalyticsExport = async (ctx, { dashboardKey, format, filters = {}, skipAudit = false }) => {
    const fmt = String(format || "CSV").toUpperCase();
    if (!VALID_FORMATS.has(fmt)) {
        const err = new Error(`Unsupported export format '${format}'. Allowed: CSV, XLSX, PDF.`);
        err.statusCode = 400;
        throw err;
    }

    let reportData;
    try {
        reportData = await getDashboardData(ctx, dashboardKey, filters);
    } catch (err) {
        if (!skipAudit) {
            await logReportExport({
                ctx,
                dashboardKey: dashboardKey || "work",
                format: fmt,
                filters,
                rowCount: 0,
                status: "DENIED",
                denialReason: err.message
            });
        }
        throw err;
    }

    let buffer;
    let contentType;
    let ext;
    if (fmt === "CSV") {
        buffer = buildCsvBuffer(reportData);
        contentType = "text/csv; charset=utf-8";
        ext = "csv";
    } else if (fmt === "XLSX") {
        buffer = buildXlsxBuffer(reportData);
        contentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        ext = "xlsx";
    } else {
        buffer = await buildPdfBuffer(reportData);
        contentType = "application/pdf";
        ext = "pdf";
    }

    const rowCount = Array.isArray(reportData.rows) ? reportData.rows.length : 0;
    if (!skipAudit) {
        await logReportExport({
            ctx,
            dashboardKey,
            format: fmt,
            filters: reportData.applied_filters,
            rowCount,
            status: "SUCCESS"
        });
    }

    const dateTag = new Date().toISOString().slice(0, 10);
    return {
        buffer,
        contentType,
        filename: `interlink-${dashboardKey}-report-${dateTag}.${ext}`,
        rowCount,
        reportData
    };
};

module.exports = {
    generateAnalyticsExport,
    logReportExport
};
