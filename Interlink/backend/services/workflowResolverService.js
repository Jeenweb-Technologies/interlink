const db = require("../config/db.js");
const { safeJsonParse, assertAllowedProcessType } = require("../models/workflowModel.js");

/**
 * Fetch active user profile for workflow resolution.
 */
const getUserSummary = async (userId, conn = db) => {
    if (!userId) return null;
    const [rows] = await conn.execute(
        `SELECT id, name, username, email, role, organization_id, company_id, department_id, manager_id, user_type_id, active
         FROM users
         WHERE id = ?
         LIMIT 1`,
        [userId]
    );
    return rows[0] || null;
};

/**
 * Resolve a single approver specification (REPORTING_MANAGER, DEPARTMENT_HEAD, etc.) to a user or role.
 */
const resolveSingleApproverType = async ({
    approverType,
    spec = {},
    organizationId,
    companyId,
    requester,
    payload = {},
    excludeUserIds = [],
    conn = db
}) => {
    const type = String(approverType || "").toUpperCase();
    const excluded = new Set(excludeUserIds.map((id) => Number(id)));

    switch (type) {
        case "SPECIFIC_USER": {
            const uid = Number(spec.user_id || spec.approver_id);
            if (!uid || excluded.has(uid)) return null;
            const u = await getUserSummary(uid, conn);
            if (!u || !u.active) return null;
            return { assigned_user_id: u.id, assigned_role_id: null, approver_source_type: type };
        }

        case "REPORTING_MANAGER": {
            const mgrId = Number(requester?.manager_id || 0);
            if (!mgrId || excluded.has(mgrId)) return null;
            const mgr = await getUserSummary(mgrId, conn);
            if (!mgr || !mgr.active) return null;
            return { assigned_user_id: mgr.id, assigned_role_id: null, approver_source_type: type };
        }

        case "DEPARTMENT_HEAD": {
            const deptId = Number(payload.department_id || requester?.department_id || 0);
            if (deptId) {
                const [deptRows] = await conn.execute(
                    `SELECT head_user_id FROM departments WHERE id = ? AND status = 'ACTIVE' LIMIT 1`,
                    [deptId]
                );
                const headId = Number(deptRows[0]?.head_user_id || 0);
                if (headId && !excluded.has(headId)) {
                    const headUser = await getUserSummary(headId, conn);
                    if (headUser && headUser.active) {
                        return { assigned_user_id: headUser.id, assigned_role_id: null, approver_source_type: type };
                    }
                }

                // Fallback to department ADMIN in user_departments
                const [udRows] = await conn.execute(
                    `SELECT ud.user_id
                     FROM user_departments ud
                     JOIN users u ON u.id = ud.user_id
                     WHERE ud.department_id = ? AND ud.department_role = 'ADMIN' AND u.active = 1
                     ORDER BY ud.id ASC`,
                    [deptId]
                );
                const eligibleUd = udRows.find((r) => !excluded.has(Number(r.user_id)));
                if (eligibleUd) {
                    return { assigned_user_id: eligibleUd.user_id, assigned_role_id: null, approver_source_type: type };
                }
            }
            return null;
        }

        case "PROJECT_MANAGER": {
            const projectId = Number(payload.project_id || 0);
            if (!projectId) return null;
            const [projRows] = await conn.execute(
                `SELECT owner_id FROM projects WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL LIMIT 1`,
                [projectId, organizationId]
            );
            const ownerId = Number(projRows[0]?.owner_id || 0);
            if (!ownerId || excluded.has(ownerId)) return null;
            const owner = await getUserSummary(ownerId, conn);
            if (!owner || !owner.active) return null;
            return { assigned_user_id: owner.id, assigned_role_id: null, approver_source_type: type };
        }

        case "RESOURCE_OWNER": {
            const ownerId = Number(payload.resource_owner_id || payload.document_owner_id || 0);
            if (!ownerId || excluded.has(ownerId)) return null;
            const owner = await getUserSummary(ownerId, conn);
            if (!owner || !owner.active) return null;
            return { assigned_user_id: owner.id, assigned_role_id: null, approver_source_type: type };
        }

        case "FINANCE_REVIEWER": {
            // Match users whose user_type has expense_finance read/write permission
            const [finRows] = await conn.execute(
                `SELECT u.id, u.user_type_id
                 FROM users u
                 JOIN user_type_permissions utp ON utp.user_type_id = u.user_type_id
                 WHERE u.organization_id = ? AND u.active = 1
                   AND utp.master_name = 'expense_finance'
                   AND (utp.can_read = 1 OR utp.can_write = 1)
                 ORDER BY u.id ASC`,
                [organizationId]
            );
            const eligible = finRows.find((r) => !excluded.has(Number(r.id)));
            if (eligible) {
                return {
                    assigned_user_id: eligible.id,
                    assigned_role_id: eligible.user_type_id || null,
                    approver_source_type: type
                };
            }
            return null;
        }

        case "USER_TYPE":
        case "ROLE": {
            const roleId = Number(spec.user_type_id || spec.role_id || 0);
            if (!roleId) return null;
            const [roleUsers] = await conn.execute(
                `SELECT id FROM users
                 WHERE organization_id = ? AND user_type_id = ? AND active = 1
                 ORDER BY id ASC`,
                [organizationId, roleId]
            );
            const eligible = roleUsers.find((r) => !excluded.has(Number(r.id)));
            return {
                assigned_user_id: eligible ? eligible.id : null,
                assigned_role_id: roleId,
                approver_source_type: type
            };
        }

        case "ADMIN_USER": {
            const [adminRows] = await conn.execute(
                `SELECT id FROM users
                 WHERE organization_id = ? AND active = 1 AND role IN ('admin', 'super admin')
                 ORDER BY CASE WHEN company_id = ? THEN 0 ELSE 1 END, id ASC`,
                [organizationId, companyId]
            );
            const eligible = adminRows.find((r) => !excluded.has(Number(r.id)));
            if (!eligible) return null;
            return { assigned_user_id: eligible.id, assigned_role_id: null, approver_source_type: type };
        }

        default:
            return null;
    }
};

