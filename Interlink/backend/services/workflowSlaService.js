const db = require("../config/db.js");
const { safeJsonParse } = require("../models/workflowModel.js");
const { notifyUser } = require("../models/notificationModel.js");
const {
    getUserSummary,
    resolveSingleApproverType,
    checkSeparationOfDuties
} = require("./workflowResolverService.js");
const { logWorkflowAudit } = require("./workflowEngineService.js");

let lastSweepAt = 0;
const SWEEP_INTERVAL_MS = 60 * 1000; // Run workflow SLA & escalation checks every 60 seconds

/**
 * Send persistent notification to target users.
 */
const notifyWorkflowStakeholders = async ({
    io = null,
    organizationId = 1,
    companyId = 1,
    userIds = [],
    type = "workflow_alert",
    title,
    message,
    instanceId,
    deepLink = null
}) => {
    const uniqueIds = [...new Set(userIds.filter(Boolean).map((id) => Number(id)))];
    const resolvedDeepLink = deepLink || `/workflows/requests/${instanceId}`;

    for (const userId of uniqueIds) {
        await notifyUser({
            io,
            organization_id: organizationId,
            company_id: companyId,
            user_id: userId,
            type,
            title,
            message,
            source_type: "workflow_instance",
            source_id: instanceId,
            deep_link: resolvedDeepLink
        });
    }
};

/**
 * Resolve an SoD-compliant escalation target user for an overdue workflow step.
 */
const resolveEscalationTarget = async ({
    organizationId,
    companyId,
    instance,
    stepConfig = {},
    sodPolicy = {},
    conn = db
}) => {
    const escalation = stepConfig.escalation || {};
    const requester = await getUserSummary(instance.requester_id, conn);
    const payload = safeJsonParse(instance.payload_snapshot_json, {});

    const excludeIds = [];
    if (sodPolicy?.block_self_approval !== false && instance.requester_id) {
        excludeIds.push(Number(instance.requester_id));
    }
    if (sodPolicy?.block_repeat_approver_across_steps !== false) {
        const [priorRows] = await conn.execute(
            `SELECT DISTINCT acted_by FROM workflow_step_tasks
             WHERE instance_id = ? AND status = 'APPROVED' AND acted_by IS NOT NULL`,
            [instance.id]
        );
        for (const r of priorRows) {
            excludeIds.push(Number(r.acted_by));
        }
    }

    const candidates = [];
    if (escalation.target_user_id) {
        candidates.push({ approver_type: "SPECIFIC_USER", user_id: escalation.target_user_id });
    }
    if (escalation.target_type) {
        candidates.push({
            approver_type: escalation.target_type,
            user_type_id: escalation.target_role_id || null
        });
    }
    candidates.push({ approver_type: "DEPARTMENT_HEAD" });
    candidates.push({ approver_type: "ADMIN_USER" });

    for (const spec of candidates) {
        const resolved = await resolveSingleApproverType({
            approverType: spec.approver_type,
            spec,
            organizationId,
            companyId,
            requester,
            payload,
            excludeUserIds: excludeIds,
            conn
        });

        if (resolved?.assigned_user_id) {
            const sod = await checkSeparationOfDuties({
                instanceId: instance.id,
                requesterId: instance.requester_id,
                actorId: resolved.assigned_user_id,
                sodPolicy,
                conn
            });
            if (sod.allowed) {
                return resolved.assigned_user_id;
            }
        }
    }

    return null;
};

/**
 * Periodic Workflow SLA warning and breach escalation sweep.
 */
