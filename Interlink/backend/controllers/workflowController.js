const crypto = require("crypto");
const nanoid = (size = 6) => crypto.randomBytes(Math.ceil((size * 3) / 4)).toString("base64url").slice(0, size);
const db = require("../config/db.js");
const {
    ALLOWED_PROCESS_TYPES,
    WorkflowValidationError,
    safeJsonParse,
    generateShortId,
    assertAllowedProcessType,
    assertNoPurchaseWorkflowText,
    seedWorkflowTemplates
} = require("../models/workflowModel.js");
const {
    checkSeparationOfDuties,
    checkApprovalLimit
} = require("../services/workflowResolverService.js");
const {
    validateWorkflowSteps,
    createDraftVersion,
    updateDraftVersion,
    publishVersion,
    startWorkflow,
    handleTaskDecision,
    resubmitWorkflow
} = require("../services/workflowEngineService.js");
const {
    SOURCE_ENTITY_TYPES,
    fetchSourceSnapshot,
    notifyActiveStepTasks,
    applyWorkflowOutcome
} = require("../services/workflowAdapters.js");

const getCtx = (req) => ({
    organizationId: Number(req.user?.organization_id || req.user?.tenant_id || 1),
    companyId: Number(req.user?.company_id || 1),
    userId: Number(req.user?.id),
    role: String(req.user?.role || "").toLowerCase(),
    isAdmin: ["admin", "super admin"].includes(String(req.user?.role || "").toLowerCase()),
    ipAddress: req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "",
    deviceId: req.headers["x-device-id"] || req.headers["device-id"] || null
});

const handleError = (res, err, fallbackMsg = "Workflow operation failed.") => {
    if (err instanceof WorkflowValidationError) {
        return res.status(err.statusCode || 400).json({
            success: false,
            code: err.code,
            message: err.message
        });
    }
    console.error("[WorkflowController]", err);
    return res.status(500).json({
        success: false,
        message: err.message || fallbackMsg
    });
};

const getUserMasterPermissions = async (userId, isAdmin) => ({
    isAdmin: Boolean(isAdmin),
    canManageWorkflows: Boolean(isAdmin)
});

// ─── METADATA ────────────────────────────────────────────────────────────────

exports.getWorkflowMeta = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const [
            [users],
            [departments],
            [userTypes],
            permissions
        ] = await Promise.all([
            db.execute(
                `SELECT id, name, username, email, designation, department_id, user_type_id, role
                 FROM users
                 WHERE organization_id = ? AND active = 1
                 ORDER BY name ASC`,
                [ctx.organizationId]
            ),
            db.execute(
                `SELECT id, department_name, head_user_id
                 FROM departments
                 WHERE (company_id = ? OR company_id IS NULL) AND status = 'ACTIVE'
                 ORDER BY department_name ASC`,
                [ctx.companyId]
            ),
            db.execute(`SELECT id, type_name FROM user_types ORDER BY type_name ASC`),
            getUserMasterPermissions(ctx.userId, ctx.isAdmin)
        ]);

        return res.status(200).json({
            success: true,
            data: {
                allowedProcessTypes: ALLOWED_PROCESS_TYPES,
                permissions,
                users,
                departments,
                userTypes
            }
        });
    } catch (err) {
        return handleError(res, err, "Failed to load workflow metadata.");
    }
};

// ─── TEMPLATES & DEFINITIONS (WF-02, WF-04) ─────────────────────────────────

exports.listTemplates = async (req, res) => {
    try {
        const ctx = getCtx(req);
        await seedWorkflowTemplates(ctx.organizationId, ctx.companyId);

        const processType = req.query.process_type ? assertAllowedProcessType(req.query.process_type) : null;
        const params = [ctx.organizationId, ctx.companyId];
        let filterSql = "";
        if (processType) {
            filterSql = " AND wd.process_type = ?";
            params.push(processType);
        }

        const [rows] = await db.execute(
            `SELECT wd.*, wv.version_number, wv.trigger_event, wv.conditions_json, wv.steps_json,
                    wv.outcomes_json, wv.sod_policy_json
             FROM workflow_definitions wd
             LEFT JOIN workflow_versions wv ON wv.id = wd.active_version_id
             WHERE wd.organization_id = ? AND wd.company_id = ? AND wd.is_template = 1 AND wd.is_active = 1 ${filterSql}
             ORDER BY wd.process_type ASC, wd.name ASC`,
            params
        );

        const templates = rows.map((r) => ({
            ...r,
            conditions_json: safeJsonParse(r.conditions_json, { match_mode: "ALL", rules: [] }),
            steps_json: safeJsonParse(r.steps_json, []),
            outcomes_json: safeJsonParse(r.outcomes_json, {}),
            sod_policy_json: safeJsonParse(r.sod_policy_json, {})
        }));

        return res.status(200).json({ success: true, templates });
    } catch (err) {
        return handleError(res, err, "Failed to load workflow templates.");
    }
};