/**
 * Resolve active delegation for a delegator if within the active date window.
 */
const resolveActiveDelegation = async ({
    organizationId,
    companyId,
    delegatorId,
    conn = db
}) => {
    if (!delegatorId) return null;

    const [rows] = await conn.execute(
        `SELECT * FROM workflow_delegations
         WHERE organization_id = ?
           AND company_id = ?
           AND delegator_id = ?
           AND NOW() BETWEEN start_at AND end_at
         ORDER BY id DESC`,
        [organizationId, companyId, delegatorId]
    );

    for (const del of rows) {
        const delegatee = await getUserSummary(del.delegatee_id, conn);
        if (delegatee && delegatee.active) {
            return del;
        }
    }

    return null;
};

/**
 * Enforce Separation of Duties (SoD) rules:
 * 1. Block self-approval (requester === actor or requester === delegator when conflicted delegation blocked).
 * 2. Block repeat approver across earlier steps in the same workflow instance.
 */
const checkSeparationOfDuties = async ({
    instanceId = null,
    requesterId,
    actorId,
    delegatedFromUserId = null,
    sodPolicy = {},
    conn = db
}) => {
    const policy = {
        block_self_approval: true,
        block_repeat_approver_across_steps: true,
        block_conflicted_delegation: true,
        ...safeJsonParse(sodPolicy, {})
    };

    if (policy.block_self_approval && Number(actorId) === Number(requesterId)) {
        return {
            allowed: false,
            code: "SOD_SELF_APPROVAL_BLOCKED",
            reason: "Separation of duties violation: requester cannot approve their own request."
        };
    }

    if (
        policy.block_conflicted_delegation &&
        delegatedFromUserId &&
        Number(delegatedFromUserId) === Number(requesterId)
    ) {
        return {
            allowed: false,
            code: "SOD_DELEGATION_CONFLICT",
            reason: "Separation of duties violation: cannot approve a request delegated by the requester."
        };
    }

    if (policy.block_repeat_approver_across_steps && instanceId) {
        const [priorRows] = await conn.execute(
            `SELECT id, step_id FROM workflow_step_tasks
             WHERE instance_id = ? AND status = 'APPROVED' AND acted_by = ?
             LIMIT 1`,
            [instanceId, actorId]
        );
        if (priorRows.length > 0) {
            return {
                allowed: false,
                code: "SOD_CROSS_STEP_CONFLICT",
                reason: "Separation of duties violation: an approver who approved an earlier step cannot approve another step on the same request."
            };
        }
    }

    return { allowed: true };
};

/**
 * Enforce step-level, delegation-level, and org-wide approval limits for an actor.
 */
