const db = require("../config/db.js");
const { safeJsonParse, getDefaultQueueAgents } = require("../models/ticketModel.js");

/**
 * Evaluate assignment rules and queue distribution strategies for a new or re-routed ticket
 */
const evaluateTicketRouting = async ({
    tenantId = 1,
    companyId = 1,
    categoryId = null,
    priority = "medium",
    subject = "",
    description = "",
    requesterDepartmentId = null,
    explicitQueueId = null,
    explicitAssigneeId = null,
    explicitSlaPolicyId = null
}) => {
    let resolvedQueueId = explicitQueueId ? Number(explicitQueueId) : null;
    let resolvedAssigneeId = explicitAssigneeId ? Number(explicitAssigneeId) : null;
    let resolvedPriority = priority || "medium";
    let resolvedSlaPolicyId = explicitSlaPolicyId ? Number(explicitSlaPolicyId) : null;
    const matchedRuleNames = [];
    const autoLabelIds = new Set();

    // 1. Evaluate active assignment rules ordered by priority_order ASC
    const [rules] = await db.execute(
        `SELECT * FROM ticket_assignment_rules
         WHERE tenant_id = ? AND company_id = ? AND is_active = 1
         ORDER BY priority_order ASC, id ASC`,
        [tenantId, companyId]
    );

    const searchableText = `${subject || ""} ${description || ""}`.toLowerCase();

    for (const rule of rules) {
        const cond = safeJsonParse(rule.conditions_json, {}) || {};
        const actions = safeJsonParse(rule.actions_json, {}) || {};

        let matches = true;

        if (cond.category_id && Number(cond.category_id) !== Number(categoryId)) {
            matches = false;
        }
        if (matches && cond.priority && String(cond.priority).toLowerCase() !== String(resolvedPriority).toLowerCase()) {
            matches = false;
        }
        if (matches && cond.requester_department_id && Number(cond.requester_department_id) !== Number(requesterDepartmentId)) {
            matches = false;
        }
        if (matches && Array.isArray(cond.keywords) && cond.keywords.length > 0) {
            const hasKw = cond.keywords.some((kw) => {
                const clean = String(kw || "").trim().toLowerCase();
                return clean && searchableText.includes(clean);
            });
            if (!hasKw) matches = false;
        }

        if (!matches) continue;

        matchedRuleNames.push(rule.name);

        if (!resolvedQueueId && actions.queue_id) {
            resolvedQueueId = Number(actions.queue_id);
        }
        if (!resolvedAssigneeId && actions.assignee_id) {
            resolvedAssigneeId = Number(actions.assignee_id);
        }
        if (actions.priority && !explicitQueueId) {
            resolvedPriority = actions.priority;
        }
        if (!resolvedSlaPolicyId && actions.sla_policy_id) {
            resolvedSlaPolicyId = Number(actions.sla_policy_id);
        }
        if (Array.isArray(actions.label_ids)) {
            for (const lid of actions.label_ids) {
                if (Number(lid)) autoLabelIds.add(Number(lid));
            }
        }
    }

    // 2. Category defaults fallback
    let categoryRow = null;
    if (categoryId) {
        const [catRows] = await db.execute(
            "SELECT * FROM ticket_categories WHERE id = ? AND tenant_id = ? AND company_id = ? LIMIT 1",
            [categoryId, tenantId, companyId]
        );
        if (catRows.length > 0) {
            categoryRow = catRows[0];
            if (!resolvedQueueId && categoryRow.default_queue_id) {
                resolvedQueueId = categoryRow.default_queue_id;
            }
            if (!resolvedSlaPolicyId && categoryRow.default_sla_policy_id) {
                resolvedSlaPolicyId = categoryRow.default_sla_policy_id;
            }
        }
    }

    // 3. Company default queue fallback
    if (!resolvedQueueId) {
        const [defQueues] = await db.execute(
            `SELECT id FROM ticket_queues
             WHERE tenant_id = ? AND company_id = ? AND is_active = 1
             ORDER BY is_default DESC, id ASC LIMIT 1`,
            [tenantId, companyId]
        );
        if (defQueues.length > 0) {
            resolvedQueueId = defQueues[0].id;
        }
    }

    // 4. Queue auto-assignment (round_robin / least_loaded / manual default) if assignee not set
    let assignedTeamId = null;
    let autoAssignWarning = null;
    if (resolvedQueueId) {
        const [qRows] = await db.execute(
            "SELECT * FROM ticket_queues WHERE id = ? AND is_active = 1 LIMIT 1",
            [resolvedQueueId]
        );
        if (qRows.length > 0) {
            const queue = qRows[0];
            assignedTeamId = queue.department_id || null;

            if (!resolvedAssigneeId) {
                resolvedAssigneeId = await pickAssigneeFromQueue(queue);
                const isAutoStrategy = queue.assignment_strategy === "round_robin" || queue.assignment_strategy === "least_loaded";
                if (!resolvedAssigneeId && isAutoStrategy) {
                    const strategyLabel = queue.assignment_strategy === "round_robin" ? "Round Robin" : "Least Loaded";
                    autoAssignWarning = `Queue "${queue.name}" uses ${strategyLabel} auto-assign but has 0 available agents; ticket was left unassigned.`;
                }
            }
        }
    }

    return {
        queueId: resolvedQueueId,
        assigneeId: resolvedAssigneeId,
        assignedTeamId,
        priority: resolvedPriority,
        slaPolicyId: resolvedSlaPolicyId,
        autoLabelIds: Array.from(autoLabelIds),
        matchedRuleNames,
        autoAssignWarning
    };
};

