const db = require("../config/db.js");
const { safeJsonParse } = require("../models/ticketModel.js");

/**
 * Resolve the most specific active SLA policy for a ticket
 * Priority order: explicitPolicyId -> (category + priority) -> (priority) -> (category + 'all') -> default
 */
const resolveSlaPolicy = async ({
    tenantId = 1,
    companyId = 1,
    categoryId = null,
    priority = "medium",
    explicitPolicyId = null
}) => {
    if (explicitPolicyId) {
        const [rows] = await db.execute(
            "SELECT * FROM ticket_sla_policies WHERE id = ? AND tenant_id = ? AND company_id = ? AND is_active = 1 LIMIT 1",
            [explicitPolicyId, tenantId, companyId]
        );
        if (rows.length > 0) return rows[0];
    }

    const [policies] = await db.execute(
        `SELECT * FROM ticket_sla_policies
         WHERE tenant_id = ? AND company_id = ? AND is_active = 1
         ORDER BY is_default DESC, id ASC`,
        [tenantId, companyId]
    );

    if (policies.length === 0) return null;

    // Score specificity
    let best = null;
    let bestScore = -1;
    for (const p of policies) {
        const catMatches = p.category_id === null || Number(p.category_id) === Number(categoryId);
        const prioMatches = p.priority === "all" || p.priority === priority;
        if (!catMatches || !prioMatches) continue;

        let score = 0;
        if (p.category_id !== null && Number(p.category_id) === Number(categoryId)) score += 4;
        if (p.priority !== "all" && p.priority === priority) score += 2;
        if (p.is_default) score += 1;

        if (score > bestScore) {
            bestScore = score;
            best = p;
        }
    }

    return best || policies.find((p) => p.is_default) || policies[0];
};

/**
 * Add minutes to a date, optionally respecting business hours
 * business_hours_json shape: { startHour: 9, endHour: 18, workDays: [1,2,3,4,5] }
 */
const addSlaMinutes = (startDate, totalMinutes, policy = null) => {
    const start = new Date(startDate || Date.now());
    const mins = Math.max(1, parseInt(totalMinutes, 10) || 60);

    if (!policy || !policy.business_hours_only) {
        return new Date(start.getTime() + mins * 60000);
    }

    const cfg = safeJsonParse(policy.business_hours_json, null) || {};
    const startHour = Number.isFinite(Number(cfg.startHour)) ? Number(cfg.startHour) : 9;
    const endHour = Number.isFinite(Number(cfg.endHour)) ? Number(cfg.endHour) : 18;
    const workDays = Array.isArray(cfg.workDays) && cfg.workDays.length > 0 ? cfg.workDays.map(Number) : [1, 2, 3, 4, 5];

    if (endHour <= startHour) {
        return new Date(start.getTime() + mins * 60000);
    }

    let cursor = new Date(start.getTime());
    let remaining = mins;
    let safetyCounter = 0;

    while (remaining > 0 && safetyCounter < 365 * 24) {
        safetyCounter += 1;
        const day = cursor.getDay(); // 0=Sun..6=Sat
        if (!workDays.includes(day)) {
            cursor.setDate(cursor.getDate() + 1);
            cursor.setHours(startHour, 0, 0, 0);
            continue;
        }

        const windowStart = new Date(cursor);
        windowStart.setHours(startHour, 0, 0, 0);
        const windowEnd = new Date(cursor);
        windowEnd.setHours(endHour, 0, 0, 0);

        if (cursor < windowStart) {
            cursor = windowStart;
        }
        if (cursor >= windowEnd) {
            cursor.setDate(cursor.getDate() + 1);
            cursor.setHours(startHour, 0, 0, 0);
            continue;
        }

        const availMinutes = Math.floor((windowEnd.getTime() - cursor.getTime()) / 60000);
        if (remaining <= availMinutes) {
            cursor = new Date(cursor.getTime() + remaining * 60000);
            remaining = 0;
        } else {
            remaining -= availMinutes;
            cursor.setDate(cursor.getDate() + 1);
            cursor.setHours(startHour, 0, 0, 0);
        }
    }

    return cursor;
};

/**
 * Compute initial SLA deadlines from policy
 */
const computeSlaDeadlines = (policy, baseDate = new Date()) => {
    if (!policy) {
        return {
            sla_policy_id: null,
            first_response_due_at: new Date(baseDate.getTime() + 240 * 60000),
            resolution_due_at: new Date(baseDate.getTime() + 1440 * 60000)
        };
    }

    return {
        sla_policy_id: policy.id,
        first_response_due_at: addSlaMinutes(baseDate, policy.first_response_minutes, policy),
        resolution_due_at: addSlaMinutes(baseDate, policy.resolution_minutes, policy)
    };
};

/**
 * Resolve escalation target user ID for a ticket & SLA policy
 */
const resolveEscalationTarget = async (ticket, policy = null) => {
    const role = policy?.escalate_to_role || "queue_lead";

    if (role === "specific_user" && policy?.escalate_to_user_id) {
        return policy.escalate_to_user_id;
    }

    if (ticket.queue_id) {
        const [qRows] = await db.execute(
            "SELECT escalation_user_id, default_assignee_id, department_id FROM ticket_queues WHERE id = ? LIMIT 1",
            [ticket.queue_id]
        );
        if (qRows.length > 0) {
            const q = qRows[0];
            if (role === "queue_lead") {
                const [leads] = await db.execute(
                    `SELECT user_id FROM ticket_queue_members
                     WHERE queue_id = ? AND member_role = 'lead' AND is_available = 1
                     ORDER BY id ASC LIMIT 1`,
                    [ticket.queue_id]
                );
                if (leads.length > 0) return leads[0].user_id;
                if (q.escalation_user_id) return q.escalation_user_id;
            }
            if (q.escalation_user_id) return q.escalation_user_id;

            if (role === "department_head" && q.department_id) {
                const [deptUsers] = await db.execute(
                    `SELECT user_id FROM user_departments
                     WHERE department_id = ? AND department_role = 'ADMIN'
                     LIMIT 1`,
                    [q.department_id]
                );
                if (deptUsers.length > 0) return deptUsers[0].user_id;
            }
        }
    }

    // Fallback: company admin
    const [admins] = await db.execute(
        `SELECT id FROM users
         WHERE company_id = ? AND active = 1 AND role IN ('admin', 'super_admin', 'super admin')
         ORDER BY id ASC LIMIT 1`,
        [ticket.company_id || 1]
    );
    return admins.length > 0 ? admins[0].id : null;
};

module.exports = {
    resolveSlaPolicy,
    addSlaMinutes,
    computeSlaDeadlines,
    resolveEscalationTarget
};
