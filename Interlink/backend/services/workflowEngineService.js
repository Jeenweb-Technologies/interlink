const crypto = require("crypto");
const nanoid = (size = 6) => crypto.randomBytes(Math.ceil((size * 3) / 4)).toString("base64url").slice(0, size);
const db = require("../config/db.js");
const {
    WorkflowValidationError,
    safeJsonParse,
    generateShortId,
    assertAllowedProcessType,
    assertNoPurchaseWorkflowText
} = require("../models/workflowModel.js");
const {
    findMatchingPublishedVersion,
    getWorkflowVersionById
} = require("./workflowMatchService.js");
const {
    getUserSummary,
    checkSeparationOfDuties,
    checkApprovalLimit,
    resolveStepAssignees
} = require("./workflowResolverService.js");

const generateInstanceCode = () => {
    const year = new Date().getFullYear();
    return `WF-${year}-${generateShortId(6).toUpperCase()}`;
};

const computeSlaDueDate = (slaHours) => {
    const hrs = Number(slaHours);
    if (!hrs || Number.isNaN(hrs) || hrs <= 0) return null;
    return new Date(Date.now() + hrs * 3600 * 1000);
};

/**
 * Append an immutable entry to workflow_audit_logs.
 */
const logWorkflowAudit = async ({
    organizationId = 1,
    companyId = 1,
    instanceId,
    stepId = null,
    taskId = null,
    actorId = null,
    onBehalfOfUserId = null,
    actionType,
    fromStatus = null,
    toStatus = null,
    comment = null,
    metadata = null,
    ipAddress = null,
    deviceId = null,
    conn = db
}) => {
    await conn.execute(
        `INSERT INTO workflow_audit_logs
         (organization_id, company_id, instance_id, step_id, task_id, actor_id, on_behalf_of_user_id,
          action_type, from_status, to_status, comment, metadata_json, ip_address, device_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            organizationId,
            companyId,
            instanceId,
            stepId,
            taskId,
            actorId,
            onBehalfOfUserId,
            actionType,
            fromStatus,
            toStatus,
            comment,
            metadata ? JSON.stringify(metadata) : null,
            ipAddress,
            deviceId
        ]
    );
};

/**
 * Validate a workflow steps_json array before saving or publishing.
 */
const validateWorkflowSteps = (steps) => {
    if (!Array.isArray(steps) || steps.length === 0) {
        throw new WorkflowValidationError("Workflow must contain at least one approval step.");
    }
    const seenOrders = new Set();
    return steps.map((step, index) => {
        const order = Number(step.step_order || index + 1);
        if (seenOrders.has(order)) {
            throw new WorkflowValidationError(`Duplicate step_order ${order} in workflow steps.`);
        }
        seenOrders.add(order);

        const executionMode = String(step.execution_mode || "SEQUENTIAL").toUpperCase();
        if (!["SEQUENTIAL", "PARALLEL"].includes(executionMode)) {
            throw new WorkflowValidationError(`Invalid execution_mode '${executionMode}' on step ${order}.`);
        }

        const completionRule = String(step.completion_rule || "ALL").toUpperCase();
        if (!["ALL", "ANY"].includes(completionRule)) {
            throw new WorkflowValidationError(`Invalid completion_rule '${completionRule}' on step ${order}.`);
        }

        const assignees = Array.isArray(step.assignees) ? step.assignees : [];
        if (assignees.length === 0) {
            throw new WorkflowValidationError(`Step '${step.step_name || order}' must define at least one assignee.`);
        }
        if (executionMode === "SEQUENTIAL" && assignees.length > 1) {
            throw new WorkflowValidationError(
                `Sequential step '${step.step_name || order}' can only have one assignee (use PARALLEL for multiple branches).`
            );
        }

        assertNoPurchaseWorkflowText(step.step_name, step.step_key);

        return {
            ...step,
            step_key: step.step_key || `step_${order}`,
            step_order: order,
            step_name: step.step_name || `Step ${order}`,
            execution_mode: executionMode,
            completion_rule: completionRule,
            sla_hours: step.sla_hours ? Number(step.sla_hours) : null,
            assignees
        };
    }).sort((a, b) => a.step_order - b.step_order);
};

/**
 * Create a new editable DRAFT version by cloning a source version (protects PUBLISHED versions from silent mutation).
 */
const createDraftVersion = async ({
    organizationId,
    companyId,
    definitionId,
    fromVersionId = null,
    actorId,
    changeNotes = null
}) => {
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();

        const [defRows] = await conn.execute(
            `SELECT * FROM workflow_definitions WHERE id = ? AND organization_id = ? AND company_id = ? LIMIT 1`,
            [definitionId, organizationId, companyId]
        );
        if (defRows.length === 0) {
            throw new WorkflowValidationError("Workflow definition not found.", 404, "WORKFLOW_NOT_FOUND");
        }
        assertAllowedProcessType(defRows[0].process_type);

        // Return existing DRAFT if one is already open, or clone latest
        const [maxRows] = await conn.execute(
            `SELECT COALESCE(MAX(version_number), 0) AS max_ver FROM workflow_versions WHERE definition_id = ?`,
            [definitionId]
        );
        const nextVersionNumber = Number(maxRows[0].max_ver) + 1;

        let base = null;
        if (fromVersionId) {
            const [vRows] = await conn.execute(
                `SELECT * FROM workflow_versions WHERE id = ? AND definition_id = ? LIMIT 1`,
                [fromVersionId, definitionId]
            );
            base = vRows[0] || null;
        } else {
            const [vRows] = await conn.execute(
                `SELECT * FROM workflow_versions WHERE definition_id = ? ORDER BY version_number DESC LIMIT 1`,
                [definitionId]
            );
            base = vRows[0] || null;
        }

        const [ins] = await conn.execute(
            `INSERT INTO workflow_versions
             (definition_id, version_number, status, trigger_event, priority_order, conditions_json, steps_json,
              outcomes_json, sod_policy_json, change_notes, created_by)
             VALUES (?, ?, 'DRAFT', ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                definitionId,
                nextVersionNumber,
                base?.trigger_event || "ON_SUBMIT",
                base?.priority_order ?? 100,
                base?.conditions_json ? JSON.stringify(safeJsonParse(base.conditions_json, {})) : JSON.stringify({ match_mode: "ALL", rules: [] }),
                base?.steps_json ? JSON.stringify(safeJsonParse(base.steps_json, [])) : JSON.stringify([]),
                base?.outcomes_json ? JSON.stringify(safeJsonParse(base.outcomes_json, {})) : JSON.stringify({}),
                base?.sod_policy_json ? JSON.stringify(safeJsonParse(base.sod_policy_json, {})) : JSON.stringify({
                    block_self_approval: true,
                    block_repeat_approver_across_steps: true,
                    block_conflicted_delegation: true
                }),
                changeNotes || `Draft cloned from v${base?.version_number || 0}`,
                actorId
            ]
        );

        await conn.commit();
        return await getWorkflowVersionById({
            versionId: ins.insertId,
            organizationId,
            companyId
        });
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
};

