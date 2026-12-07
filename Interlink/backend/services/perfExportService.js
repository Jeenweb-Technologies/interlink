const XLSX = require("xlsx");
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");

const buildPerformanceExcelBuffer = (reportData = {}) => {
    const wb = XLSX.utils.book_new();

    const summaryRows = [
        { Metric: "Total Reviews", Value: reportData.summary?.total_reviews || 0 },
        { Metric: "Completed / Released Reviews", Value: reportData.summary?.released_reviews || 0 },
        { Metric: "Acknowledged Reviews", Value: reportData.summary?.acknowledged_reviews || 0 },
        { Metric: "Average Review Score", Value: reportData.summary?.avg_review_score ?? "N/A" },
        { Metric: "Total Goals Tracked", Value: reportData.summary?.total_goals || 0 },
        { Metric: "Average Goal Attainment %", Value: reportData.summary?.avg_goal_progress ?? 0 },
        { Metric: "At Risk / Behind Goals", Value: reportData.summary?.at_risk_goals || 0 }
    ];
    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    XLSX.utils.book_append_sheet(wb, wsSummary, "Executive Summary");

    const employeeRows = (reportData.employees || []).map((r) => ({
        "Employee Code": r.employee_code || "",
        "Employee Name": r.employee_name || "",
        "Department": r.department_name || "",
        "Manager": r.manager_name || "",
        "Cycle": r.cycle_name || "",
        "Review Status": r.status || "",
        "Calculated Score": r.calculated_score ?? "",
        "Calibrated Score": r.calibrated_score ?? "",
        "Final Rating": r.final_rating_label || "",
        "Goal Attainment %": r.avg_goal_progress ?? 0,
        "Released": r.released_to_employee ? "Yes" : "No",
        "Acknowledged": r.acknowledged_at ? "Yes" : "No"
    }));
    const wsEmployees = XLSX.utils.json_to_sheet(employeeRows.length ? employeeRows : [{ Message: "No records matching filters" }]);
    XLSX.utils.book_append_sheet(wb, wsEmployees, "Employee Breakdown");

    const deptRows = (reportData.departments || []).map((d) => ({
        "Department": d.department_name || "Unassigned",
        "Employees Reviewed": d.review_count || 0,
        "Released Count": d.released_count || 0,
        "Avg Score": d.avg_score ?? "",
        "Avg Goal Attainment %": d.avg_goal_progress ?? 0
    }));
    const wsDepts = XLSX.utils.json_to_sheet(deptRows.length ? deptRows : [{ Message: "No department data" }]);
    XLSX.utils.book_append_sheet(wb, wsDepts, "Department Rollup");

    return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
};

const buildPerformancePdfBuffer = async (reportData = {}, meta = {}) => {
    const pdfDoc = await PDFDocument.create();
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

    let page = pdfDoc.addPage([842, 595]); // Landscape A4
    const { height } = page.getSize();
    let y = height - 45;

    const drawText = (text, x, yPos, size = 10, bold = false, color = rgb(0.09, 0.13, 0.18)) => {
        page.drawText(String(text ?? ""), {
            x,
            y: yPos,
            size,
            font: bold ? fontBold : fontRegular,
            color
        });
    };

    drawText("Interlink — Performance Management Report", 40, y, 16, true, rgb(0.09, 0.21, 0.36));
    y -= 18;
    drawText(
        `Generated: ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC | Scope: ${meta.scopeLabel || "Organization"}`,
        40,
        y,
        9,
        false,
        rgb(0.36, 0.4, 0.45)
    );
    y -= 26;

    const s = reportData.summary || {};
    drawText(
        `Reviews: ${s.total_reviews || 0}  |  Released: ${s.released_reviews || 0}  |  Avg Score: ${s.avg_review_score ?? "N/A"}  |  Goals: ${s.total_goals || 0}  |  Avg Goal Progress: ${s.avg_goal_progress ?? 0}%`,
        40,
        y,
        10,
        true,
        rgb(0.16, 0.47, 0.78)
    );
    y -= 24;

    // Table Header
    const cols = [
        { label: "Employee", x: 40 },
        { label: "Department", x: 185 },
        { label: "Manager", x: 310 },
        { label: "Cycle", x: 430 },
        { label: "Status", x: 560 },
        { label: "Score", x: 675 },
        { label: "Goals %", x: 740 }
    ];
    cols.forEach((c) => drawText(c.label, c.x, y, 9, true));
    y -= 14;

    const rows = reportData.employees || [];
    for (const row of rows) {
        if (y < 45) {
            page = pdfDoc.addPage([842, 595]);
            y = height - 45;
            cols.forEach((c) => drawText(c.label, c.x, y, 9, true));
            y -= 14;
        }
        const score = row.calibrated_score ?? row.calculated_score ?? "-";
        drawText(String(row.employee_name || "").slice(0, 24), 40, y, 8.5);
        drawText(String(row.department_name || "-").slice(0, 20), 185, y, 8.5);
        drawText(String(row.manager_name || "-").slice(0, 20), 310, y, 8.5);
        drawText(String(row.cycle_name || "-").slice(0, 22), 430, y, 8.5);
        drawText(String(row.status || "-").slice(0, 18), 560, y, 8.5);
        drawText(String(score), 675, y, 8.5);
        drawText(`${row.avg_goal_progress ?? 0}%`, 740, y, 8.5);
        y -= 14;
    }

    const bytes = await pdfDoc.save();
    return Buffer.from(bytes);
};

module.exports = {
    buildPerformanceExcelBuffer,
    buildPerformancePdfBuffer
};
