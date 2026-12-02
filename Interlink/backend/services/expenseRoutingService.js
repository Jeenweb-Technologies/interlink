const db = require("../config/db.js");
const { safeJsonParse, ensureCompanyExpenseDefaults } = require("../models/expenseModel.js");
const { createAuditLog } = require("../models/auditLogModel.js");
const { getCompanyExpenseSettings } = require("./expensePolicyService.js");
const { sendEmail, wrapInterlinkTemplate } = require("./emailService.js");

const resolveApproverForStep = async ({
    step,
    claimant,
    items = [],
    organizationId = 1,
    companyId = 1,
    previousAssignedIds = new Set()
}) => {
    const type = String(step.approver_type || "REPORTING_MANAGER").toUpperCase();
    let assignedUserId = null;
    let assignedUserTypeId = null;
    let status = "PENDING";
    let stepLabel = step.label || type.replace(/_/g, " ");

    if (type === "SPECIFIC_USER" && step.user_id) {
        assignedUserId = Number(step.user_id);
    } else if (type === "USER_TYPE" && step.user_type_id) {
        assignedUserTypeId = Number(step.user_type_id);
    } else if (type === "REPORTING_MANAGER") {
        if (claimant.manager_id && Number(claimant.manager_id) !== Number(claimant.id)) {
            assignedUserId = Number(claimant.manager_id);
        } else if (step.fallback_to_dept_head !== false && claimant.department_id) {
            const [deptRows] = await db.execute(
                "SELECT head_user_id FROM departments WHERE id = ? LIMIT 1",
                [claimant.department_id]
            );
            if (deptRows[0]?.head_user_id && Number(deptRows[0].head_user_id) !== Number(claimant.id)) {
                assignedUserId = Number(deptRows[0].head_user_id);
                stepLabel = "Department Head (Manager Fallback)";
            }
        }
    } else if (type === "DEPARTMENT_HEAD") {
        const targetDeptId = claimDeptId(claimant);
        if (targetDeptId) {
            const [deptRows] = await db.execute(
                "SELECT head_user_id FROM departments WHERE id = ? LIMIT 1",
                [targetDeptId]
            );
            if (deptRows[0]?.head_user_id && Number(deptRows[0].head_user_id) !== Number(claimant.id)) {
                assignedUserId = Number(deptRows[0].head_user_id);
            } else {
                const [udRows] = await db.execute(
                    `SELECT user_id FROM user_departments
                     WHERE department_id = ? AND department_role = 'ADMIN' AND user_id <> ?
                     LIMIT 1`,
                    [targetDeptId, claimant.id]
                );
                if (udRows[0]?.user_id) assignedUserId = Number(udRows[0].user_id);
            }
        }
    } else if (type === "PROJECT_MANAGER") {
        const projectIds = [...new Set(items.map((i) => i.project_id).filter(Boolean))];
        if (projectIds.length > 0) {
            const [projRows] = await db.execute(
                "SELECT owner_id FROM projects WHERE id = ? LIMIT 1",
                [projectIds[0]]
            );
            if (projRows[0]?.owner_id && Number(projRows[0].owner_id) !== Number(claimant.id)) {
                assignedUserId = Number(projRows[0].owner_id);
            }
        }
    } else if (type === "FINANCE_REVIEWER") {
        if (step.user_id && Number(step.user_id) !== Number(claimant.id)) {
            assignedUserId = Number(step.user_id);
        } else if (step.user_type_id) {
            assignedUserTypeId = Number(step.user_type_id);
        } else {
            // Look up a user type with expense_finance permission or fallback to company admin
            const [permRows] = await db.execute(
                `SELECT utp.user_type_id
                 FROM user_type_permissions utp
                 JOIN user_types ut ON ut.id = utp.user_type_id
                 WHERE utp.master_name = 'expense_finance' AND (utp.can_write = 1 OR utp.can_update = 1)
                 LIMIT 1`
            );
            if (permRows[0]?.user_type_id) {
                assignedUserTypeId = Number(permRows[0].user_type_id);
            } else {
                const [adminRows] = await db.execute(
                    `SELECT id FROM users
                     WHERE organization_id = ? AND company_id = ? AND active = 1
                       AND role IN ('admin', 'super admin', 'super_admin') AND id <> ?
                     ORDER BY id ASC LIMIT 1`,
                    [organizationId, companyId, claimant.id]
                );
                if (adminRows[0]?.id) assignedUserId = Number(adminRows[0].id);
            }
        }
    }

    // Self-approval guard & deduplication
    if (assignedUserId && Number(assignedUserId) === Number(claimant.id)) {
        assignedUserId = null;
    }

    if (step.skip_if_same_as_previous && assignedUserId && previousAssignedIds.has(assignedUserId)) {
        status = "SKIPPED";
    } else if (!assignedUserId && !assignedUserTypeId && type !== "FINANCE_REVIEWER") {
        // If no manager/dept-head/project-lead can be resolved, skip unless required finance review
        status = "SKIPPED";
    }

    if (assignedUserId && status !== "SKIPPED") {
        previousAssignedIds.add(assignedUserId);
    }

    return {
        step_order: Number(step.step_order || 1),
        step_label: stepLabel,
        approver_type: type,
        assigned_user_id: assignedUserId,
        assigned_user_type_id: assignedUserTypeId,
        status
    };
};