/**
 * Update a DRAFT workflow version. Strictly rejects edits to PUBLISHED/DEPRECATED/ARCHIVED versions.
 */
const updateDraftVersion = async ({
    organizationId,
    companyId,
    versionId,
    updates = {}
}) => {
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();

        const version = await getWorkflowVersionById({ versionId, organizationId, companyId, conn });
        if (version.status !== "DRAFT") {
            throw new WorkflowValidationError(
                `Version v${version.version_number} is ${version.status} and immutable. Create a new DRAFT version to make changes.`,
                409,
                "WORKFLOW_VERSION_IMMUTABLE"
            );
        }

        assertNoPurchaseWorkflowText(updates.change_notes, JSON.stringify(updates.outcomes_json || {}));

        const validatedSteps = updates.steps_json !== undefined
            ? validateWorkflowSteps(updates.steps_json)
            : version.steps_json;

        await conn.execute(
            `UPDATE workflow_versions
             SET trigger_event = ?,
                 priority_order = ?,
                 conditions_json = ?,
                 steps_json = ?,
                 outcomes_json = ?,
                 sod_policy_json = ?,
                 change_notes = ?
             WHERE id = ?`,
            [
                updates.trigger_event || version.trigger_event,
                updates.priority_order !== undefined ? Number(updates.priority_order) : version.priority_order,
                JSON.stringify(updates.conditions_json !== undefined ? updates.conditions_json : version.conditions_json),
                JSON.stringify(validatedSteps),
                JSON.stringify(updates.outcomes_json !== undefined ? updates.outcomes_json : version.outcomes_json),
                JSON.stringify(updates.sod_policy_json !== undefined ? updates.sod_policy_json : version.sod_policy_json),
                updates.change_notes !== undefined ? updates.change_notes : version.change_notes,
                versionId
            ]
        );

        await conn.commit();
        return await getWorkflowVersionById({ versionId, organizationId, companyId });
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
};

/**
 * Publish a DRAFT version. Prior PUBLISHED version becomes DEPRECATED so in-flight requests finish untouched.
 */
