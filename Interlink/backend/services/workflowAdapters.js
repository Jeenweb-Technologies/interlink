const db = require("../config/db.js");
const {
    WorkflowValidationError,
    safeJsonParse,
    assertAllowedProcessType,
    seedWorkflowTemplates
} = require("../models/workflowModel.js");
const {
    startWorkflow,
    handleTaskDecision,
    resubmitWorkflow,
    logWorkflowAudit
} = require("./workflowEngineService.js");
const { notifyWorkflowStakeholders } = require("./workflowSlaService.js");
const { GRANULAR_PERMISSIONS } = require("./docPermissionService.js");
const { syncProjectExpenseCosts } = require("./expenseRoutingService.js");

const SOURCE_ENTITY_TYPES = Object.freeze({
    EXPENSE_CLAIM: "expense_claim",
    TIMESHEET: "timesheet",
    DOCUMENT_REVIEW: "document",
    ACCESS_REQUEST: "doc_access_request",
    ADMIN_REQUEST: "admin_request"
});

/**
 * Load metadata snapshot from the underlying entity table for condition evaluation & display.
 */
const fetchSourceSnapshot = async ({
    organizationId,
    companyId,
    processType,
    sourceEntityId
}) => {
    const normalized = assertAllowedProcessType(processType);
    const entityId = Number(sourceEntityId);
    if (!entityId) {
        throw new WorkflowValidationError("Valid source_entity_id is required.");
    }

    switch (normalized) {
        case "EXPENSE_CLAIM": {
            const [rows] = await db.execute(
                `SELECT ec.*, u.department_id AS user_department_id
                 FROM expense_claims ec
                 JOIN users u ON u.id = ec.user_id
                 WHERE ec.id = ? AND ec.organization_id = ? AND ec.company_id = ? AND ec.deleted_at IS NULL
                 LIMIT 1`,
                [entityId, organizationId, companyId]
            );
            if (rows.length === 0) throw new WorkflowValidationError("Expense claim not found.", 404);
            const c = rows[0];
            return {
                sourceEntityType: SOURCE_ENTITY_TYPES.EXPENSE_CLAIM,
                requesterId: c.user_id,
                departmentId: c.department_id || c.user_department_id || null,
                title: `${c.claim_code}: ${c.title}`,
                amount: Number(c.total_base_amount || 0),
                quantity: null,
                currency: c.base_currency || "INR",
                payload: {
                    claim_code: c.claim_code,
                    status: c.status,
                    department_id: c.department_id || c.user_department_id || null,
                    has_policy_warnings: Boolean(c.has_policy_warnings)
                }
            };
        }

        case "TIMESHEET": {
            const [rows] = await db.execute(
                `SELECT ts.*, u.department_id,
                        (SELECT te.project_id FROM time_entries te WHERE te.timesheet_id = ts.id ORDER BY te.duration_minutes DESC LIMIT 1) AS primary_project_id
                 FROM timesheets ts
                 JOIN users u ON u.id = ts.user_id
                 WHERE ts.id = ? AND ts.organization_id = ? AND ts.company_id = ?
                 LIMIT 1`,
                [entityId, organizationId, companyId]
            );
            if (rows.length === 0) throw new WorkflowValidationError("Timesheet not found.", 404);
            const ts = rows[0];
            return {
                sourceEntityType: SOURCE_ENTITY_TYPES.TIMESHEET,
                requesterId: ts.user_id,
                departmentId: ts.department_id || null,
                title: `Timesheet (${ts.period_start_date} to ${ts.period_end_date})`,
                amount: null,
                quantity: Number(ts.total_hours || 0),
                currency: "HRS",
                payload: {
                    period_start_date: ts.period_start_date,
                    period_end_date: ts.period_end_date,
                    billable_hours: Number(ts.billable_hours || 0),
                    non_billable_hours: Number(ts.non_billable_hours || 0),
                    project_id: ts.primary_project_id || null,
                    department_id: ts.department_id || null
                }
            };
        }

        case "DOCUMENT_REVIEW": {
            const [rows] = await db.execute(
                `SELECT d.*, cp.display_name AS classification_name, u.department_id
                 FROM documents d
                 LEFT JOIN doc_classification_policies cp
                        ON cp.organization_id = d.organization_id
                       AND cp.company_id = d.company_id
                       AND cp.level_key = d.classification_key
                 LEFT JOIN users u ON u.id = d.owner_id
                 WHERE d.id = ? AND d.organization_id = ? AND d.company_id = ? AND d.deleted_at IS NULL
                 LIMIT 1`,
                [entityId, organizationId, companyId]
            );
            if (rows.length === 0) throw new WorkflowValidationError("Document not found.", 404);
            const doc = rows[0];
            return {
                sourceEntityType: SOURCE_ENTITY_TYPES.DOCUMENT_REVIEW,
                requesterId: doc.owner_id,
                departmentId: doc.department_id || null,
                title: `${doc.doc_code || `DOC-${doc.id}`}: ${doc.title}`,
                amount: null,
                quantity: null,
                currency: "DOC",
                payload: {
                    doc_code: doc.doc_code,
                    classification_key: doc.classification_key,
                    classification_tier: doc.classification_name || "Internal",
                    priority: doc.priority,
                    resource_owner_id: doc.owner_id,
                    department_id: doc.department_id || null
                }
            };
        }

        case "ACCESS_REQUEST": {
            const [rows] = await db.execute(
                `SELECT r.*, d.title AS doc_title, d.doc_code, d.owner_id AS doc_owner_id,
                        d.classification_key, u.department_id
                 FROM doc_access_requests r
                 JOIN documents d ON d.id = r.document_id
                 LEFT JOIN users u ON u.id = r.requester_id
                 WHERE r.id = ? AND r.organization_id = ? AND r.company_id = ?
                 LIMIT 1`,
                [entityId, organizationId, companyId]
            );
            if (rows.length === 0) throw new WorkflowValidationError("Access request not found.", 404);
            const reqRow = rows[0];
            return {
                sourceEntityType: SOURCE_ENTITY_TYPES.ACCESS_REQUEST,
                requesterId: reqRow.requester_id,
                departmentId: reqRow.department_id || null,
                title: `Access Request: ${reqRow.doc_code || `DOC-${reqRow.document_id}`} (${reqRow.doc_title})`,
                amount: null,
                quantity: null,
                currency: "ACC",
                payload: {
                    document_id: reqRow.document_id,
                    doc_code: reqRow.doc_code,
                    resource_owner_id: reqRow.doc_owner_id,
                    requested_permissions: safeJsonParse(reqRow.requested_permissions_json, ["view"]),
                    justification: reqRow.justification,
                    grant_expires_at: reqRow.requested_expires_at || null,
                    department_id: reqRow.department_id || null
                }
            };
        }

        case "ADMIN_REQUEST": {
            throw new WorkflowValidationError(
                "For ADMIN_REQUEST workflows started directly, supply title and payload on the request body."
            );
        }

        default:
            throw new WorkflowValidationError(`Unsupported processType '${processType}'.`);
    }
};