exports.cloneTemplate = async (req, res) => {
    const conn = await db.getConnection();
    try {
        const ctx = getCtx(req);
        const templateId = Number(req.params.id);
        const { name, description } = req.body || {};

        assertNoPurchaseWorkflowText(name, description);

        await conn.beginTransaction();
        const [tplRows] = await conn.execute(
            `SELECT wd.*, wv.trigger_event, wv.priority_order, wv.conditions_json, wv.steps_json,
                    wv.outcomes_json, wv.sod_policy_json
             FROM workflow_definitions wd
             JOIN workflow_versions wv ON wv.id = wd.active_version_id
             WHERE wd.id = ? AND wd.organization_id = ? AND wd.company_id = ?
             LIMIT 1`,
            [templateId, ctx.organizationId, ctx.companyId]
        );
        if (tplRows.length === 0) {
            throw new WorkflowValidationError("Workflow template not found.", 404);
        }

        const tpl = tplRows[0];
        assertAllowedProcessType(tpl.process_type);

        const customKey = `${tpl.workflow_key.replace(/^tpl_/, "")}_${generateShortId(5).toLowerCase()}`;
        const finalName = (name && name.trim()) || `${tpl.name} (Custom)`;

        const [defRes] = await conn.execute(
            `INSERT INTO workflow_definitions
             (organization_id, company_id, workflow_key, name, description, process_type, is_template, template_category, is_active, created_by)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, 1, ?)`,
            [
                ctx.organizationId,
                ctx.companyId,
                customKey,
                finalName,
                description !== undefined ? description : tpl.description,
                tpl.process_type,
                tpl.template_category,
                ctx.userId
            ]
        );
        const definitionId = defRes.insertId;

        const [verRes] = await conn.execute(
            `INSERT INTO workflow_versions
             (definition_id, version_number, status, trigger_event, priority_order, conditions_json, steps_json,
              outcomes_json, sod_policy_json, change_notes, created_by)
             VALUES (?, 1, 'DRAFT', ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                definitionId,
                tpl.trigger_event,
                tpl.priority_order,
                JSON.stringify(safeJsonParse(tpl.conditions_json, {})),
                JSON.stringify(safeJsonParse(tpl.steps_json, [])),
                JSON.stringify(safeJsonParse(tpl.outcomes_json, {})),
                JSON.stringify(safeJsonParse(tpl.sod_policy_json, {})),
                `Cloned from template '${tpl.name}'`,
                ctx.userId
            ]
        );

        await conn.commit();
        return res.status(201).json({
            success: true,
            definition_id: definitionId,
            draft_version_id: verRes.insertId,
            message: "Template cloned as editable draft workflow."
        });
    } catch (err) {
        await conn.rollback();
        return handleError(res, err, "Failed to clone workflow template.");
    } finally {
        conn.release();
    }
};

exports.listDefinitions = async (req, res) => {
    try {
        const ctx = getCtx(req);
        await seedWorkflowTemplates(ctx.organizationId, ctx.companyId);

        const includeTemplates = req.query.include_templates === "true";
        const processType = req.query.process_type ? assertAllowedProcessType(req.query.process_type) : null;

        const params = [ctx.organizationId, ctx.companyId];
        let sql = `
            SELECT wd.*,
                   av.version_number AS active_version_number,
                   av.status AS active_version_status,
                   av.trigger_event,
                   (SELECT MAX(version_number) FROM workflow_versions wv2 WHERE wv2.definition_id = wd.id) AS latest_version_number,
                   (SELECT id FROM workflow_versions wv3 WHERE wv3.definition_id = wd.id ORDER BY wv3.version_number DESC LIMIT 1) AS latest_version_id
            FROM workflow_definitions wd
            LEFT JOIN workflow_versions av ON av.id = wd.active_version_id
            WHERE wd.organization_id = ? AND wd.company_id = ?
        `;

        if (!includeTemplates) {
            sql += " AND wd.is_template = 0";
        }
        if (processType) {
            sql += " AND wd.process_type = ?";
            params.push(processType);
        }
        sql += " ORDER BY wd.is_template ASC, wd.updated_at DESC";

        const [rows] = await db.execute(sql, params);
        return res.status(200).json({ success: true, definitions: rows });
    } catch (err) {
        return handleError(res, err, "Failed to load workflow definitions.");
    }
};

exports.getDefinitionDetail = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const defId = Number(req.params.id);

        const [defRows] = await db.execute(
            `SELECT * FROM workflow_definitions
             WHERE id = ? AND organization_id = ? AND company_id = ? LIMIT 1`,
            [defId, ctx.organizationId, ctx.companyId]
        );
        if (defRows.length === 0) {
            return res.status(404).json({ success: false, message: "Workflow definition not found." });
        }

        const [versions] = await db.execute(
            `SELECT wv.*,
                    u_pub.name AS published_by_name,
                    u_cre.name AS created_by_name
             FROM workflow_versions wv
             LEFT JOIN users u_pub ON u_pub.id = wv.published_by
             LEFT JOIN users u_cre ON u_cre.id = wv.created_by
             WHERE wv.definition_id = ?
             ORDER BY wv.version_number DESC`,
            [defId]
        );

        const hydratedVersions = versions.map((v) => ({
            ...v,
            conditions_json: safeJsonParse(v.conditions_json, { match_mode: "ALL", rules: [] }),
            steps_json: safeJsonParse(v.steps_json, []),
            outcomes_json: safeJsonParse(v.outcomes_json, {}),
            sod_policy_json: safeJsonParse(v.sod_policy_json, {})
        }));

        return res.status(200).json({
            success: true,
            definition: defRows[0],
            versions: hydratedVersions
        });
    } catch (err) {
        return handleError(res, err, "Failed to load workflow definition detail.");
    }
};

exports.createDefinition = async (req, res) => {
    const conn = await db.getConnection();
    try {
        const ctx = getCtx(req);
        const {
            name,
            description = null,
            process_type,
            trigger_event = "ON_SUBMIT",
            priority_order = 100,
            conditions_json = { match_mode: "ALL", rules: [] },
            steps_json = [],
            outcomes_json = {},
            sod_policy_json = {
                block_self_approval: true,
                block_repeat_approver_across_steps: true,
                block_conflicted_delegation: true
            },
            publish_immediately = false
        } = req.body || {};

        if (!name || !String(name).trim()) {
            throw new WorkflowValidationError("Workflow name is required.");
        }
        const normalizedProcess = assertAllowedProcessType(process_type);
        await seedWorkflowTemplates(ctx.organizationId, ctx.companyId);
        assertNoPurchaseWorkflowText(name, description, JSON.stringify(outcomes_json));
        const validatedSteps = validateWorkflowSteps(steps_json);

        const workflowKey = `wf_${normalizedProcess.toLowerCase()}_${generateShortId(6).toLowerCase()}`;

        await conn.beginTransaction();
        const [defRes] = await conn.execute(
            `INSERT INTO workflow_definitions
             (organization_id, company_id, workflow_key, name, description, process_type, is_template, is_active, created_by)
             VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?)`,
            [ctx.organizationId, ctx.companyId, workflowKey, name.trim(), description, normalizedProcess, ctx.userId]
        );
        const definitionId = defRes.insertId;

        const initialStatus = publish_immediately ? "PUBLISHED" : "DRAFT";
        const [verRes] = await conn.execute(
            `INSERT INTO workflow_versions
             (definition_id, version_number, status, trigger_event, priority_order, conditions_json, steps_json,
              outcomes_json, sod_policy_json, change_notes, created_by, published_by, published_at)
             VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, 'Initial version', ?, ?, ?)`,
            [
                definitionId,
                initialStatus,
                trigger_event,
                Number(priority_order) || 100,
                JSON.stringify(conditions_json),
                JSON.stringify(validatedSteps),
                JSON.stringify(outcomes_json),
                JSON.stringify(sod_policy_json),
                ctx.userId,
                publish_immediately ? ctx.userId : null,
                publish_immediately ? new Date() : null
            ]
        );

        if (publish_immediately) {
            await conn.execute(
                `UPDATE workflow_definitions SET active_version_id = ? WHERE id = ?`,
                [verRes.insertId, definitionId]
            );
        }

        await conn.commit();
        return res.status(201).json({
            success: true,
            definition_id: definitionId,
            version_id: verRes.insertId,
            status: initialStatus,
            message: publish_immediately ? "Workflow created and published." : "Workflow created as draft."
        });
    } catch (err) {
        await conn.rollback();
        return handleError(res, err, "Failed to create workflow definition.");
    } finally {
        conn.release();
    }
};

exports.updateDefinitionMeta = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const defId = Number(req.params.id);
        const { name, description, is_active } = req.body || {};
        assertNoPurchaseWorkflowText(name, description);

        const [rows] = await db.execute(
            `SELECT * FROM workflow_definitions WHERE id = ? AND organization_id = ? AND company_id = ? LIMIT 1`,
            [defId, ctx.organizationId, ctx.companyId]
        );
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Workflow definition not found." });

        await db.execute(
            `UPDATE workflow_definitions
             SET name = COALESCE(?, name),
                 description = COALESCE(?, description),
                 is_active = COALESCE(?, is_active)
             WHERE id = ?`,
            [
                name !== undefined ? String(name).trim() : null,
                description !== undefined ? description : null,
                is_active !== undefined ? (is_active ? 1 : 0) : null,
                defId
            ]
        );

        return res.status(200).json({ success: true, message: "Workflow definition updated." });
    } catch (err) {
        return handleError(res, err, "Failed to update workflow definition.");
    }
};

exports.createDraftVersionHandler = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const defId = Number(req.params.id);
        const { from_version_id = null, change_notes = null } = req.body || {};

        const version = await createDraftVersion({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            definitionId: defId,
            fromVersionId: from_version_id ? Number(from_version_id) : null,
            actorId: ctx.userId,
            changeNotes: change_notes
        });

        return res.status(201).json({ success: true, version, message: `Draft v${version.version_number} created.` });
    } catch (err) {
        return handleError(res, err, "Failed to create draft workflow version.");
    }
};

exports.updateDraftVersionHandler = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const versionId = Number(req.params.versionId);

        const version = await updateDraftVersion({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            versionId,
            updates: req.body || {}
        });

        return res.status(200).json({ success: true, version, message: "Draft version saved." });
    } catch (err) {
        return handleError(res, err, "Failed to update draft workflow version.");
    }
};

exports.publishVersionHandler = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const versionId = Number(req.params.versionId);

        const version = await publishVersion({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            versionId,
            actorId: ctx.userId,
            changeNotes: req.body?.change_notes || null
        });

        return res.status(200).json({
            success: true,
            version,
            message: `Published v${version.version_number}. In-flight requests remain safely pinned to their original version.`
        });
    } catch (err) {
        return handleError(res, err, "Failed to publish workflow version.");
    }
};

// ─── APPROVAL INBOX & REQUEST DETAIL (WF-01, WF-03) ─────────────────────────

exports.getApprovalInbox = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const tab = String(req.query.tab || "pending_my_action");
        const processType = req.query.process_type ? assertAllowedProcessType(req.query.process_type) : null;
        const search = req.query.search ? String(req.query.search).trim() : "";

        const [uRows] = await db.execute(`SELECT user_type_id FROM users WHERE id = ? LIMIT 1`, [ctx.userId]);
        const myUserTypeId = Number(uRows[0]?.user_type_id || 0);

        const baseSelect = `
            SELECT wi.id, wi.instance_code, wi.process_type, wi.source_entity_type, wi.source_entity_id,
                   wi.requester_id, wi.request_title, wi.request_amount, wi.request_quantity, wi.currency,
                   wi.current_step_order, wi.status, wi.sla_due_at, wi.started_at, wi.completed_at,
                   wd.name AS workflow_name, wv.version_number,
                   req_u.name AS requester_name, req_u.designation AS requester_designation,
                   dept.department_name,
                   wis.id AS active_step_id, wis.step_name AS active_step_name, wis.execution_mode, wis.completion_rule,
                   wis.sla_due_at AS step_sla_due_at, wis.escalated_at AS step_escalated_at,
                   wst.id AS task_id, wst.assigned_user_id, wst.assigned_role_id, wst.delegated_from_user_id,
                   del_u.name AS delegated_from_name
            FROM workflow_instances wi
            JOIN workflow_definitions wd ON wd.id = wi.definition_id
            JOIN workflow_versions wv ON wv.id = wi.workflow_version_id
            JOIN users req_u ON req_u.id = wi.requester_id
            LEFT JOIN departments dept ON dept.id = wi.department_id
            LEFT JOIN workflow_instance_steps wis ON wis.instance_id = wi.id AND wis.status = 'ACTIVE'
            LEFT JOIN workflow_step_tasks wst ON wst.step_id = wis.id AND wst.status = 'PENDING'
            LEFT JOIN users del_u ON del_u.id = wst.delegated_from_user_id
            WHERE wi.organization_id = ? AND wi.company_id = ?
        `;

        const params = [ctx.organizationId, ctx.companyId];
        let whereSql = "";

        if (tab === "my_requests") {
            whereSql += " AND wi.requester_id = ?";
            params.push(ctx.userId);
        } else if (tab === "delegated_to_me") {
            whereSql += " AND wi.status IN ('IN_PROGRESS', 'ESCALATED') AND wst.assigned_user_id = ? AND wst.delegated_from_user_id IS NOT NULL";
            params.push(ctx.userId);
        } else if (tab === "escalated") {
            whereSql += " AND wi.status = 'ESCALATED'";
            if (!ctx.isAdmin) {
                whereSql += " AND (wst.assigned_user_id = ? OR (wst.assigned_user_id IS NULL AND wst.assigned_role_id = ?) OR wi.requester_id = ?)";
                params.push(ctx.userId, myUserTypeId, ctx.userId);
            }
        } else if (tab === "all_pending" && ctx.isAdmin) {
            whereSql += " AND wi.status IN ('IN_PROGRESS', 'ESCALATED', 'CHANGES_REQUESTED')";
        } else {
            // Default: pending_my_action
            whereSql += " AND wi.status IN ('IN_PROGRESS', 'ESCALATED') AND wst.id IS NOT NULL";
            if (!ctx.isAdmin) {
                whereSql += " AND (wst.assigned_user_id = ? OR (wst.assigned_user_id IS NULL AND wst.assigned_role_id = ?))";
                params.push(ctx.userId, myUserTypeId);
            }
        }

        if (processType) {
            whereSql += " AND wi.process_type = ?";
            params.push(processType);
        }
        if (search) {
            whereSql += " AND (wi.instance_code LIKE ? OR wi.request_title LIKE ? OR req_u.name LIKE ? OR wd.name LIKE ?)";
            const like = `%${search}%`;
            params.push(like, like, like, like);
        }

        const [rows] = await db.execute(
            `${baseSelect} ${whereSql}
             ORDER BY COALESCE(wis.sla_due_at, wi.started_at) ASC, wi.id DESC
             LIMIT 150`,
            params
        );

        // Summary KPIs
        const [
            [pendingCnt],
            [delegatedCnt],
            [escalatedCnt],
            [myReqCnt]
        ] = await Promise.all([
            db.execute(
                `SELECT COUNT(DISTINCT wi.id) AS cnt
                 FROM workflow_instances wi
                 JOIN workflow_instance_steps wis ON wis.instance_id = wi.id AND wis.status = 'ACTIVE'
                 JOIN workflow_step_tasks wst ON wst.step_id = wis.id AND wst.status = 'PENDING'
                 WHERE wi.organization_id = ? AND wi.company_id = ? AND wi.status IN ('IN_PROGRESS', 'ESCALATED')
                   ${ctx.isAdmin ? "" : "AND (wst.assigned_user_id = ? OR (wst.assigned_user_id IS NULL AND wst.assigned_role_id = ?))"}`,
                ctx.isAdmin ? [ctx.organizationId, ctx.companyId] : [ctx.organizationId, ctx.companyId, ctx.userId, myUserTypeId]
            ),
            db.execute(
                `SELECT COUNT(DISTINCT wi.id) AS cnt
                 FROM workflow_instances wi
                 JOIN workflow_instance_steps wis ON wis.instance_id = wi.id AND wis.status = 'ACTIVE'
                 JOIN workflow_step_tasks wst ON wst.step_id = wis.id AND wst.status = 'PENDING'
                 WHERE wi.organization_id = ? AND wi.company_id = ? AND wi.status IN ('IN_PROGRESS', 'ESCALATED')
                   AND wst.assigned_user_id = ? AND wst.delegated_from_user_id IS NOT NULL`,
                [ctx.organizationId, ctx.companyId, ctx.userId]
            ),
            db.execute(
                `SELECT COUNT(DISTINCT wi.id) AS cnt
                 FROM workflow_instances wi
                 LEFT JOIN workflow_instance_steps wis ON wis.instance_id = wi.id AND wis.status = 'ACTIVE'
                 LEFT JOIN workflow_step_tasks wst ON wst.step_id = wis.id AND wst.status = 'PENDING'
                 WHERE wi.organization_id = ? AND wi.company_id = ? AND wi.status = 'ESCALATED'
                   ${ctx.isAdmin ? "" : "AND (wst.assigned_user_id = ? OR (wst.assigned_user_id IS NULL AND wst.assigned_role_id = ?) OR wi.requester_id = ?)"}`,
                ctx.isAdmin
                    ? [ctx.organizationId, ctx.companyId]
                    : [ctx.organizationId, ctx.companyId, ctx.userId, myUserTypeId, ctx.userId]
            ),
            db.execute(
                `SELECT COUNT(*) AS cnt FROM workflow_instances
                 WHERE organization_id = ? AND company_id = ? AND requester_id = ?`,
                [ctx.organizationId, ctx.companyId, ctx.userId]
            )
        ]);

        return res.status(200).json({
            success: true,
            kpis: {
                pending_my_action: Number(pendingCnt[0]?.cnt || 0),
                delegated_to_me: Number(delegatedCnt[0]?.cnt || 0),
                escalated: Number(escalatedCnt[0]?.cnt || 0),
                my_requests: Number(myReqCnt[0]?.cnt || 0)
            },
            items: rows
        });
    } catch (err) {
        return handleError(res, err, "Failed to load approval inbox.");
    }
};

exports.getInstanceDetail = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const instanceId = Number(req.params.id);

        const [instRows] = await db.execute(
            `SELECT wi.*, wd.name AS workflow_name, wd.workflow_key,
                    wv.version_number, wv.status AS version_status,
                    req_u.name AS requester_name, req_u.email AS requester_email, req_u.designation AS requester_designation,
                    dept.department_name
             FROM workflow_instances wi
             JOIN workflow_definitions wd ON wd.id = wi.definition_id
             JOIN workflow_versions wv ON wv.id = wi.workflow_version_id
             JOIN users req_u ON req_u.id = wi.requester_id
             LEFT JOIN departments dept ON dept.id = wi.department_id
             WHERE wi.id = ? AND wi.organization_id = ? AND wi.company_id = ?
             LIMIT 1`,
            [instanceId, ctx.organizationId, ctx.companyId]
        );
        if (instRows.length === 0) {
            return res.status(404).json({ success: false, message: "Workflow request not found." });
        }

        const instance = {
            ...instRows[0],
            frozen_definition_json: safeJsonParse(instRows[0].frozen_definition_json, {}),
            payload_snapshot_json: safeJsonParse(instRows[0].payload_snapshot_json, {})
        };

        const [[steps], [tasks], [auditLogs], [uRows]] = await Promise.all([
            db.execute(
                `SELECT * FROM workflow_instance_steps WHERE instance_id = ? ORDER BY step_order ASC`,
                [instanceId]
            ),
            db.execute(
                `SELECT wst.*,
                        au.name AS assigned_user_name, au.designation AS assigned_user_designation,
                        ut.type_name AS assigned_role_name,
                        du.name AS delegated_from_name,
                        act_u.name AS acted_by_name
                 FROM workflow_step_tasks wst
                 LEFT JOIN users au ON au.id = wst.assigned_user_id
                 LEFT JOIN user_types ut ON ut.id = wst.assigned_role_id
                 LEFT JOIN users du ON du.id = wst.delegated_from_user_id
                 LEFT JOIN users act_u ON act_u.id = wst.acted_by
                 WHERE wst.instance_id = ?
                 ORDER BY wst.step_id ASC, wst.id ASC`,
                [instanceId]
            ),
            db.execute(
                `SELECT wal.*, u.name AS actor_name, obo.name AS on_behalf_of_name
                 FROM workflow_audit_logs wal
                 LEFT JOIN users u ON u.id = wal.actor_id
                 LEFT JOIN users obo ON obo.id = wal.on_behalf_of_user_id
                 WHERE wal.instance_id = ?
                 ORDER BY wal.created_at ASC, wal.id ASC`,
                [instanceId]
            ),
            db.execute(`SELECT user_type_id FROM users WHERE id = ? LIMIT 1`, [ctx.userId])
        ]);

        const myUserTypeId = Number(uRows[0]?.user_type_id || 0);
        const stepsWithTasks = steps.map((s) => ({
            ...s,
            tasks: tasks.filter((t) => Number(t.step_id) === Number(s.id))
        }));

        // Find actionable pending task for current user & compute SoD/limit guardrails
        const activeStep = stepsWithTasks.find((s) => s.status === "ACTIVE");
        const myTask = activeStep?.tasks.find((t) => {
            if (t.status !== "PENDING") return false;
            if (ctx.isAdmin) return true;
            if (t.assigned_user_id && Number(t.assigned_user_id) === ctx.userId) return true;
            if (!t.assigned_user_id && t.assigned_role_id && Number(t.assigned_role_id) === myUserTypeId) return true;
            return false;
        }) || null;

        let actionGuard = {
            hasPendingTask: Boolean(myTask),
            activeTaskId: myTask?.id || null,
            canApprove: false,
            canReject: false,
            canRequestChanges: false,
            canReassign: false,
            canResubmit: instance.status === "CHANGES_REQUESTED" && (ctx.isAdmin || Number(instance.requester_id) === ctx.userId),
            sodBlockReason: null,
            limitBlockReason: null
        };

        if (myTask && ["IN_PROGRESS", "ESCALATED"].includes(instance.status)) {
            const frozenSteps = instance.frozen_definition_json?.steps_json || [];
            const stepCfg = frozenSteps.find((s) => Number(s.step_order) === Number(activeStep.step_order)) || {};
            const sod = await checkSeparationOfDuties({
                instanceId: instance.id,
                requesterId: instance.requester_id,
                actorId: ctx.userId,
                delegatedFromUserId: myTask.delegated_from_user_id,
                sodPolicy: instance.frozen_definition_json?.sod_policy_json || {}
            });
            const limit = await checkApprovalLimit({
                organizationId: ctx.organizationId,
                companyId: ctx.companyId,
                actorId: ctx.userId,
                processType: instance.process_type,
                stepConfig: stepCfg,
                taskLimitOverride: myTask.approval_limit_applied,
                requestAmount: instance.request_amount,
                requestQuantity: instance.request_quantity
            });

            actionGuard = {
                ...actionGuard,
                canApprove: sod.allowed && limit.allowed,
                canReject: sod.allowed,
                canRequestChanges: sod.allowed,
                canReassign: sod.allowed,
                sodBlockReason: sod.allowed ? null : sod.reason,
                limitBlockReason: limit.allowed ? null : limit.reason
            };
        }

        return res.status(200).json({
            success: true,
            instance,
            steps: stepsWithTasks,
            auditLogs: auditLogs.map((a) => ({
                ...a,
                metadata_json: safeJsonParse(a.metadata_json, null)
            })),
            actionGuard
        });
    } catch (err) {
        return handleError(res, err, "Failed to load workflow request detail.");
    }
};

exports.startWorkflowInstanceHandler = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const {
            process_type,
            source_entity_id = null,
            version_id = null,
            title = null,
            amount = null,
            quantity = null,
            currency = "INR",
            department_id = null,
            payload = {}
        } = req.body || {};
        const normalizedProcess = assertAllowedProcessType(process_type);
        await seedWorkflowTemplates(ctx.organizationId, ctx.companyId);

        let snapshot;
        if (normalizedProcess === "ADMIN_REQUEST" && !source_entity_id) {
            if (!title || !String(title).trim()) {
                throw new WorkflowValidationError("Title is required when starting an ADMIN_REQUEST workflow.");
            }
            snapshot = {
                sourceEntityType: SOURCE_ENTITY_TYPES.ADMIN_REQUEST,
                requesterId: ctx.userId,
                departmentId: department_id ? Number(department_id) : null,
                title: String(title).trim(),
                amount: amount !== null && amount !== "" ? Number(amount) : null,
                quantity: quantity !== null && quantity !== "" ? Number(quantity) : null,
                currency,
                payload: payload || {}
            };
        } else {
            snapshot = await fetchSourceSnapshot({
                organizationId: ctx.organizationId,
                companyId: ctx.companyId,
                processType: normalizedProcess,
                sourceEntityId: Number(source_entity_id)
            });
        }

        const started = await startWorkflow({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            processType: normalizedProcess,
            sourceEntityType: snapshot.sourceEntityType,
            sourceEntityId: Number(source_entity_id || 0),
            requesterId: snapshot.requesterId,
            title: snapshot.title,
            amount: snapshot.amount,
            quantity: snapshot.quantity,
            currency: snapshot.currency,
            departmentId: snapshot.departmentId,
            payload: snapshot.payload,
            versionId: version_id ? Number(version_id) : null,
            ipAddress: ctx.ipAddress,
            deviceId: ctx.deviceId
        });

        await notifyActiveStepTasks({
            io: req.app.get("io"),
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            instanceId: started.instance_id
        });

        return res.status(201).json({ success: true, ...started });
    } catch (err) {
        return handleError(res, err, "Failed to start workflow instance.");
    }
};

// ─── TASK DECISIONS (APPROVE, REJECT, REQUEST_CHANGES, REASSIGN, RESUBMIT) ──

const executeDecisionEndpoint = (action) => async (req, res) => {
    try {
        const ctx = getCtx(req);
        const instanceId = Number(req.params.id);
        const taskId = Number(req.params.taskId);
        const { comment = null, target_user_id = null } = req.body || {};

        const result = await handleTaskDecision({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            instanceId,
            taskId,
            actorId: ctx.userId,
            action,
            comment,
            targetUserId: target_user_id ? Number(target_user_id) : null,
            ipAddress: ctx.ipAddress,
            deviceId: ctx.deviceId
        });

        const io = req.app.get("io");
        const [instRows] = await db.execute(`SELECT * FROM workflow_instances WHERE id = ? LIMIT 1`, [instanceId]);
        const instance = instRows[0];

        if (instance && ["APPROVED", "REJECTED", "CHANGES_REQUESTED"].includes(result.instance_status)) {
            await applyWorkflowOutcome({
                organizationId: ctx.organizationId,
                companyId: ctx.companyId,
                instance,
                outcomeStatus: result.instance_status,
                actorId: ctx.userId,
                comment,
                io
            });
        }

        if (result.instance_status === "IN_PROGRESS") {
            await notifyActiveStepTasks({
                io,
                organizationId: ctx.organizationId,
                companyId: ctx.companyId,
                instanceId
            });
        }

        return res.status(200).json({ success: true, ...result });
    } catch (err) {
        return handleError(res, err, `Failed to ${action.toLowerCase()} task.`);
    }
};

exports.approveTaskHandler = executeDecisionEndpoint("APPROVE");
exports.rejectTaskHandler = executeDecisionEndpoint("REJECT");
exports.requestChangesTaskHandler = executeDecisionEndpoint("REQUEST_CHANGES");
exports.reassignTaskHandler = executeDecisionEndpoint("REASSIGN");

exports.resubmitWorkflowHandler = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const instanceId = Number(req.params.id);
        const { title = null, amount = undefined, quantity = undefined, payload = null, comment = null } = req.body || {};

        assertNoPurchaseWorkflowText(title, comment);

        const result = await resubmitWorkflow({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            instanceId,
            actorId: ctx.userId,
            updatedTitle: title,
            updatedAmount: amount,
            updatedQuantity: quantity,
            updatedPayload: payload,
            comment,
            ipAddress: ctx.ipAddress,
            deviceId: ctx.deviceId
        });

        const io = req.app.get("io");
        const [instRows] = await db.execute(`SELECT * FROM workflow_instances WHERE id = ? LIMIT 1`, [instanceId]);
        if (instRows[0]) {
            await applyWorkflowOutcome({
                organizationId: ctx.organizationId,
                companyId: ctx.companyId,
                instance: instRows[0],
                outcomeStatus: "IN_PROGRESS",
                actorId: ctx.userId,
                comment,
                io
            });
        }

        await notifyActiveStepTasks({
            io,
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            instanceId
        });

        return res.status(200).json({ success: true, ...result });
    } catch (err) {
        return handleError(res, err, "Failed to resubmit workflow request.");
    }
};

// ─── DELEGATION SETTINGS & APPROVAL LIMITS (WF-05) ──────────────────────────

exports.listDelegations = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const viewAll = ctx.isAdmin && req.query.scope === "all";
        const params = [ctx.organizationId, ctx.companyId];
        let filterSql = "";
        if (!viewAll) {
            filterSql = " AND (wd.delegator_id = ? OR wd.delegatee_id = ?)";
            params.push(ctx.userId, ctx.userId);
        }

        const [rows] = await db.execute(
            `SELECT wd.*,
                    d1.name AS delegator_name, d1.designation AS delegator_designation,
                    d2.name AS delegatee_name, d2.designation AS delegatee_designation
             FROM workflow_delegations wd
             JOIN users d1 ON d1.id = wd.delegator_id
             JOIN users d2 ON d2.id = wd.delegatee_id
             WHERE wd.organization_id = ? AND wd.company_id = ? ${filterSql}
             ORDER BY wd.start_at DESC`,
            params
        );

        return res.status(200).json({ success: true, delegations: rows });
    } catch (err) {
        return handleError(res, err, "Failed to load delegations.");
    }
};

exports.createDelegation = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const {
            delegator_id,
            delegatee_id,
            start_at,
            end_at,
            reason = null
        } = req.body || {};

        const delegatorId = ctx.isAdmin && delegator_id ? Number(delegator_id) : ctx.userId;
        const delegateeId = Number(delegatee_id);

        if (!delegateeId) throw new WorkflowValidationError("Delegatee user is required.");
        if (delegatorId === delegateeId) {
            throw new WorkflowValidationError("You cannot delegate approvals to yourself.");
        }
        if (!start_at || !end_at || new Date(end_at) <= new Date(start_at)) {
            throw new WorkflowValidationError("Valid start and end dates are required (end date must follow start date).");
        }

        const [ins] = await db.execute(
            `INSERT INTO workflow_delegations
             (organization_id, company_id, delegator_id, delegatee_id, start_at, end_at, reason, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                ctx.organizationId,
                ctx.companyId,
                delegatorId,
                delegateeId,
                new Date(start_at),
                new Date(end_at),
                reason,
                ctx.userId
            ]
        );

        return res.status(201).json({ success: true, id: ins.insertId, message: "Delegation saved." });
    } catch (err) {
        return handleError(res, err, "Failed to create delegation.");
    }
};

