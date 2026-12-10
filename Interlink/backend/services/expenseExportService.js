const db = require("../config/db.js");

const buildAccountingExportRows = async ({
    organizationId = 1,
    companyId = 1,
    status = null,
    reimbursementStatus = null,
    dateFrom = null,
    dateTo = null,
    claimIds = null,
    departmentId = null,
    categoryId = null,
    projectId = null
}) => {
    const where = [
        "ec.organization_id = ?",
        "ec.company_id = ?",
        "ec.deleted_at IS NULL",
        "ec.status IN ('FINANCE_REVIEW', 'APPROVED', 'REIMBURSEMENT_PROCESSING', 'PAID')"
    ];
    const params = [organizationId, companyId];

    if (status) {
        where.push("ec.status = ?");
        params.push(status);
    }
    if (reimbursementStatus) {
        where.push("ec.reimbursement_status = ?");
        params.push(reimbursementStatus);
    }
    if (dateFrom) {
        where.push("eci.expense_date >= ?");
        params.push(dateFrom);
    }
    if (dateTo) {
        where.push("eci.expense_date <= ?");
        params.push(dateTo);
    }
    if (departmentId) {
        where.push("ec.department_id = ?");
        params.push(departmentId);
    }
    if (categoryId) {
        where.push("eci.category_id = ?");
        params.push(categoryId);
    }
    if (projectId) {
        where.push("eci.project_id = ?");
        params.push(projectId);
    }
    if (Array.isArray(claimIds) && claimIds.length > 0) {
        const placeholders = claimIds.map(() => "?").join(", ");
        where.push(`ec.id IN (${placeholders})`);
        params.push(...claimIds.map(Number));
    }

    const [rows] = await db.execute(
        `SELECT
            ec.id AS claim_id,
            ec.claim_code,
            ec.title AS claim_title,
            ec.status AS claim_status,
            ec.reimbursement_status,
            ec.payment_method,
            ec.payment_reference,
            ec.approved_at,
            ec.paid_at,
            ec.base_currency,
            u.name AS employee_name,
            u.employee_code,
            u.email AS employee_email,
            d.department_name,
            d.cost_center_code,
            eci.line_number,
            eci.line_type,
            eci.expense_date,
            cat.name AS category_name,
            cat.code AS category_code,
            cat.gl_account_code,
            p.code AS project_code,
            p.name AS project_name,
            t.task_code,
            eci.is_billable,
            eci.merchant_name,
            eci.description AS line_description,
            eci.currency,
            eci.amount,
            eci.fx_rate,
            eci.base_amount
         FROM expense_claim_items eci
         JOIN expense_claims ec ON ec.id = eci.claim_id
         JOIN users u ON u.id = ec.user_id
         LEFT JOIN departments d ON d.id = ec.department_id
         LEFT JOIN expense_categories cat ON cat.id = eci.category_id
         LEFT JOIN projects p ON p.id = eci.project_id
         LEFT JOIN tasks t ON t.id = eci.task_id
         WHERE ${where.join(" AND ")}
         ORDER BY ec.id DESC, eci.line_number ASC`,
        params
    );

    return rows.map((r) => ({
        claim_id: r.claim_id,
        claim_code: r.claim_code,
        claim_title: r.claim_title,
        claim_status: r.claim_status,
        employee_name: r.employee_name,
        employee_code: r.employee_code || "",
        employee_email: r.employee_email || "",
        department: r.department_name || "",
        cost_center_code: r.cost_center_code || "",
        project_code: r.project_code || "",
        project_name: r.project_name || "",
        task_code: r.task_code || "",
        billable: r.is_billable ? "YES" : "NO",
        line_number: r.line_number,
        line_type: r.line_type,
        expense_date: r.expense_date ? new Date(r.expense_date).toISOString().slice(0, 10) : "",
        category_name: r.category_name || "",
        category_code: r.category_code || "",
        gl_account_code: r.gl_account_code || "",
        merchant_name: r.merchant_name || "",
        description: r.line_description || "",
        currency: r.currency,
        amount: Number(r.amount || 0).toFixed(2),
        fx_rate: Number(r.fx_rate || 1).toFixed(6),
        base_currency: r.base_currency,
        base_amount: Number(r.base_amount || 0).toFixed(2),
        approved_at: r.approved_at ? new Date(r.approved_at).toISOString() : "",
        reimbursement_status: r.reimbursement_status,
        payment_method: r.payment_method || "",
        payment_reference: r.payment_reference || "",
        paid_at: r.paid_at ? new Date(r.paid_at).toISOString() : ""
    }));
};

const escapeCsvField = (val) => {
    const str = val === null || val === undefined ? "" : String(val);
    if (/[",\n\r]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
};

const convertRowsToCsv = (rows, format = "CSV") => {
    if (rows.length === 0) {
        return "claim_code,employee_name,expense_date,category_name,gl_account_code,base_currency,base_amount,payment_reference\n";
    }

    if (format === "ERP_JOURNAL_CSV") {
        const headers = [
            "JournalDate",
            "Reference",
            "EmployeeCode",
            "EmployeeName",
            "CostCenter",
            "ProjectCode",
            "GLAccount",
            "LineDescription",
            "Currency",
            "DebitAmount",
            "CreditAccount",
            "CreditAmount",
            "PaymentReference"
        ];
        const lines = [headers.join(",")];
        for (const r of rows) {
            lines.push([
                r.expense_date,
                r.claim_code,
                r.employee_code,
                r.employee_name,
                r.cost_center_code || r.department,
                r.project_code,
                r.gl_account_code || r.category_code,
                `${r.category_name} - ${r.description}`,
                r.base_currency,
                r.base_amount,
                "AP-REIMBURSEMENTS",
                r.base_amount,
                r.payment_reference
            ].map(escapeCsvField).join(","));
        }
        return lines.join("\n");
    }

    const keys = Object.keys(rows[0]);
    const lines = [keys.join(",")];
    for (const r of rows) {
        lines.push(keys.map((k) => escapeCsvField(r[k])).join(","));
    }
    return lines.join("\n");
};

const recordExportAudit = async ({
    organizationId = 1,
    companyId = 1,
    format = "CSV",
    rows = [],
    exportedBy,
    filters = {}
}) => {
    const totalAmount = rows.reduce((sum, r) => sum + Number(r.base_amount || 0), 0);
    await db.execute(
        `INSERT INTO expense_exports (organization_id, company_id, export_format, record_count, total_amount, exported_by, filters_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [organizationId, companyId, format, rows.length, Number(totalAmount.toFixed(2)), exportedBy, JSON.stringify(filters)]
    );
};

module.exports = {
    buildAccountingExportRows,
    convertRowsToCsv,
    recordExportAudit
};