/**
 * Notify active step assignees for a workflow instance.
 */
const notifyActiveStepTasks = async ({ io, organizationId, companyId, instanceId }) => {
    const [instRows] = await db.execute(
        `SELECT id, instance_code, process_type, request_title FROM workflow_instances WHERE id = ? LIMIT 1`,
        [instanceId]
    );
    if (instRows.length === 0) return;
    const inst = instRows[0];

    const [tasks] = await db.execute(
        `SELECT wst.assigned_user_id, wis.step_name
         FROM workflow_step_tasks wst
         JOIN workflow_instance_steps wis ON wis.id = wst.step_id
         WHERE wst.instance_id = ? AND wis.status = 'ACTIVE' AND wst.status = 'PENDING'
           AND wst.assigned_user_id IS NOT NULL`,
        [instanceId]
    );

    const assigneeIds = tasks.map((t) => t.assigned_user_id);
    if (assigneeIds.length === 0) return;

    await notifyWorkflowStakeholders({
        io,
        organizationId,
        companyId,
        userIds: assigneeIds,
        type: "workflow_approval_assigned",
        title: `Approval Required: ${inst.instance_code}`,
        message: `"${inst.request_title}" is awaiting your action at stage "${tasks[0].step_name}".`,
        instanceId: inst.id,
        instanceCode: inst.instance_code,
        requestTitle: inst.request_title,
        processType: inst.process_type,
        stepName: tasks[0].step_name,
        sendEmailAlert: false
    });
};