const publishVersion = async ({
    organizationId,
    companyId,
    versionId,
    actorId,
    changeNotes = null
}) => {
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();

        const version = await getWorkflowVersionById({ versionId, organizationId, companyId, conn });
        if (version.status === "PUBLISHED") {
            await conn.commit();
            return version;
        }
        if (version.status !== "DRAFT") {
            throw new WorkflowValidationError(`Only DRAFT versions can be published (current: ${version.status}).`, 409);
        }

        validateWorkflowSteps(version.steps_json);

        // Deprecate previous published version without modifying any running workflow_instances
        await conn.execute(
            `UPDATE workflow_versions
             SET status = 'DEPRECATED'
             WHERE definition_id = ? AND status = 'PUBLISHED'`,
            [version.definition_id]
        );

        await conn.execute(
            `UPDATE workflow_versions
             SET status = 'PUBLISHED',
                 published_by = ?,
                 published_at = NOW(),
                 change_notes = COALESCE(?, change_notes)
             WHERE id = ?`,
            [actorId, changeNotes, versionId]
        );

        await conn.execute(
            `UPDATE workflow_definitions
             SET active_version_id = ?, is_template = 0, is_active = 1
             WHERE id = ?`,
            [versionId, version.definition_id]
        );

        await conn.commit();
        return await getWorkflowVersionById({ versionId, organizationId, companyId });
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
};

/**
 * Internal helper: activate a specific step inside a workflow instance and create its step tasks.
 */
const activateInstanceStep = async ({
    conn,
    organizationId,
    companyId,
    instance,
    stepRow,
    stepConfig,
    sodPolicy,
    payload,
    actorId,
    ipAddress = null,
    deviceId = null
}) => {
    const slaDueAt = computeSlaDueDate(stepConfig.sla_hours);

    await conn.execute(
        `UPDATE workflow_instance_steps
         SET status = 'ACTIVE', activated_at = NOW(), sla_due_at = ?
         WHERE id = ?`,
        [slaDueAt, stepRow.id]
    );

    await conn.execute(
        `UPDATE workflow_instances
         SET current_step_order = ?, sla_due_at = ?
         WHERE id = ?`,
        [stepRow.step_order, slaDueAt, instance.id]
    );

    const resolvedTasks = await resolveStepAssignees({
        organizationId,
        companyId,
        instanceId: instance.id,
        processType: instance.process_type,
        requesterId: instance.requester_id,
        stepConfig,
        payload,
        sodPolicy,
        requestAmount: instance.request_amount,
        conn
    });

    const createdTasks = [];
    for (const t of resolvedTasks) {
        const status = t.sod_conflict ? "SKIPPED_SOD" : "PENDING";
        const [taskRes] = await conn.execute(
            `INSERT INTO workflow_step_tasks
             (instance_id, step_id, branch_key, assigned_user_id, assigned_role_id, approver_source_type,
              original_assignee_id, delegated_from_user_id, delegation_id, approval_limit_applied, status, decision_comment)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                instance.id,
                stepRow.id,
                t.branch_key,
                t.assigned_user_id,
                t.assigned_role_id,
                t.approver_source_type,
                t.original_assignee_id,
                t.delegated_from_user_id,
                t.delegation_id,
                t.approval_limit_applied,
                status,
                t.sod_conflict ? t.sod_reason : null
            ]
        );

        const taskRecord = { id: taskRes.insertId, ...t, status };
        createdTasks.push(taskRecord);

        if (t.delegated_from_user_id) {
            await logWorkflowAudit({
                organizationId,
                companyId,
                instanceId: instance.id,
                stepId: stepRow.id,
                taskId: taskRes.insertId,
                actorId,
                onBehalfOfUserId: t.delegated_from_user_id,
                actionType: "DELEGATED",
                fromStatus: "PENDING",
                toStatus: "PENDING",
                comment: `Auto-delegated from user #${t.delegated_from_user_id} to user #${t.assigned_user_id}`,
                metadata: { delegation_id: t.delegation_id, branch_key: t.branch_key },
                ipAddress,
                deviceId,
                conn
            });
        }

        if (t.sod_conflict) {
            await logWorkflowAudit({
                organizationId,
                companyId,
                instanceId: instance.id,
                stepId: stepRow.id,
                taskId: taskRes.insertId,
                actorId,
                actionType: "SOD_BLOCKED",
                fromStatus: "PENDING",
                toStatus: "SKIPPED_SOD",
                comment: t.sod_reason,
                metadata: { branch_key: t.branch_key },
                ipAddress,
                deviceId,
                conn
            });
        }
    }

    await logWorkflowAudit({
        organizationId,
        companyId,
        instanceId: instance.id,
        stepId: stepRow.id,
        actorId,
        actionType: "STEP_ACTIVATED",
        fromStatus: "PENDING",
        toStatus: "ACTIVE",
        comment: `Activated step '${stepRow.step_name}' (${stepRow.execution_mode}, rule: ${stepRow.completion_rule})`,
        metadata: { step_order: stepRow.step_order, task_count: createdTasks.length },
        ipAddress,
        deviceId,
        conn
    });

    return createdTasks;
};

/**
 * Start a workflow instance, pinning its workflow_version_id and freezing frozen_definition_json.
 */