function claimDeptId(claimant) {
    return claimant.department_id ? Number(claimant.department_id) : null;
}

/**
 * Evaluate approval rules and materialize approval steps for a submitted claim
 */
const buildApprovalChainForClaim = async ({
    claim,
    items = [],
    organizationId = 1,
    companyId = 1
}) => {
    await ensureCompanyExpenseDefaults(organizationId, companyId);
    const settings = await getCompanyExpenseSettings(organizationId, companyId);

    const [userRows] = await db.execute(
        `SELECT id, name, email, department_id, manager_id, user_type_id
         FROM users WHERE id = ? LIMIT 1`,
        [claim.user_id]
    );
    const claimant = userRows[0] || { id: claim.user_id, department_id: claim.department_id };

    const [rules] = await db.execute(
        `SELECT * FROM expense_approval_rules
         WHERE organization_id = ? AND company_id = ? AND is_active = 1
         ORDER BY priority_order ASC, id ASC`,
        [organizationId, companyId]
    );

    const totalBase = Number(claim.total_base_amount || 0);
    const itemCatIds = new Set(items.map((i) => Number(i.category_id)));
    const hasProjectLink = items.some((i) => Boolean(i.project_id));
    const hasOutOfPolicy = Boolean(claim.has_policy_warnings || items.some((i) => Boolean(i.is_over_limit)));

    let matchedRule = null;
    for (const rule of rules) {
        const cond = safeJsonParse(rule.conditions_json, {}) || {};
        let ok = true;

        if (cond.min_amount !== undefined && cond.min_amount !== null && totalBase < Number(cond.min_amount)) ok = false;
        if (ok && cond.max_amount !== undefined && cond.max_amount !== null && cond.max_amount !== "" && totalBase > Number(cond.max_amount)) ok = false;
        if (ok && Array.isArray(cond.department_ids) && cond.department_ids.length > 0) {
            if (!claimant.department_id || !cond.department_ids.map(Number).includes(Number(claimant.department_id))) {
                ok = false;
            }
        }
        if (ok && Array.isArray(cond.category_ids) && cond.category_ids.length > 0) {
            const ruleCats = cond.category_ids.map(Number);
            if (![...itemCatIds].some((cid) => ruleCats.includes(cid))) ok = false;
        }
        if (ok && cond.project_linked === true && !hasProjectLink) ok = false;
        if (ok && cond.out_of_policy_only === true && !hasOutOfPolicy) ok = false;

        if (ok) {
            matchedRule = rule;
            break;
        }
    }

    let rawSteps = matchedRule ? safeJsonParse(matchedRule.steps_json, []) : [];
    if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
        rawSteps = [
            { step_order: 1, approver_type: "REPORTING_MANAGER", label: "Reporting Manager", fallback_to_dept_head: true },
            { step_order: 2, approver_type: "FINANCE_REVIEWER", label: "Finance Review" }
        ];
    }

    // Ensure Finance Review step exists if company setting requires it
    if (settings.require_finance_review && !rawSteps.some((s) => String(s.approver_type).toUpperCase() === "FINANCE_REVIEWER")) {
        rawSteps.push({
            step_order: rawSteps.length + 1,
            approver_type: "FINANCE_REVIEWER",
            label: "Finance Review"
        });
    }

    // Clear old pending steps if resubmitting from scratch
    await db.execute("DELETE FROM expense_approval_steps WHERE claim_id = ?", [claim.id]);

    const previousAssignedIds = new Set();
    const materialized = [];
    for (let i = 0; i < rawSteps.length; i++) {
        const s = { ...rawSteps[i], step_order: i + 1 };
        const resolved = await resolveApproverForStep({
            step: s,
            claimant,
            items,
            organizationId,
            companyId,
            previousAssignedIds
        });
        materialized.push(resolved);
    }

    // Activate first non-skipped step
    let firstActiveStep = null;
    for (const step of materialized) {
        if (step.status !== "SKIPPED" && !firstActiveStep) {
            step.status = "ACTIVE";
            firstActiveStep = step;
        }
        await db.execute(
            `INSERT INTO expense_approval_steps
             (claim_id, step_order, step_label, approver_type, assigned_user_id, assigned_user_type_id, status)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                claim.id,
                step.step_order,
                step.step_label,
                step.approver_type,
                step.assigned_user_id,
                step.assigned_user_type_id,
                step.status
            ]
        );
    }

    let initialStatus = "IN_REVIEW";
    let currentStepOrder = firstActiveStep ? firstActiveStep.step_order : 0;
    if (!firstActiveStep) {
        initialStatus = settings.require_finance_review ? "FINANCE_REVIEW" : "APPROVED";
    } else if (firstActiveStep.approver_type === "FINANCE_REVIEWER") {
        initialStatus = "FINANCE_REVIEW";
    }

    return {
        ruleId: matchedRule ? matchedRule.id : null,
        steps: materialized,
        initialStatus,
        currentStepOrder,
        firstActiveStep
    };
};

/**
 * Recompute project actual_cost from approved/paid project expense lines when sync is enabled
 */
const syncProjectExpenseCosts = async (claimId, organizationId = 1, companyId = 1) => {
    try {
        const settings = await getCompanyExpenseSettings(organizationId, companyId);
        if (!settings.sync_project_actual_cost) return;

        const [itemProjects] = await db.execute(
            "SELECT DISTINCT project_id FROM expense_claim_items WHERE claim_id = ? AND project_id IS NOT NULL",
            [claimId]
        );
        for (const row of itemProjects) {
            const projectId = row.project_id;
            const [sumRows] = await db.execute(
                `SELECT COALESCE(SUM(eci.base_amount), 0) AS exp_total
                 FROM expense_claim_items eci
                 JOIN expense_claims ec ON ec.id = eci.claim_id
                 WHERE eci.project_id = ?
                   AND ec.deleted_at IS NULL
                   AND ec.status IN ('APPROVED', 'REIMBURSEMENT_PROCESSING', 'PAID')`,
                [projectId]
            );
            // Only update if expense total exists; store in expense_actual_cost or add cleanly
            const expTotal = Number(sumRows[0]?.exp_total || 0);
            await db.execute(
                "UPDATE projects SET actual_cost = GREATEST(actual_cost, ?) WHERE id = ?",
                [expTotal, projectId]
            );
        }
    } catch (err) {
        console.warn("[Expense Routing] syncProjectExpenseCosts warning:", err.message);
    }
};

const logExpenseHistory = async ({
    organizationId = 1,
    claimId,
    actorId,
    actorName = "System",
    deviceId = "Unknown",
    companyId = 1,
    actionType,
    stepOrder = null,
    comment = null,
    metadata = null
}) => {
    await db.execute(
        `INSERT INTO expense_audit_history
         (organization_id, claim_id, actor_id, action_type, step_order, comment, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
            organizationId,
            claimId,
            actorId,
            actionType,
            stepOrder,
            comment,
            metadata ? JSON.stringify(metadata) : null
        ]
    );

    try {
        await createAuditLog(
            actorId,
            actorName,
            deviceId,
            "Expenses",
            actionType.toLowerCase(),
            null,
            { claim_id: claimId, step_order: stepOrder, comment, ...(metadata || {}) },
            null,
            companyId
        );
    } catch (_) {}
};