/**
 * Best-effort synchronization hook from existing module submission handlers into the central workflow engine.
 */
const syncModuleSubmissionToWorkflow = async ({
    organizationId = 1,
    companyId = 1,
    processType,
    sourceEntityId,
    triggerEvent = "ON_SUBMIT",
    extraPayload = {},
    io = null,
    ipAddress = null,
    deviceId = null
}) => {
    try {
        const normalized = assertAllowedProcessType(processType);
        const entityType = SOURCE_ENTITY_TYPES[normalized];
        await seedWorkflowTemplates(organizationId, companyId);

        const [existing] = await db.execute(
            `SELECT id, instance_code, requester_id, status FROM workflow_instances
             WHERE organization_id = ? AND company_id = ?
               AND source_entity_type = ? AND source_entity_id = ?
               AND status IN ('IN_PROGRESS', 'ESCALATED', 'CHANGES_REQUESTED')
             ORDER BY id DESC
             LIMIT 1`,
            [organizationId, companyId, entityType, sourceEntityId]
        );

        const snapshot = await fetchSourceSnapshot({
            organizationId,
            companyId,
            processType: normalized,
            sourceEntityId
        });

        if (existing.length > 0) {
            const activeInst = existing[0];
            if (activeInst.status === "CHANGES_REQUESTED" && triggerEvent === "ON_RESUBMIT") {
                const resubmitted = await resubmitWorkflow({
                    organizationId,
                    companyId,
                    instanceId: activeInst.id,
                    actorId: activeInst.requester_id || snapshot.requesterId,
                    updatedTitle: snapshot.title,
                    updatedAmount: snapshot.amount,
                    updatedQuantity: snapshot.quantity,
                    updatedPayload: { ...snapshot.payload, ...extraPayload },
                    comment: extraPayload?.comment || "Resubmitted from module",
                    ipAddress,
                    deviceId
                });
                await notifyActiveStepTasks({
                    io,
                    organizationId,
                    companyId,
                    instanceId: activeInst.id
                });
                return resubmitted;
            }
            return activeInst;
        }

        const started = await startWorkflow({
            organizationId,
            companyId,
            processType: normalized,
            sourceEntityType: snapshot.sourceEntityType,
            sourceEntityId,
            requesterId: snapshot.requesterId,
            title: snapshot.title,
            amount: snapshot.amount,
            quantity: snapshot.quantity,
            currency: snapshot.currency,
            departmentId: snapshot.departmentId,
            payload: { ...snapshot.payload, ...extraPayload },
            triggerEvent,
            ipAddress,
            deviceId
        });

        await notifyActiveStepTasks({
            io,
            organizationId,
            companyId,
            instanceId: started.instance_id
        });

        return started;
    } catch (err) {
        if (err.code === "NO_MATCHING_WORKFLOW" || err.code === "ER_NO_SUCH_TABLE") {
            return null;
        }
        console.warn(`[WorkflowAdapter] syncModuleSubmissionToWorkflow (${processType}#${sourceEntityId}):`, err.message);
        return null;
    }
};

/**
 * Apply final or intermediate workflow outcomes back to the underlying module tables.
 */