const startWorkflow = async ({
    organizationId = 1,
    companyId = 1,
    processType,
    sourceEntityType,
    sourceEntityId,
    requesterId,
    title,
    amount = null,
    quantity = null,
    currency = "INR",
    departmentId = null,
    payload = {},
    triggerEvent = "ON_SUBMIT",
    versionId = null,
    ipAddress = null,
    deviceId = null,
    existingConn = null
}) => {
    const normalizedProcess = assertAllowedProcessType(processType);
    assertNoPurchaseWorkflowText(title, sourceEntityType);

    const manageTx = !existingConn;
    const conn = existingConn || (await db.getConnection());

    try {
        if (manageTx) await conn.beginTransaction();

        const evalPayload = {
            ...payload,
            amount,
            hours: quantity,
            quantity,
            department_id: departmentId
        };

        const version = versionId
            ? await getWorkflowVersionById({ versionId, organizationId, companyId, conn })
            : await findMatchingPublishedVersion({
                  organizationId,
                  companyId,
                  processType: normalizedProcess,
                  triggerEvent,
                  payload: evalPayload,
                  conn
              });

        if (!version || version.status !== "PUBLISHED") {
            throw new WorkflowValidationError(
                `No active published workflow found for process '${normalizedProcess}'.`,
                404,
                "NO_MATCHING_WORKFLOW"
            );
        }

        const steps = validateWorkflowSteps(version.steps_json);
        const frozenSnapshot = {
            definition_id: version.definition_id,
            workflow_key: version.workflow_key,
            workflow_name: version.workflow_name,
            version_id: version.id,
            version_number: version.version_number,
            trigger_event: version.trigger_event,
            conditions_json: version.conditions_json,
            steps_json: steps,
            outcomes_json: version.outcomes_json,
            sod_policy_json: version.sod_policy_json
        };

        const instanceCode = generateInstanceCode();

        const [instRes] = await conn.execute(
            `INSERT INTO workflow_instances
             (organization_id, company_id, instance_code, definition_id, workflow_version_id, frozen_definition_json,
              process_type, source_entity_type, source_entity_id, requester_id, department_id, request_title,
              request_amount, request_quantity, currency, payload_snapshot_json, current_step_order, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'IN_PROGRESS')`,
            [
                organizationId,
                companyId,
                instanceCode,
                version.definition_id,
                version.id,
                JSON.stringify(frozenSnapshot),
                normalizedProcess,
                sourceEntityType,
                sourceEntityId,
                requesterId,
                departmentId,
                title,
                amount,
                quantity,
                currency,
                JSON.stringify(evalPayload),
                steps[0].step_order
            ]
        );

        const instanceId = instRes.insertId;
        const stepRows = [];

        for (const s of steps) {
            const [stepRes] = await conn.execute(
                `INSERT INTO workflow_instance_steps
                 (instance_id, step_key, step_order, step_name, execution_mode, completion_rule, status, sla_hours)
                 VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
                [
                    instanceId,
                    s.step_key,
                    s.step_order,
                    s.step_name,
                    s.execution_mode,
                    s.completion_rule,
                    s.sla_hours
                ]
            );
            stepRows.push({
                id: stepRes.insertId,
                instance_id: instanceId,
                step_key: s.step_key,
                step_order: s.step_order,
                step_name: s.step_name,
                execution_mode: s.execution_mode,
                completion_rule: s.completion_rule,
                sla_hours: s.sla_hours
            });
        }

        await logWorkflowAudit({
            organizationId,
            companyId,
            instanceId,
            actorId: requesterId,
            actionType: "TRIGGERED",
            fromStatus: null,
            toStatus: "IN_PROGRESS",
            comment: `Workflow '${version.workflow_name}' v${version.version_number} triggered on ${triggerEvent}`,
            metadata: {
                workflow_version_id: version.id,
                version_number: version.version_number,
                source_entity_type: sourceEntityType,
                source_entity_id: sourceEntityId
            },
            ipAddress,
            deviceId,
            conn
        });

        const instanceObj = {
            id: instanceId,
            instance_code: instanceCode,
            process_type: normalizedProcess,
            requester_id: requesterId,
            request_amount: amount,
            request_quantity: quantity
        };

        await activateInstanceStep({
            conn,
            organizationId,
            companyId,
            instance: instanceObj,
            stepRow: stepRows[0],
            stepConfig: steps[0],
            sodPolicy: frozenSnapshot.sod_policy_json,
            payload: evalPayload,
            actorId: requesterId,
            ipAddress,
            deviceId
        });

        if (manageTx) await conn.commit();

        return {
            instance_id: instanceId,
            instance_code: instanceCode,
            workflow_version_id: version.id,
            version_number: version.version_number,
            status: "IN_PROGRESS"
        };
    } catch (err) {
        if (manageTx) await conn.rollback();
        throw err;
    } finally {
        if (manageTx) conn.release();
    }
};

/**
 * Verify an actor is authorized to act on a pending task and passes SoD + approval limit checks.
 */
const authorizeTaskAction = async ({
    conn,
    organizationId,
    companyId,
    instance,
    stepConfig,
    task,
    actorId,
    action,
    sodPolicy,
    ipAddress = null,
    deviceId = null
}) => {
    const actor = await getUserSummary(actorId, conn);
    if (!actor || !actor.active) {
        throw new WorkflowValidationError("Actor account is inactive or missing.", 403);
    }

    const isAdmin = actor.role === "admin" || actor.role === "super admin";
    const assignedDirectly = task.assigned_user_id && Number(task.assigned_user_id) === Number(actorId);
    const assignedViaRole =
        !task.assigned_user_id &&
        task.assigned_role_id &&
        Number(actor.user_type_id) === Number(task.assigned_role_id);

    if (!isAdmin && !assignedDirectly && !assignedViaRole) {
        throw new WorkflowValidationError("You are not assigned to this approval task.", 403, "TASK_NOT_ASSIGNED");
    }

    // Separation of duties check (always enforced even for admins on self-approval!)
    const sod = await checkSeparationOfDuties({
        instanceId: instance.id,
        requesterId: instance.requester_id,
        actorId,
        delegatedFromUserId: task.delegated_from_user_id,
        sodPolicy,
        conn
    });
    if (!sod.allowed) {
        // Persist SoD violation attempt outside the rolled-back transaction
        await logWorkflowAudit({
            organizationId,
            companyId,
            instanceId: instance.id,
            stepId: task.step_id,
            taskId: task.id,
            actorId,
            onBehalfOfUserId: task.delegated_from_user_id,
            actionType: "SOD_BLOCKED",
            fromStatus: task.status,
            toStatus: task.status,
            comment: sod.reason,
            ipAddress,
            deviceId
        });
        throw new WorkflowValidationError(sod.reason, 403, sod.code);
    }

    // Approval limits check on APPROVE actions
    if (action === "APPROVE") {
        const limitCheck = await checkApprovalLimit({
            organizationId,
            companyId,
            actorId,
            processType: instance.process_type,
            stepConfig,
            taskLimitOverride: task.approval_limit_applied,
            requestAmount: instance.request_amount,
            requestQuantity: instance.request_quantity,
            conn
        });
        if (!limitCheck.allowed) {
            await logWorkflowAudit({
                organizationId,
                companyId,
                instanceId: instance.id,
                stepId: task.step_id,
                taskId: task.id,
                actorId,
                onBehalfOfUserId: task.delegated_from_user_id,
                actionType: "LIMIT_EXCEEDED",
                fromStatus: task.status,
                toStatus: task.status,
                comment: limitCheck.reason,
                metadata: { applied_limit: limitCheck.appliedLimit, request_amount: instance.request_amount },
                ipAddress,
                deviceId
            });
            throw new WorkflowValidationError(limitCheck.reason, 403, "APPROVAL_LIMIT_EXCEEDED");
        }
    }
};

/**
 * Execute APPROVE, REJECT, REQUEST_CHANGES, or REASSIGN on a pending task.
 */
const handleTaskDecision = async ({
    organizationId,
    companyId,
    instanceId,
    taskId,
    actorId,
    action,
    comment = null,
    targetUserId = null,
    ipAddress = null,
    deviceId = null
}) => {
    const normalizedAction = String(action || "").toUpperCase();
    if (!["APPROVE", "REJECT", "REQUEST_CHANGES", "REASSIGN"].includes(normalizedAction)) {
        throw new WorkflowValidationError(`Unsupported workflow action '${action}'.`);
    }
    if (normalizedAction === "REJECT" && (!comment || !String(comment).trim())) {
        throw new WorkflowValidationError("A comment/reason is required when rejecting a request.");
    }
    if (normalizedAction === "REQUEST_CHANGES" && (!comment || !String(comment).trim())) {
        throw new WorkflowValidationError("A comment explaining the requested changes is required.");
    }

    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();

        const [instRows] = await conn.execute(
            `SELECT * FROM workflow_instances
             WHERE id = ? AND organization_id = ? AND company_id = ?
             FOR UPDATE`,
            [instanceId, organizationId, companyId]
        );
        if (instRows.length === 0) {
            throw new WorkflowValidationError("Workflow instance not found.", 404, "WORKFLOW_INSTANCE_NOT_FOUND");
        }
        const instance = instRows[0];
        if (!["IN_PROGRESS", "ESCALATED"].includes(instance.status)) {
            throw new WorkflowValidationError(`Cannot act on workflow in status '${instance.status}'.`, 409);
        }

        const [taskRows] = await conn.execute(
            `SELECT * FROM workflow_step_tasks WHERE id = ? AND instance_id = ? FOR UPDATE`,
            [taskId, instanceId]
        );
        if (taskRows.length === 0) {
            throw new WorkflowValidationError("Workflow task not found.", 404);
        }
        const task = taskRows[0];
        if (task.status !== "PENDING") {
            throw new WorkflowValidationError(`Task is already '${task.status}'.`, 409);
        }

        const [stepRows] = await conn.execute(
            `SELECT * FROM workflow_instance_steps WHERE id = ? FOR UPDATE`,
            [task.step_id]
        );
        const stepRow = stepRows[0];
        if (!stepRow || stepRow.status !== "ACTIVE") {
            throw new WorkflowValidationError("Step is not currently active.", 409);
        }

        const frozen = safeJsonParse(instance.frozen_definition_json, {});
        const stepsConfig = Array.isArray(frozen.steps_json) ? frozen.steps_json : [];
        const stepConfig = stepsConfig.find((s) => Number(s.step_order) === Number(stepRow.step_order)) || {};
        const sodPolicy = frozen.sod_policy_json || {};
        const payload = safeJsonParse(instance.payload_snapshot_json, {});

        await authorizeTaskAction({
            conn,
            organizationId,
            companyId,
            instance,
            stepConfig,
            task,
            actorId,
            action: normalizedAction,
            sodPolicy,
            ipAddress,
            deviceId
        });

        let outcome = { instance_status: instance.status, completed: false, outcomes_json: frozen.outcomes_json || {} };

        if (normalizedAction === "REASSIGN") {
            const newAssigneeId = Number(targetUserId);
            if (!newAssigneeId) {
                throw new WorkflowValidationError("target_user_id is required for reassignment.");
            }
            const targetUser = await getUserSummary(newAssigneeId, conn);
            if (!targetUser || !targetUser.active) {
                throw new WorkflowValidationError("Target user is not active or does not exist.", 404);
            }

            const targetSod = await checkSeparationOfDuties({
                instanceId: instance.id,
                requesterId: instance.requester_id,
                actorId: newAssigneeId,
                sodPolicy,
                conn
            });
            if (!targetSod.allowed) {
                throw new WorkflowValidationError(targetSod.reason, 403, targetSod.code);
            }

            const targetLimit = await checkApprovalLimit({
                organizationId,
                companyId,
                actorId: newAssigneeId,
                processType: instance.process_type,
                stepConfig,
                requestAmount: instance.request_amount,
                requestQuantity: instance.request_quantity,
                conn
            });
            if (!targetLimit.allowed) {
                throw new WorkflowValidationError(
                    `Cannot reassign: ${targetLimit.reason}`,
                    400,
                    "REASSIGN_TARGET_LIMIT_EXCEEDED"
                );
            }

            await conn.execute(
                `UPDATE workflow_step_tasks
                 SET status = 'REASSIGNED', acted_by = ?, acted_at = NOW(), decision_comment = ?
                 WHERE id = ?`,
                [actorId, comment ? comment.trim() : null, task.id]
            );

            const [newTaskRes] = await conn.execute(
                `INSERT INTO workflow_step_tasks
                 (instance_id, step_id, branch_key, assigned_user_id, assigned_role_id, approver_source_type,
                  original_assignee_id, approval_limit_applied, status)
                 VALUES (?, ?, ?, ?, NULL, 'REASSIGNED', ?, ?, 'PENDING')`,
                [
                    instance.id,
                    stepRow.id,
                    task.branch_key,
                    newAssigneeId,
                    task.original_assignee_id || task.assigned_user_id,
                    targetLimit.appliedLimit
                ]
            );

            await logWorkflowAudit({
                organizationId,
                companyId,
                instanceId: instance.id,
                stepId: stepRow.id,
                taskId: newTaskRes.insertId,
                actorId,
                actionType: "REASSIGNED",
                fromStatus: "PENDING",
                toStatus: "PENDING",
                comment: comment ? comment.trim() : `Reassigned task to ${targetUser.name}`,
                metadata: { from_task_id: task.id, to_user_id: newAssigneeId },
                ipAddress,
                deviceId,
                conn
            });

            await conn.commit();
            return { ...outcome, reassigned_task_id: newTaskRes.insertId };
        }

        if (normalizedAction === "REJECT") {
            await conn.execute(
                `UPDATE workflow_step_tasks
                 SET status = 'REJECTED', acted_by = ?, acted_at = NOW(), decision_comment = ?
                 WHERE id = ?`,
                [actorId, comment.trim(), task.id]
            );
            await conn.execute(
                `UPDATE workflow_step_tasks
                 SET status = 'CANCELLED'
                 WHERE instance_id = ? AND status = 'PENDING' AND id <> ?`,
                [instance.id, task.id]
            );
            await conn.execute(
                `UPDATE workflow_instance_steps
                 SET status = 'REJECTED', completed_at = NOW()
                 WHERE id = ?`,
                [stepRow.id]
            );
            await conn.execute(
                `UPDATE workflow_instances
                 SET status = 'REJECTED', completed_at = NOW()
                 WHERE id = ?`,
                [instance.id]
            );

            await logWorkflowAudit({
                organizationId,
                companyId,
                instanceId: instance.id,
                stepId: stepRow.id,
                taskId: task.id,
                actorId,
                onBehalfOfUserId: task.delegated_from_user_id,
                actionType: "REJECTED",
                fromStatus: instance.status,
                toStatus: "REJECTED",
                comment: comment.trim(),
                ipAddress,
                deviceId,
                conn
            });

            await conn.commit();
            return { ...outcome, instance_status: "REJECTED", completed: true };
        }

        if (normalizedAction === "REQUEST_CHANGES") {
            await conn.execute(
                `UPDATE workflow_step_tasks
                 SET status = 'CHANGES_REQUESTED', acted_by = ?, acted_at = NOW(), decision_comment = ?
                 WHERE id = ?`,
                [actorId, comment.trim(), task.id]
            );
            await conn.execute(
                `UPDATE workflow_step_tasks
                 SET status = 'CANCELLED'
                 WHERE step_id = ? AND status = 'PENDING' AND id <> ?`,
                [stepRow.id, task.id]
            );
            await conn.execute(
                `UPDATE workflow_instance_steps
                 SET status = 'CHANGES_REQUESTED'
                 WHERE id = ?`,
                [stepRow.id]
            );
            await conn.execute(
                `UPDATE workflow_instances
                 SET status = 'CHANGES_REQUESTED'
                 WHERE id = ?`,
                [instance.id]
            );

            await logWorkflowAudit({
                organizationId,
                companyId,
                instanceId: instance.id,
                stepId: stepRow.id,
                taskId: task.id,
                actorId,
                onBehalfOfUserId: task.delegated_from_user_id,
                actionType: "CHANGES_REQUESTED",
                fromStatus: instance.status,
                toStatus: "CHANGES_REQUESTED",
                comment: comment.trim(),
                ipAddress,
                deviceId,
                conn
            });

            await conn.commit();
            return { ...outcome, instance_status: "CHANGES_REQUESTED", completed: false };
        }

        // APPROVE action
        await conn.execute(
            `UPDATE workflow_step_tasks
             SET status = 'APPROVED', acted_by = ?, acted_at = NOW(), decision_comment = ?
             WHERE id = ?`,
            [actorId, comment ? comment.trim() : null, task.id]
        );

        await logWorkflowAudit({
            organizationId,
            companyId,
            instanceId: instance.id,
            stepId: stepRow.id,
            taskId: task.id,
            actorId,
            onBehalfOfUserId: task.delegated_from_user_id,
            actionType: "APPROVED",
            fromStatus: "PENDING",
            toStatus: "APPROVED",
            comment: comment ? comment.trim() : null,
            metadata: { branch_key: task.branch_key, step_order: stepRow.step_order },
            ipAddress,
            deviceId,
            conn
        });

        // Evaluate step completion (ALL or ANY)
        const [stepTasks] = await conn.execute(
            `SELECT id, status FROM workflow_step_tasks WHERE step_id = ?`,
            [stepRow.id]
        );
        const approvedCount = stepTasks.filter((t) => t.status === "APPROVED").length;
        const pendingCount = stepTasks.filter((t) => t.status === "PENDING").length;

        const stepSatisfied = stepRow.completion_rule === "ANY"
            ? approvedCount >= 1
            : pendingCount === 0 && approvedCount >= 1;

        if (stepSatisfied) {
            await conn.execute(
                `UPDATE workflow_instance_steps SET status = 'COMPLETED', completed_at = NOW() WHERE id = ?`,
                [stepRow.id]
            );

            // Activate next step if present
            const [nextStepRows] = await conn.execute(
                `SELECT * FROM workflow_instance_steps
                 WHERE instance_id = ? AND step_order > ? AND status = 'PENDING'
                 ORDER BY step_order ASC
                 LIMIT 1`,
                [instance.id, stepRow.step_order]
            );

            if (nextStepRows.length > 0) {
                const nextStepRow = nextStepRows[0];
                const nextStepConfig = stepsConfig.find((s) => Number(s.step_order) === Number(nextStepRow.step_order)) || {};
                await activateInstanceStep({
                    conn,
                    organizationId,
                    companyId,
                    instance,
                    stepRow: nextStepRow,
                    stepConfig: nextStepConfig,
                    sodPolicy,
                    payload,
                    actorId,
                    ipAddress,
                    deviceId
                });
                outcome = { ...outcome, instance_status: "IN_PROGRESS", next_step_order: nextStepRow.step_order };
            } else {
                await conn.execute(
                    `UPDATE workflow_instances SET status = 'APPROVED', completed_at = NOW(), sla_due_at = NULL WHERE id = ?`,
                    [instance.id]
                );
                await logWorkflowAudit({
                    organizationId,
                    companyId,
                    instanceId: instance.id,
                    actorId,
                    actionType: "COMPLETED",
                    fromStatus: instance.status,
                    toStatus: "APPROVED",
                    comment: "All workflow approval steps completed.",
                    ipAddress,
                    deviceId,
                    conn
                });
                outcome = { ...outcome, instance_status: "APPROVED", completed: true };
            }
        }

        await conn.commit();
        return outcome;
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
};

/**
 * Resubmit an instance that is in CHANGES_REQUESTED state.
 * Always keeps the original pinned workflow_version_id and frozen_definition_json.
 */
const resubmitWorkflow = async ({
    organizationId,
    companyId,
    instanceId,
    actorId,
    updatedTitle = null,
    updatedAmount = undefined,
    updatedQuantity = undefined,
    updatedPayload = null,
    comment = null,
    ipAddress = null,
    deviceId = null
}) => {
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();

        const [instRows] = await conn.execute(
            `SELECT * FROM workflow_instances
             WHERE id = ? AND organization_id = ? AND company_id = ?
             FOR UPDATE`,
            [instanceId, organizationId, companyId]
        );
        if (instRows.length === 0) {
            throw new WorkflowValidationError("Workflow instance not found.", 404);
        }
        const instance = instRows[0];
        if (instance.status !== "CHANGES_REQUESTED") {
            throw new WorkflowValidationError("Only instances in CHANGES_REQUESTED state can be resubmitted.", 409);
        }

        const actor = await getUserSummary(actorId, conn);
        const isAdmin = actor && (actor.role === "admin" || actor.role === "super admin");
        if (!isAdmin && Number(actorId) !== Number(instance.requester_id)) {
            throw new WorkflowValidationError("Only the requester can resubmit this workflow.", 403);
        }

        const frozen = safeJsonParse(instance.frozen_definition_json, {});
        const stepsConfig = Array.isArray(frozen.steps_json) ? frozen.steps_json : [];
        const sodPolicy = frozen.sod_policy_json || {};
        const mergedPayload = {
            ...safeJsonParse(instance.payload_snapshot_json, {}),
            ...(updatedPayload || {})
        };
        const nextAmount = updatedAmount !== undefined ? updatedAmount : instance.request_amount;
        const nextQuantity = updatedQuantity !== undefined ? updatedQuantity : instance.request_quantity;

        await conn.execute(
            `UPDATE workflow_instances
             SET request_title = COALESCE(?, request_title),
                 request_amount = ?,
                 request_quantity = ?,
                 payload_snapshot_json = ?,
                 status = 'IN_PROGRESS'
             WHERE id = ?`,
            [updatedTitle, nextAmount, nextQuantity, JSON.stringify(mergedPayload), instance.id]
        );

        // Always restart from Step 1 while remaining pinned to the original workflow_version_id
        await conn.execute(
            `UPDATE workflow_step_tasks SET status = 'CANCELLED' WHERE instance_id = ? AND status = 'PENDING'`,
            [instance.id]
        );
        await conn.execute(
            `UPDATE workflow_instance_steps
             SET status = 'PENDING', escalated_at = NULL, completed_at = NULL
             WHERE instance_id = ?`,
            [instance.id]
        );
        const [firstStepRows] = await conn.execute(
            `SELECT * FROM workflow_instance_steps WHERE instance_id = ? ORDER BY step_order ASC LIMIT 1`,
            [instance.id]
        );
        const targetStepRow = firstStepRows[0];

        const stepConfig = stepsConfig.find((s) => Number(s.step_order) === Number(targetStepRow.step_order)) || {};

        await logWorkflowAudit({
            organizationId,
            companyId,
            instanceId: instance.id,
            stepId: targetStepRow.id,
            actorId,
            actionType: "RESUBMITTED",
            fromStatus: "CHANGES_REQUESTED",
            toStatus: "IN_PROGRESS",
            comment: comment ? comment.trim() : "Request revised and resubmitted under pinned workflow version.",
            metadata: { workflow_version_id: instance.workflow_version_id },
            ipAddress,
            deviceId,
            conn
        });

        await activateInstanceStep({
            conn,
            organizationId,
            companyId,
            instance: {
                ...instance,
                request_amount: nextAmount,
                request_quantity: nextQuantity
            },
            stepRow: targetStepRow,
            stepConfig,
            sodPolicy,
            payload: mergedPayload,
            actorId,
            ipAddress,
            deviceId
        });

        await conn.commit();
        return {
            instance_id: instance.id,
            workflow_version_id: instance.workflow_version_id,
            status: "IN_PROGRESS",
            active_step_order: targetStepRow.step_order
        };
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
};

module.exports = {
    logWorkflowAudit,
    validateWorkflowSteps,
    createDraftVersion,
    updateDraftVersion,
    publishVersion,
    startWorkflow,
    handleTaskDecision,
    resubmitWorkflow
};