exports.updateDelegation = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const id = Number(req.params.id);
        const [rows] = await db.execute(
            `SELECT * FROM workflow_delegations WHERE id = ? AND organization_id = ? AND company_id = ? LIMIT 1`,
            [id, ctx.organizationId, ctx.companyId]
        );
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Delegation not found." });
        if (!ctx.isAdmin && Number(rows[0].delegator_id) !== ctx.userId) {
            return res.status(403).json({ success: false, message: "Not authorized to update this delegation." });
        }

        const { end_at, reason } = req.body || {};

        await db.execute(
            `UPDATE workflow_delegations
             SET end_at = COALESCE(?, end_at),
                 reason = COALESCE(?, reason)
             WHERE id = ?`,
            [
                end_at ? new Date(end_at) : null,
                reason !== undefined ? reason : null,
                id
            ]
        );

        return res.status(200).json({ success: true, message: "Delegation updated." });
    } catch (err) {
        return handleError(res, err, "Failed to update delegation.");
    }
};

exports.deleteDelegation = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const id = Number(req.params.id);
        const [rows] = await db.execute(
            `SELECT * FROM workflow_delegations WHERE id = ? AND organization_id = ? AND company_id = ? LIMIT 1`,
            [id, ctx.organizationId, ctx.companyId]
        );
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Delegation not found." });
        if (!ctx.isAdmin && Number(rows[0].delegator_id) !== ctx.userId) {
            return res.status(403).json({ success: false, message: "Not authorized to delete this delegation." });
        }
        await db.execute(`DELETE FROM workflow_delegations WHERE id = ?`, [id]);
        return res.status(200).json({ success: true, message: "Delegation deleted." });
    } catch (err) {
        return handleError(res, err, "Failed to delete delegation.");
    }
};