const checkApprovalLimit = async ({
    organizationId,
    companyId,
    actorId,
    processType,
    stepConfig = {},
    taskLimitOverride = null,
    requestAmount = null,
    requestQuantity = null,
    conn = db
}) => {
    const normalizedProcess = assertAllowedProcessType(processType);
    const actor = await getUserSummary(actorId, conn);
    if (!actor) {
        return { allowed: false, reason: "Approver account not found or inactive." };
    }

    // 1. Check step-level cap
    if (
        requestAmount !== null &&
        requestAmount !== undefined &&
        stepConfig.max_approval_amount !== null &&
        stepConfig.max_approval_amount !== undefined &&
        Number(requestAmount) > Number(stepConfig.max_approval_amount)
    ) {
        return {
            allowed: false,
            appliedLimit: Number(stepConfig.max_approval_amount),
            reason: `Request amount (${requestAmount}) exceeds step approval limit (${stepConfig.max_approval_amount}).`
        };
    }

    if (
        requestQuantity !== null &&
        requestQuantity !== undefined &&
        stepConfig.max_approval_quantity !== null &&
        stepConfig.max_approval_quantity !== undefined &&
        Number(requestQuantity) > Number(stepConfig.max_approval_quantity)
    ) {
        return {
            allowed: false,
            appliedLimit: Number(stepConfig.max_approval_quantity),
            reason: `Request quantity (${requestQuantity}) exceeds step approval limit (${stepConfig.max_approval_quantity}).`
        };
    }

    // 2. Check delegation/task-level cap
    if (
        taskLimitOverride !== null &&
        taskLimitOverride !== undefined &&
        requestAmount !== null &&
        requestAmount !== undefined &&
        Number(requestAmount) > Number(taskLimitOverride)
    ) {
        return {
            allowed: false,
            appliedLimit: Number(taskLimitOverride),
            reason: `Request amount (${requestAmount}) exceeds delegated approval limit (${taskLimitOverride}).`
        };
    }

    // 3. Check configured workflow_approval_limits (USER priority > USER_TYPE priority)
    const [limitRows] = await conn.execute(
        `SELECT * FROM workflow_approval_limits
         WHERE organization_id = ?
           AND company_id = ?
           AND process_type = ?
           AND is_active = 1
           AND (
               (scope_type = 'USER' AND scope_id = ?)
               OR (scope_type = 'USER_TYPE' AND scope_id = ?)
           )
         ORDER BY FIELD(scope_type, 'USER', 'USER_TYPE') ASC
         LIMIT 1`,
        [organizationId, companyId, normalizedProcess, actor.id, actor.user_type_id || 0]
    );

    if (limitRows.length > 0) {
        const cap = limitRows[0];
        if (
            cap.max_amount !== null &&
            cap.max_amount !== undefined &&
            requestAmount !== null &&
            requestAmount !== undefined &&
            Number(requestAmount) > Number(cap.max_amount)
        ) {
            return {
                allowed: false,
                appliedLimit: Number(cap.max_amount),
                reason: `Request amount (${requestAmount}) exceeds your configured ${cap.scope_type} approval limit (${cap.max_amount} ${cap.currency}).`
            };
        }
        if (
            cap.max_hours !== null &&
            cap.max_hours !== undefined &&
            requestQuantity !== null &&
            requestQuantity !== undefined &&
            Number(requestQuantity) > Number(cap.max_hours)
        ) {
            return {
                allowed: false,
                appliedLimit: Number(cap.max_hours),
                reason: `Request hours (${requestQuantity}) exceed your configured approval limit (${cap.max_hours} hrs).`
            };
        }
        return {
            allowed: true,
            appliedLimit: cap.max_amount !== null ? Number(cap.max_amount) : null
        };
    }

    return {
        allowed: true,
        appliedLimit: stepConfig.max_approval_amount ?? taskLimitOverride ?? null
    };
};

/**
 * Resolve all assignee branches for a step, applying fallback, active delegations, and SoD guards.
 */