const runWorkflowSlaSweep = async (io = null, force = false) => {
    const nowMs = Date.now();
    if (!force && nowMs - lastSweepAt < SWEEP_INTERVAL_MS) {
        return;
    }
    lastSweepAt = nowMs;

    try {
        // Process SLA breaches & auto-escalations
        const [breachedSteps] = await db.execute(`
            SELECT wis.id AS step_id, wis.instance_id, wis.step_order, wis.step_name,
                   wis.sla_due_at, wi.*
            FROM (
                SELECT id, instance_id, step_order, step_name, sla_due_at
                FROM workflow_instance_steps
                WHERE status = 'ACTIVE'
                  AND escalated_at IS NULL
                  AND sla_due_at IS NOT NULL
                  AND sla_due_at <= NOW()
                LIMIT 50
            ) wis
            JOIN workflow_instances wi ON wi.id = wis.instance_id
            WHERE wi.status IN ('IN_PROGRESS', 'ESCALATED')
        `);

        for (const item of breachedSteps) {
            const conn = await db.getConnection();
            let notificationPayload = null;

            try {
                await conn.beginTransaction();

                const [stepLock] = await conn.execute(
                    `SELECT * FROM workflow_instance_steps WHERE id = ? AND status = 'ACTIVE' AND escalated_at IS NULL FOR UPDATE`,
                    [item.step_id]
                );
                if (stepLock.length === 0) {
                    await conn.rollback();
                    continue;
                }

                const frozen = safeJsonParse(item.frozen_definition_json, {});
                const stepsCfg = Array.isArray(frozen.steps_json) ? frozen.steps_json : [];
                const stepCfg = stepsCfg.find((s) => Number(s.step_order) === Number(item.step_order)) || {};
                const escalationCfg = stepCfg.escalation || {};
                const escalationEnabled = escalationCfg.enabled !== false;
                const action = String(escalationCfg.action || "NOTIFY_MANAGER").toUpperCase();

                const [pendingTasks] = await conn.execute(
                    `SELECT * FROM workflow_step_tasks WHERE step_id = ? AND status = 'PENDING' FOR UPDATE`,
                    [item.step_id]
                );
                const originalAssigneeIds = pendingTasks.map((t) => t.assigned_user_id).filter(Boolean);

                let targetUserId = null;
                if (escalationEnabled) {
                    targetUserId = await resolveEscalationTarget({
                        organizationId: item.organization_id,
                        companyId: item.company_id,
                        instance: item,
                        stepConfig: stepCfg,
                        sodPolicy: frozen.sod_policy_json || {},
                        conn
                    });
                }

                if (
                    escalationEnabled &&
                    targetUserId &&
                    (action === "REASSIGN_TO_ESCALATION_USER" || action === "ESCALATE_TO_ROLE")
                ) {
                    for (const pt of pendingTasks) {
                        await conn.execute(
                            `UPDATE workflow_step_tasks
                             SET status = 'REASSIGNED',
                                 acted_at = NOW(),
                                 decision_comment = 'Auto-escalated due to SLA breach.'
                             WHERE id = ?`,
                            [pt.id]
                        );
                    }

                    await conn.execute(
                        `INSERT INTO workflow_step_tasks
                         (instance_id, step_id, branch_key, assigned_user_id, assigned_role_id, approver_source_type,
                          original_assignee_id, approval_limit_applied, status)
                         VALUES (?, ?, 'sla_escalation', ?, NULL, 'SLA_ESCALATION', ?, ?, 'PENDING')`,
                        [
                            item.instance_id,
                            item.step_id,
                            targetUserId,
                            originalAssigneeIds[0] || null,
                            stepCfg.max_approval_amount ?? null
                        ]
                    );
                }

                await conn.execute(
                    `UPDATE workflow_instance_steps SET escalated_at = NOW() WHERE id = ?`,
                    [item.step_id]
                );

                const prevInstanceStatus = item.status;
                if (escalationEnabled) {
                    await conn.execute(
                        `UPDATE workflow_instances SET status = 'ESCALATED' WHERE id = ? AND status = 'IN_PROGRESS'`,
                        [item.instance_id]
                    );
                }

                await logWorkflowAudit({
                    organizationId: item.organization_id,
                    companyId: item.company_id,
                    instanceId: item.instance_id,
                    stepId: item.step_id,
                    actorId: null,
                    actionType: "ESCALATED",
                    fromStatus: prevInstanceStatus,
                    toStatus: escalationEnabled ? "ESCALATED" : prevInstanceStatus,
                    comment: escalationEnabled && targetUserId
                        ? `SLA breached on '${item.step_name}'. Escalated (${action}) to user #${targetUserId}.`
                        : `SLA breached on '${item.step_name}'.`,
                    metadata: {
                        escalation_action: action,
                        escalated_to_user_id: targetUserId,
                        sla_due_at: item.sla_due_at
                    },
                    conn
                });

                await conn.commit();

                notificationPayload = {
                    notifyIds: [targetUserId, ...originalAssigneeIds, item.requester_id].filter(Boolean),
                    targetUserId
                };
            } catch (txErr) {
                await conn.rollback();
                console.error(`[WorkflowSla] Escalation failed for step #${item.step_id}:`, txErr.message);
            } finally {
                conn.release();
            }

            if (notificationPayload) {
                await notifyWorkflowStakeholders({
                    io,
                    organizationId: item.organization_id,
                    companyId: item.company_id,
                    userIds: notificationPayload.notifyIds,
                    type: "workflow_escalated",
                    title: `SLA Escalated: ${item.instance_code}`,
                    message: `Stage "${item.step_name}" for "${item.request_title}" breached its SLA deadline and has been escalated.`,
                    instanceId: item.instance_id
                });
            }
        }
    } catch (err) {
        if (err.code !== "ER_NO_SUCH_TABLE") {
            console.error("[WorkflowSla] SLA sweep warning:", err.message);
        }
    }
};

module.exports = {
    notifyWorkflowStakeholders,
    resolveEscalationTarget,
    runWorkflowSlaSweep
};