exports.listApprovalLimits = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const [rows] = await db.execute(
            `SELECT wal.*,
                    CASE
                        WHEN wal.scope_type = 'USER' THEN u.name
                        WHEN wal.scope_type = 'USER_TYPE' THEN ut.type_name
                        ELSE d.department_name
                    END AS scope_label
             FROM workflow_approval_limits wal
             LEFT JOIN users u ON wal.scope_type = 'USER' AND u.id = wal.scope_id
             LEFT JOIN user_types ut ON wal.scope_type = 'USER_TYPE' AND ut.id = wal.scope_id
             LEFT JOIN departments d ON wal.scope_type = 'DEPARTMENT_ROLE' AND d.id = wal.scope_id
             WHERE wal.organization_id = ? AND wal.company_id = ?
             ORDER BY wal.process_type ASC, wal.scope_type ASC`,
            [ctx.organizationId, ctx.companyId]
        );
        return res.status(200).json({ success: true, limits: rows });
    } catch (err) {
        return handleError(res, err, "Failed to load approval limits.");
    }
};

exports.upsertApprovalLimit = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const {
            scope_type = "USER_TYPE",
            scope_id,
            process_type,
            max_amount = null,
            max_hours = null,
            currency = "INR",
            is_active = 1
        } = req.body || {};

        const normalizedProcess = assertAllowedProcessType(process_type);
        await seedWorkflowTemplates(ctx.organizationId, ctx.companyId);
        if (!["USER_TYPE", "USER", "DEPARTMENT_ROLE"].includes(scope_type)) {
            throw new WorkflowValidationError("Invalid scope_type.");
        }
        if (!scope_id) throw new WorkflowValidationError("scope_id is required.");

        await db.execute(
            `INSERT INTO workflow_approval_limits
             (organization_id, company_id, scope_type, scope_id, process_type, max_amount, max_hours, currency, is_active, updated_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               max_amount = VALUES(max_amount),
               max_hours = VALUES(max_hours),
               currency = VALUES(currency),
               is_active = VALUES(is_active),
               updated_by = VALUES(updated_by)`,
            [
                ctx.organizationId,
                ctx.companyId,
                scope_type,
                Number(scope_id),
                normalizedProcess,
                max_amount !== null && max_amount !== "" ? Number(max_amount) : null,
                max_hours !== null && max_hours !== "" ? Number(max_hours) : null,
                currency,
                is_active ? 1 : 0,
                ctx.userId
            ]
        );

        return res.status(200).json({ success: true, message: "Approval limit saved." });
    } catch (err) {
        return handleError(res, err, "Failed to save approval limit.");
    }
};