const applyWorkflowOutcome = async ({
    organizationId,
    companyId,
    instance,
    outcomeStatus,
    actorId,
    comment = null,
    io = null
}) => {
    const entityId = Number(instance.source_entity_id);
    const processType = instance.process_type;

    try {
        switch (processType) {
            case "EXPENSE_CLAIM": {
                if (outcomeStatus === "APPROVED") {
                    await db.execute(
                        `UPDATE expense_claims
                         SET status = 'APPROVED', approved_at = NOW(), approved_base_amount = total_base_amount
                         WHERE id = ? AND organization_id = ?`,
                        [entityId, organizationId]
                    );
                    await db.execute(
                        `UPDATE expense_approval_steps
                         SET status = 'APPROVED', acted_by = COALESCE(acted_by, ?), acted_at = COALESCE(acted_at, NOW())
                         WHERE claim_id = ? AND status IN ('ACTIVE', 'PENDING')`,
                        [actorId, entityId]
                    );
                    await syncProjectExpenseCosts(entityId, organizationId, companyId);
                } else if (outcomeStatus === "REJECTED") {
                    await db.execute(
                        `UPDATE expense_claims
                         SET status = 'REJECTED', rejected_at = NOW()
                         WHERE id = ? AND organization_id = ?`,
                        [entityId, organizationId]
                    );
                    await db.execute(
                        `UPDATE expense_approval_steps
                         SET status = 'REJECTED', acted_by = ?, acted_at = NOW(), comment = COALESCE(?, comment)
                         WHERE claim_id = ? AND status = 'ACTIVE'`,
                        [actorId, comment, entityId]
                    );
                } else if (outcomeStatus === "CHANGES_REQUESTED") {
                    await db.execute(
                        `UPDATE expense_claims
                         SET status = 'CLARIFICATION_REQUESTED'
                         WHERE id = ? AND organization_id = ?`,
                        [entityId, organizationId]
                    );
                    await db.execute(
                        `UPDATE expense_approval_steps
                         SET status = 'CLARIFICATION_REQUESTED', acted_by = ?, acted_at = NOW(), comment = COALESCE(?, comment)
                         WHERE claim_id = ? AND status = 'ACTIVE'`,
                        [actorId, comment, entityId]
                    );
                } else if (outcomeStatus === "IN_PROGRESS") {
                    await db.execute(
                        `UPDATE expense_claims
                         SET status = 'IN_REVIEW'
                         WHERE id = ? AND organization_id = ? AND status = 'CLARIFICATION_REQUESTED'`,
                        [entityId, organizationId]
                    );
                    await db.execute(
                        `UPDATE expense_approval_steps
                         SET status = 'ACTIVE'
                         WHERE claim_id = ? AND status = 'CLARIFICATION_REQUESTED'`,
                        [entityId]
                    );
                }
                break;
            }

            case "TIMESHEET": {
                if (outcomeStatus === "APPROVED") {
                    await db.execute(
                        `UPDATE timesheets
                         SET status = 'APPROVED', is_locked = TRUE, approved_at = NOW()
                         WHERE id = ? AND organization_id = ?`,
                        [entityId, organizationId]
                    );
                    await db.execute(
                        `INSERT INTO timesheet_approvals (organization_id, timesheet_id, actor_id, action, comment)
                         VALUES (?, ?, ?, 'APPROVE', ?)`,
                        [organizationId, entityId, actorId, comment || "Approved via workflow engine"]
                    );
                } else if (outcomeStatus === "REJECTED") {
                    await db.execute(
                        `UPDATE timesheets
                         SET status = 'REJECTED', is_locked = FALSE
                         WHERE id = ? AND organization_id = ?`,
                        [entityId, organizationId]
                    );
                    await db.execute(
                        `INSERT INTO timesheet_approvals (organization_id, timesheet_id, actor_id, action, comment)
                         VALUES (?, ?, ?, 'REJECT', ?)`,
                        [organizationId, entityId, actorId, comment || "Rejected via workflow engine"]
                    );
                } else if (outcomeStatus === "CHANGES_REQUESTED") {
                    await db.execute(
                        `UPDATE timesheets
                         SET status = 'DRAFT', is_locked = FALSE
                         WHERE id = ? AND organization_id = ?`,
                        [entityId, organizationId]
                    );
                    await db.execute(
                        `INSERT INTO timesheet_approvals (organization_id, timesheet_id, actor_id, action, comment)
                         VALUES (?, ?, ?, 'REQUEST_REVISION', ?)`,
                        [organizationId, entityId, actorId, comment || "Revision requested via workflow engine"]
                    );
                }
                break;
            }

            case "DOCUMENT_REVIEW": {
                if (outcomeStatus === "APPROVED") {
                    await db.execute(
                        `UPDATE documents SET status = 'active' WHERE id = ? AND organization_id = ?`,
                        [entityId, organizationId]
                    );
                    await db.execute(
                        `UPDATE doc_approval_workflows SET status = 'approved', completed_at = NOW()
                         WHERE document_id = ? AND status = 'pending'`,
                        [entityId]
                    );
                } else if (outcomeStatus === "REJECTED") {
                    await db.execute(
                        `UPDATE documents SET status = 'rejected' WHERE id = ? AND organization_id = ?`,
                        [entityId, organizationId]
                    );
                    await db.execute(
                        `UPDATE doc_approval_workflows SET status = 'rejected', completed_at = NOW()
                         WHERE document_id = ? AND status = 'pending'`,
                        [entityId]
                    );
                } else if (outcomeStatus === "CHANGES_REQUESTED") {
                    await db.execute(
                        `UPDATE documents SET status = 'pending_approval' WHERE id = ? AND organization_id = ?`,
                        [entityId, organizationId]
                    );
                    await db.execute(
                        `UPDATE doc_approval_workflows SET status = 'changes_requested', completed_at = NOW()
                         WHERE document_id = ? AND status = 'pending'`,
                        [entityId]
                    );
                }
                break;
            }

            case "ACCESS_REQUEST": {
                const [reqRows] = await db.execute(
                    `SELECT * FROM doc_access_requests WHERE id = ? AND organization_id = ? LIMIT 1`,
                    [entityId, organizationId]
                );
                if (reqRows.length > 0) {
                    const reqRow = reqRows[0];
                    if (outcomeStatus === "APPROVED") {
                        const expiresAt = reqRow.requested_expires_at || null;
                        await db.execute(
                            `UPDATE doc_access_requests
                             SET status = 'approved', approver_id = ?, decision_note = ?, grant_expires_at = ?, decided_at = NOW()
                             WHERE id = ?`,
                            [actorId, comment, expiresAt, entityId]
                        );
                        const perms = safeJsonParse(reqRow.requested_permissions_json, ["view"]);
                        const permCols = GRANULAR_PERMISSIONS.map((k) => (perms.includes(k) || k === "view" ? 1 : 0));
                        await db.execute(
                            `INSERT INTO document_permissions
                                (organization_id, company_id, resource_type, resource_id, principal_type, principal_id,
                                 ${GRANULAR_PERMISSIONS.map((k) => `can_${k}`).join(", ")}, expires_at, granted_by)
                             VALUES (?, ?, 'document', ?, 'user', ?, ${GRANULAR_PERMISSIONS.map(() => "?").join(", ")}, ?, ?)`,
                            [organizationId, companyId, reqRow.document_id, reqRow.requester_id, ...permCols, expiresAt, actorId]
                        );
                    } else if (outcomeStatus === "REJECTED") {
                        await db.execute(
                            `UPDATE doc_access_requests
                             SET status = 'denied', approver_id = ?, decision_note = ?, decided_at = NOW()
                             WHERE id = ?`,
                            [actorId, comment, entityId]
                        );
                    }
                }
                break;
            }

            case "ADMIN_REQUEST":
            default:
                break;
        }

        // Notify requester on terminal or changes-requested outcome
        if (["APPROVED", "REJECTED", "CHANGES_REQUESTED"].includes(outcomeStatus)) {
            await notifyWorkflowStakeholders({
                io,
                organizationId,
                companyId,
                userIds: [instance.requester_id],
                type: `workflow_${outcomeStatus.toLowerCase()}`,
                title: `${instance.instance_code}: ${outcomeStatus.replace("_", " ")}`,
                message: comment
                    ? `Your request "${instance.request_title}" is now ${outcomeStatus.replace("_", " ").toLowerCase()}: ${comment}`
                    : `Your request "${instance.request_title}" is now ${outcomeStatus.replace("_", " ").toLowerCase()}.`,
                instanceId: instance.id
            });
        }
    } catch (err) {
        console.warn(`[WorkflowAdapter] applyWorkflowOutcome (${processType}#${entityId}):`, err.message);
    }
};