const notifyExpenseStakeholder = async ({ userId, subject, headline, bodyLines = [], actionUrl = "/expenses" }) => {
    try {
        if (!userId) return;
        const [rows] = await db.execute("SELECT name, email FROM users WHERE id = ? AND active = 1 LIMIT 1", [userId]);
        if (!rows[0]?.email) return;
        const html = wrapInterlinkTemplate({
            title: subject,
            preheader: headline,
            contentHtml: `
                <h2 style="margin:0 0 12px;color:#0f172a;font-size:18px;">${headline}</h2>
                <p style="margin:0 0 12px;color:#334155;font-size:14px;">Hi ${rows[0].name},</p>
                ${bodyLines.map((l) => `<p style="margin:0 0 8px;color:#475569;font-size:13px;">${l}</p>`).join("")}
                <p style="margin:16px 0 0;font-size:12px;color:#64748b;">Open Interlink &rarr; ${actionUrl} to review details.</p>
            `
        });
        await sendEmail({
            to: rows[0].email,
            subject,
            text: `${headline}\n\n${bodyLines.join("\n")}`,
            html
        });
    } catch (err) {
        console.warn("[Expense Email] notification skipped:", err.message);
    }
};

module.exports = {
    buildApprovalChainForClaim,
    syncProjectExpenseCosts,
    logExpenseHistory,
    notifyExpenseStakeholder
};