// ─── WORKFLOW HISTORY & REPORTS (WF-06) ─────────────────────────────────────

const buildHistoryQuery = ({ organizationId, companyId, query }) => {
    const params = [organizationId, companyId];
    let whereSql = "WHERE wi.organization_id = ? AND wi.company_id = ?";

    if (query.status) {
        whereSql += " AND wi.status = ?";
        params.push(String(query.status).toUpperCase());
    }
    if (query.process_type) {
        whereSql += " AND wi.process_type = ?";
        params.push(assertAllowedProcessType(query.process_type));
    }
    if (query.start_date) {
        whereSql += " AND wi.started_at >= ?";
        params.push(query.start_date);
    }
    if (query.end_date) {
        whereSql += " AND wi.started_at <= ?";
        params.push(`${query.end_date} 23:59:59`);
    }
    if (query.search) {
        whereSql += " AND (wi.instance_code LIKE ? OR wi.request_title LIKE ? OR req_u.name LIKE ? OR wd.name LIKE ?)";
        const like = `%${String(query.search).trim()}%`;
        params.push(like, like, like, like);
    }

    return { whereSql, params };
};

exports.getWorkflowHistory = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const { whereSql, params } = buildHistoryQuery({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            query: req.query
        });

        const [rows] = await db.execute(
            `SELECT wi.id, wi.instance_code, wi.process_type, wi.source_entity_type, wi.source_entity_id,
                    wi.request_title, wi.request_amount, wi.request_quantity, wi.currency,
                    wi.status, wi.current_step_order, wi.started_at, wi.completed_at, wi.sla_due_at,
                    wd.name AS workflow_name, wv.version_number,
                    req_u.name AS requester_name, dept.department_name,
                    TIMESTAMPDIFF(MINUTE, wi.started_at, COALESCE(wi.completed_at, NOW())) AS duration_minutes,
                    (SELECT COUNT(*) FROM workflow_instance_steps wis WHERE wis.instance_id = wi.id AND wis.escalated_at IS NOT NULL) AS escalation_count
             FROM workflow_instances wi
             JOIN workflow_definitions wd ON wd.id = wi.definition_id
             JOIN workflow_versions wv ON wv.id = wi.workflow_version_id
             JOIN users req_u ON req_u.id = wi.requester_id
             LEFT JOIN departments dept ON dept.id = wi.department_id
             ${whereSql}
             ORDER BY wi.started_at DESC, wi.id DESC
             LIMIT 250`,
            params
        );

        return res.status(200).json({ success: true, history: rows });
    } catch (err) {
        return handleError(res, err, "Failed to load workflow history.");
    }
};