/**
 * Pick an available agent from a queue based on its assignment strategy
 */
const pickAssigneeFromQueue = async (queue) => {
    if (!queue) return null;

    if (queue.assignment_strategy === "manual") {
        return queue.default_assignee_id || null;
    }

    if (queue.assignment_strategy === "round_robin") {
        const [members] = await db.execute(
            `SELECT tqm.id, tqm.user_id
             FROM ticket_queue_members tqm
             JOIN users u ON u.id = tqm.user_id AND u.active = 1
             WHERE tqm.queue_id = ? AND tqm.is_available = 1
             ORDER BY COALESCE(tqm.last_assigned_at, '1970-01-01 00:00:00') ASC, tqm.id ASC
             LIMIT 1`,
            [queue.id]
        );
        if (members.length > 0) {
            await db.execute(
                "UPDATE ticket_queue_members SET last_assigned_at = NOW() WHERE id = ?",
                [members[0].id]
            );
            return members[0].user_id;
        }
        if (queue.default_assignee_id) return queue.default_assignee_id;
        const fallbackAgents = await getDefaultQueueAgents(queue.tenant_id || 1, queue.company_id || 1);
        return fallbackAgents[0]?.id || null;
    }

    if (queue.assignment_strategy === "least_loaded") {
        const [members] = await db.execute(
            `SELECT tqm.id, tqm.user_id,
                    (SELECT COUNT(*) FROM tickets t
                     WHERE t.assignee_id = tqm.user_id
                       AND t.deleted_at IS NULL
                       AND t.status IN ('open', 'in_progress', 'pending_requester', 'escalated')) AS active_count
             FROM ticket_queue_members tqm
             JOIN users u ON u.id = tqm.user_id AND u.active = 1
             WHERE tqm.queue_id = ? AND tqm.is_available = 1
             ORDER BY active_count ASC, COALESCE(tqm.last_assigned_at, '1970-01-01 00:00:00') ASC, tqm.id ASC
             LIMIT 1`,
            [queue.id]
        );
        if (members.length > 0) {
            await db.execute(
                "UPDATE ticket_queue_members SET last_assigned_at = NOW() WHERE id = ?",
                [members[0].id]
            );
            return members[0].user_id;
        }
        if (queue.default_assignee_id) return queue.default_assignee_id;
        const fallbackAgents = await getDefaultQueueAgents(queue.tenant_id || 1, queue.company_id || 1);
        return fallbackAgents[0]?.id || null;
    }

    return queue.default_assignee_id || null;
};

module.exports = {
    evaluateTicketRouting,
    pickAssigneeFromQueue
};