/**
 * Reconcile a workflow instance directly when a module queue completes/closes an item
 * outside the central workflow inbox (e.g. Finance Review override or module-specific queue).
 */
const reconcileInstanceFromModule = async ({
    organizationId,
    companyId,
    instance,
    actorId,
    nextInstanceStatus,
    comment = null,
    ipAddress = null,
    deviceId = null,
    syncReason = "Synchronized from module approval action"
}) => {
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();
        const taskStatus =
            nextInstanceStatus === "APPROVED"
                ? "APPROVED"
                : nextInstanceStatus === "REJECTED"
                ? "REJECTED"
                : nextInstanceStatus === "CANCELLED"
                ? "CANCELLED"
                : "CHANGES_REQUESTED";
        const stepStatus =
            nextInstanceStatus === "APPROVED"
                ? "COMPLETED"
                : nextInstanceStatus === "REJECTED"
                ? "REJECTED"
                : nextInstanceStatus === "CANCELLED"
                ? "SKIPPED"
                : "CHANGES_REQUESTED";

        await conn.execute(
            `UPDATE workflow_step_tasks
             SET status = ?, acted_by = COALESCE(acted_by, ?), acted_at = COALESCE(acted_at, NOW()),
                 decision_comment = COALESCE(?, decision_comment)
             WHERE instance_id = ? AND status = 'PENDING'`,
            [taskStatus, actorId, comment, instance.id]
        );

        await conn.execute(
            `UPDATE workflow_instance_steps
             SET status = ?, completed_at = COALESCE(completed_at, NOW())
             WHERE instance_id = ? AND status = 'ACTIVE'`,
            [stepStatus, instance.id]
        );

        if (["APPROVED", "REJECTED", "CANCELLED"].includes(nextInstanceStatus)) {
            await conn.execute(
                `UPDATE workflow_instance_steps
                 SET status = 'SKIPPED'
                 WHERE instance_id = ? AND status = 'PENDING'`,
                [instance.id]
            );
            await conn.execute(
                `UPDATE workflow_instances
                 SET status = ?, completed_at = NOW()
                 WHERE id = ?`,
                [nextInstanceStatus, instance.id]
            );
        } else {
            await conn.execute(
                `UPDATE workflow_instances
                 SET status = ?
                 WHERE id = ?`,
                [nextInstanceStatus, instance.id]
            );
        }

        const auditAction =
            nextInstanceStatus === "APPROVED"
                ? "APPROVED"
                : nextInstanceStatus === "REJECTED"
                ? "REJECTED"
                : nextInstanceStatus === "CANCELLED"
                ? "CANCELLED"
                : "CHANGES_REQUESTED";

        await logWorkflowAudit({
            organizationId,
            companyId,
            instanceId: instance.id,
            actorId,
            actionType: auditAction,
            fromStatus: instance.status,
            toStatus: nextInstanceStatus,
            comment: comment || syncReason,
            metadata: { synced_from_module: true, reason: syncReason },
            ipAddress,
            deviceId,
            conn
        });

        await conn.commit();
        return { instance_id: instance.id, instance_status: nextInstanceStatus, reconciled: true };
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
};