exports.getWorkflowReportsSummary = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const { whereSql, params } = buildHistoryQuery({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            query: req.query
        });

        const [
            [kpiRows],
            [byProcess],
            [byDepartment],
            [bottlenecks]
        ] = await Promise.all([
            db.execute(
                `SELECT COUNT(*) AS total_requests,
                        SUM(CASE WHEN wi.status = 'APPROVED' THEN 1 ELSE 0 END) AS approved_count,
                        SUM(CASE WHEN wi.status = 'REJECTED' THEN 1 ELSE 0 END) AS rejected_count,
                        SUM(CASE WHEN wi.status IN ('IN_PROGRESS', 'CHANGES_REQUESTED') THEN 1 ELSE 0 END) AS in_progress_count,
                        SUM(CASE WHEN wi.status = 'ESCALATED' THEN 1 ELSE 0 END) AS escalated_count,
                        ROUND(AVG(CASE WHEN wi.completed_at IS NOT NULL THEN TIMESTAMPDIFF(MINUTE, wi.started_at, wi.completed_at) / 60.0 END), 2) AS avg_turnaround_hours,
                        ROUND(
                            100.0 * SUM(CASE WHEN NOT EXISTS (
                                SELECT 1 FROM workflow_instance_steps wis
                                WHERE wis.instance_id = wi.id AND wis.escalated_at IS NOT NULL
                            ) THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0),
                            1
                        ) AS sla_compliance_pct
                 FROM workflow_instances wi
                 JOIN workflow_definitions wd ON wd.id = wi.definition_id
                 JOIN users req_u ON req_u.id = wi.requester_id
                 ${whereSql}`,
                params
            ),
            db.execute(
                `SELECT wi.process_type,
                        COUNT(*) AS total,
                        SUM(CASE WHEN wi.status = 'APPROVED' THEN 1 ELSE 0 END) AS approved,
                        SUM(CASE WHEN wi.status = 'REJECTED' THEN 1 ELSE 0 END) AS rejected,
                        ROUND(AVG(CASE WHEN wi.completed_at IS NOT NULL THEN TIMESTAMPDIFF(MINUTE, wi.started_at, wi.completed_at) / 60.0 END), 2) AS avg_hours
                 FROM workflow_instances wi
                 JOIN workflow_definitions wd ON wd.id = wi.definition_id
                 JOIN users req_u ON req_u.id = wi.requester_id
                 ${whereSql}
                 GROUP BY wi.process_type
                 ORDER BY total DESC`,
                params
            ),
            db.execute(
                `SELECT COALESCE(dept.department_name, 'Unassigned') AS department_name,
                        COUNT(*) AS total,
                        ROUND(AVG(CASE WHEN wi.completed_at IS NOT NULL THEN TIMESTAMPDIFF(MINUTE, wi.started_at, wi.completed_at) / 60.0 END), 2) AS avg_hours
                 FROM workflow_instances wi
                 JOIN workflow_definitions wd ON wd.id = wi.definition_id
                 JOIN users req_u ON req_u.id = wi.requester_id
                 LEFT JOIN departments dept ON dept.id = wi.department_id
                 ${whereSql}
                 GROUP BY COALESCE(dept.department_name, 'Unassigned')
                 ORDER BY total DESC
                 LIMIT 10`,
                params
            ),
            db.execute(
                `SELECT wis.step_name, wi.process_type,
                        COUNT(*) AS step_executions,
                        SUM(CASE WHEN wis.escalated_at IS NOT NULL THEN 1 ELSE 0 END) AS breach_count,
                        ROUND(AVG(TIMESTAMPDIFF(MINUTE, wis.activated_at, COALESCE(wis.completed_at, NOW())) / 60.0), 2) AS avg_step_hours
                 FROM workflow_instance_steps wis
                 JOIN workflow_instances wi ON wi.id = wis.instance_id
                 JOIN workflow_definitions wd ON wd.id = wi.definition_id
                 JOIN users req_u ON req_u.id = wi.requester_id
                 ${whereSql} AND wis.activated_at IS NOT NULL
                 GROUP BY wis.step_name, wi.process_type
                 ORDER BY avg_step_hours DESC
                 LIMIT 10`,
                params
            )
        ]);

        return res.status(200).json({
            success: true,
            summary: kpiRows[0] || {},
            byProcess,
            byDepartment,
            bottlenecks
        });
    } catch (err) {
        return handleError(res, err, "Failed to generate workflow reports.");
    }
};