const resolveStepAssignees = async ({
    organizationId,
    companyId,
    instanceId = null,
    processType,
    requesterId,
    stepConfig,
    payload = {},
    sodPolicy = {},
    requestAmount = null,
    conn = db
}) => {
    const requester = await getUserSummary(requesterId, conn);
    const assignees = Array.isArray(stepConfig.assignees) && stepConfig.assignees.length > 0
        ? stepConfig.assignees
        : [{ branch_key: "default", approver_type: "REPORTING_MANAGER", fallback_type: "DEPARTMENT_HEAD" }];

    const excludedIds = [];
    if (sodPolicy?.block_self_approval !== false && requesterId) {
        excludedIds.push(Number(requesterId));
    }
    if (sodPolicy?.block_repeat_approver_across_steps !== false && instanceId) {
        const [priorRows] = await conn.execute(
            `SELECT DISTINCT acted_by FROM workflow_step_tasks
             WHERE instance_id = ? AND status = 'APPROVED' AND acted_by IS NOT NULL`,
            [instanceId]
        );
        for (const r of priorRows) {
            excludedIds.push(Number(r.acted_by));
        }
    }

    const resolvedTasks = [];

    for (let idx = 0; idx < assignees.length; idx++) {
        const spec = assignees[idx];
        const branchKey = spec.branch_key || `branch_${idx + 1}`;

        let candidate = await resolveSingleApproverType({
            approverType: spec.approver_type,
            spec,
            organizationId,
            companyId,
            requester,
            payload,
            excludeUserIds: excludedIds,
            conn
        });

        // Try fallback chain if primary unresolved or conflicted
        if (!candidate && spec.fallback_type) {
            candidate = await resolveSingleApproverType({
                approverType: spec.fallback_type,
                spec,
                organizationId,
                companyId,
                requester,
                payload,
                excludeUserIds: excludedIds,
                conn
            });
        }

        // Final admin fallback so a workflow never strands with zero assignees
        if (!candidate && spec.approver_type !== "ADMIN_USER" && spec.fallback_type !== "ADMIN_USER") {
            candidate = await resolveSingleApproverType({
                approverType: "ADMIN_USER",
                spec,
                organizationId,
                companyId,
                requester,
                payload,
                excludeUserIds: excludedIds,
                conn
            });
        }

        if (!candidate) {
            resolvedTasks.push({
                branch_key: branchKey,
                assigned_user_id: null,
                assigned_role_id: null,
                approver_source_type: spec.approver_type || "UNRESOLVED",
                original_assignee_id: null,
                delegated_from_user_id: null,
                delegation_id: null,
                approval_limit_applied: stepConfig.max_approval_amount ?? null,
                sod_conflict: true,
                sod_reason: "No eligible non-conflicted approver could be resolved."
            });
            continue;
        }

        let finalUserId = candidate.assigned_user_id;
        const originalAssigneeId = candidate.assigned_user_id;
        let delegatedFromUserId = null;
        let delegationId = null;
        const approvalLimitApplied = stepConfig.max_approval_amount ?? null;

        // Check active delegation if resolved to a specific user
        if (finalUserId) {
            const activeDelegation = await resolveActiveDelegation({
                organizationId,
                companyId,
                delegatorId: finalUserId,
                conn
            });

            if (activeDelegation) {
                const delSod = await checkSeparationOfDuties({
                    instanceId,
                    requesterId,
                    actorId: activeDelegation.delegatee_id,
                    delegatedFromUserId: finalUserId,
                    sodPolicy,
                    conn
                });
                if (delSod.allowed) {
                    delegatedFromUserId = finalUserId;
                    finalUserId = activeDelegation.delegatee_id;
                    delegationId = activeDelegation.id;
                }
            }
        }

        // Verify SoD on final assignee
        let sodConflict = false;
        let sodReason = null;
        if (finalUserId) {
            const sod = await checkSeparationOfDuties({
                instanceId,
                requesterId,
                actorId: finalUserId,
                delegatedFromUserId,
                sodPolicy,
                conn
            });
            if (!sod.allowed) {
                sodConflict = true;
                sodReason = sod.reason;
            }
        }

        resolvedTasks.push({
            branch_key: branchKey,
            assigned_user_id: finalUserId,
            assigned_role_id: candidate.assigned_role_id || null,
            approver_source_type: candidate.approver_source_type,
            original_assignee_id: originalAssigneeId,
            delegated_from_user_id: delegatedFromUserId,
            delegation_id: delegationId,
            approval_limit_applied: approvalLimitApplied,
            sod_conflict: sodConflict,
            sod_reason: sodReason
        });
    }

    return resolvedTasks;
};

module.exports = {
    getUserSummary,
    resolveSingleApproverType,
    resolveActiveDelegation,
    checkSeparationOfDuties,
    checkApprovalLimit,
    resolveStepAssignees
};