/**
 * Best-effort synchronization hook from existing module approval/rejection/clarification handlers
 * back into the central workflow engine so items never stay stale across queues.
 */
const syncModuleDecisionToWorkflow = async ({
    organizationId = 1,
    companyId = 1,
    processType,
    sourceEntityId,
    actorId,
    action,
    comment = null,
    finalOutcome = false,
    io = null,
    ipAddress = null,
    deviceId = null
}) => {
    try {
        const normalized = assertAllowedProcessType(processType);
        const entityType = SOURCE_ENTITY_TYPES[normalized];
        await seedWorkflowTemplates(organizationId, companyId);
        const normalizedAction = String(action || "").toUpperCase();

        const [instRows] = await db.execute(
            `SELECT * FROM workflow_instances
             WHERE organization_id = ? AND company_id = ?
               AND source_entity_type = ? AND source_entity_id = ?
               AND status IN ('IN_PROGRESS', 'ESCALATED', 'CHANGES_REQUESTED')
             ORDER BY id DESC
             LIMIT 1`,
            [organizationId, companyId, entityType, sourceEntityId]
        );
        if (instRows.length === 0) return null;
        const instance = instRows[0];

        if (normalizedAction === "CANCEL") {
            return await reconcileInstanceFromModule({
                organizationId,
                companyId,
                instance,
                actorId,
                nextInstanceStatus: "CANCELLED",
                comment,
                ipAddress,
                deviceId,
                syncReason: "Cancelled in source module"
            });
        }

        const [uRows] = await db.execute(`SELECT user_type_id FROM users WHERE id = ? LIMIT 1`, [actorId]);
        const actorUserTypeId = Number(uRows[0]?.user_type_id || 0);

        const [tasks] = await db.execute(
            `SELECT wst.*
             FROM workflow_step_tasks wst
             JOIN workflow_instance_steps wis ON wis.id = wst.step_id
             WHERE wst.instance_id = ? AND wis.status = 'ACTIVE' AND wst.status = 'PENDING'
             ORDER BY
                (wst.assigned_user_id = ?) DESC,
                (wst.assigned_user_id IS NULL AND wst.assigned_role_id = ?) DESC,
                wst.id ASC`,
            [instance.id, actorId, actorUserTypeId]
        );

        const effectiveComment =
            comment && String(comment).trim()
                ? String(comment).trim()
                : normalizedAction === "REJECT"
                ? "Rejected from module approval queue."
                : normalizedAction === "REQUEST_CHANGES"
                ? "Changes requested from module approval queue."
                : null;

        if (tasks.length > 0 && ["APPROVE", "REJECT", "REQUEST_CHANGES"].includes(normalizedAction)) {
            try {
                const res = await handleTaskDecision({
                    organizationId,
                    companyId,
                    instanceId: instance.id,
                    taskId: tasks[0].id,
                    actorId,
                    action: normalizedAction,
                    comment: effectiveComment,
                    ipAddress,
                    deviceId
                });

                if (finalOutcome && res.instance_status === "IN_PROGRESS") {
                    const [freshRows] = await db.execute(`SELECT * FROM workflow_instances WHERE id = ? LIMIT 1`, [instance.id]);
                    if (freshRows[0]) {
                        return await reconcileInstanceFromModule({
                            organizationId,
                            companyId,
                            instance: freshRows[0],
                            actorId,
                            nextInstanceStatus: "APPROVED",
                            comment: effectiveComment,
                            ipAddress,
                            deviceId,
                            syncReason: "Finalized in source module"
                        });
                    }
                } else if (res.instance_status === "IN_PROGRESS") {
                    await notifyActiveStepTasks({
                        io,
                        organizationId,
                        companyId,
                        instanceId: instance.id
                    });
                }
                return res;
            } catch (err) {
                // Fall through to reconciliation only when the module finalized/closed the request
                if (finalOutcome || normalizedAction === "REJECT" || normalizedAction === "REQUEST_CHANGES") {
                    const targetStatus =
                        normalizedAction === "APPROVE"
                            ? "APPROVED"
                            : normalizedAction === "REJECT"
                            ? "REJECTED"
                            : "CHANGES_REQUESTED";
                    return await reconcileInstanceFromModule({
                        organizationId,
                        companyId,
                        instance,
                        actorId,
                        nextInstanceStatus: targetStatus,
                        comment: effectiveComment,
                        ipAddress,
                        deviceId,
                        syncReason: `Reconciled after module action (${err.code || err.message})`
                    });
                }
                console.warn(`[WorkflowAdapter] syncModuleDecisionToWorkflow (${processType}#${sourceEntityId}):`, err.message);
                return null;
            }
        }

        if (finalOutcome || normalizedAction === "REJECT" || normalizedAction === "REQUEST_CHANGES") {
            const targetStatus =
                normalizedAction === "APPROVE"
                    ? "APPROVED"
                    : normalizedAction === "REJECT"
                    ? "REJECTED"
                    : "CHANGES_REQUESTED";
            return await reconcileInstanceFromModule({
                organizationId,
                companyId,
                instance,
                actorId,
                nextInstanceStatus: targetStatus,
                comment: effectiveComment,
                ipAddress,
                deviceId
            });
        }

        return null;
    } catch (err) {
        if (err.code === "ER_NO_SUCH_TABLE") return null;
        console.warn(`[WorkflowAdapter] syncModuleDecisionToWorkflow (${processType}#${sourceEntityId}):`, err.message);
        return null;
    }
};

module.exports = {
    SOURCE_ENTITY_TYPES,
    fetchSourceSnapshot,
    notifyActiveStepTasks,
    syncModuleSubmissionToWorkflow,
    syncModuleDecisionToWorkflow,
    applyWorkflowOutcome
};
