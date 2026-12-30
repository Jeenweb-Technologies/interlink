const db = require("../config/db.js");
const {
    ensureCompanyTicketDefaults,
    safeJsonParse,
    slugify
} = require("../models/ticketModel.js");
const { evaluateTicketRouting } = require("../services/ticketRoutingService.js");
const {
    resolveSlaPolicy,
    computeSlaDeadlines,
    addSlaMinutes,
    resolveEscalationTarget
} = require("../services/ticketSlaService.js");
const { getUserAclContext, buildAclSqlFilter } = require("../models/knowledgeBaseModel.js");
const { isModuleEnabledForOrg } = require("../services/moduleService.js");
const { createAuditLog, logRequestAudit } = require("../models/auditLogModel.js");
const { getIO } = require("../socket.js");
const { persistUploadedFiles } = require("../middleware/uploadMiddleware.js");
const storageService = require("../services/storageService.js");

const isKbModuleEnabledForUser = async (reqUser) => {
    const roleLower = String(reqUser?.role || "").toLowerCase();
    if (roleLower === "super admin" || roleLower === "super_admin" || roleLower === "developer") {
        return true;
    }
    const orgId = Number(reqUser?.organization_id || 1);
    return isModuleEnabledForOrg(orgId, "knowledge_base");
};

const ensureKbModuleEnabled = async (req, res) => {
    if (await isKbModuleEnabledForUser(req.user)) {
        return true;
    }
    res.status(403).json({
        success: false,
        code: "MODULE_NOT_ENABLED",
        module: "knowledge_base",
        message: "The 'knowledge_base' module is not enabled for your organization."
    });
    return false;
};

const STOPWORDS = new Set([
    "the", "and", "for", "with", "that", "this", "from", "have", "are", "was", "were",
    "will", "would", "could", "should", "about", "what", "when", "where", "which", "who",
    "how", "can", "you", "your", "our", "they", "them", "please", "thanks", "hello", "hey",
    "need", "help", "into", "just", "more", "some", "also", "been", "being", "does", "did",
    "issue", "ticket", "problem", "error", "unable", "cannot"
]);

const extractKeywords = (text = "") => {
    const tokens = String(text)
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
    return [...new Set(tokens)].slice(0, 8);
};

/**
 * Resolve RBAC + support agent context for the authenticated user
 */
const getTicketPermissionContext = async (user) => {
    const tenantId = user?.organization_id || user?.tenant_id || 1;
    const companyId = user?.company_id || 1;
    const userId = user?.id || 0;
    const role = String(user?.role || "").toLowerCase();
    const isSuper = role === "super_admin" || role === "super admin" || role === "developer";
    const isAdmin = isSuper || role === "admin";

    if (isAdmin) {
        return {
            tenantId,
            companyId,
            userId,
            isSuper,
            isAdmin: true,
            isAgent: true,
            canRead: true,
            canWrite: true,
            canUpdate: true,
            canDelete: true
        };
    }

    let canRead = false;
    let canWrite = false;
    let canUpdate = false;
    let canDelete = false;

    const [uRows] = await db.execute("SELECT user_type_id FROM users WHERE id = ? LIMIT 1", [userId]);
    const userTypeId = uRows.length > 0 ? uRows[0].user_type_id : null;

    if (userTypeId) {
        const [pRows] = await db.execute(
            `SELECT can_read, can_write, can_update, can_delete
             FROM user_type_permissions
             WHERE user_type_id = ? AND master_name = 'tickets' LIMIT 1`,
            [userTypeId]
        );
        if (pRows.length > 0) {
            canRead = Boolean(pRows[0].can_read);
            canWrite = Boolean(pRows[0].can_write);
            canUpdate = Boolean(pRows[0].can_update);
            canDelete = Boolean(pRows[0].can_delete);
        }
    }

    // Queue membership automatically confers support-agent privileges for queues
    const [qMem] = await db.execute(
        `SELECT tqm.id
         FROM ticket_queue_members tqm
         JOIN ticket_queues tq ON tq.id = tqm.queue_id
         WHERE tqm.user_id = ? AND tq.tenant_id = ? AND tq.company_id = ? AND tq.is_active = 1
         LIMIT 1`,
        [userId, tenantId, companyId]
    );
    const isQueueMember = qMem.length > 0;
    const isAgent = canUpdate || isQueueMember;

    return {
        tenantId,
        companyId,
        userId,
        isSuper,
        isAdmin: false,
        isAgent,
        canRead: canRead || isQueueMember,
        canWrite: canWrite || isQueueMember,
        canUpdate: canUpdate || isQueueMember,
        canDelete
    };
};

const canAccessTicket = async (ctx, ticket) => {
    if (!ticket) return false;
    if (!ctx.isSuper && (Number(ticket.tenant_id) !== Number(ctx.tenantId) || Number(ticket.company_id) !== Number(ctx.companyId))) {
        return false;
    }
    if (ctx.isAdmin || ctx.isAgent) return true;
    if (Number(ticket.requester_id) === Number(ctx.userId) || Number(ticket.assignee_id) === Number(ctx.userId)) {
        return true;
    }
    const [wRows] = await db.execute(
        "SELECT 1 FROM ticket_watchers WHERE ticket_id = ? AND user_id = ? LIMIT 1",
        [ticket.id, ctx.userId]
    );
    return wRows.length > 0;
};

const logTicketAudit = async ({
    ticketId,
    tenantId,
    companyId,
    actorId,
    action,
    oldValue = null,
    newValue = null,
    description
}) => {
    await db.execute(
        `INSERT INTO ticket_audit_logs
         (ticket_id, tenant_id, company_id, actor_id, action, old_value, new_value, description)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            ticketId,
            tenantId,
            companyId,
            actorId || null,
            action,
            oldValue !== null ? JSON.stringify(oldValue) : null,
            newValue !== null ? JSON.stringify(newValue) : null,
            description
        ]
    );
};

const generateNextTicketCode = async (tenantId) => {
    const [rows] = await db.execute(
        "SELECT COALESCE(MAX(id), 0) AS max_id FROM tickets WHERE tenant_id = ?",
        [tenantId]
    );
    const nextNum = 1001 + Number(rows[0]?.max_id || 0);
    return `TKT-${nextNum}`;
};

// ─── METADATA & QUEUE SUMMARY ────────────────────────────────────────────────

exports.getTicketMetadata = async (req, res) => {
    try {
        const ctx = await getTicketPermissionContext(req.user);
        if (!ctx.canRead) {
            return res.status(403).json({ success: false, message: "Access denied for Support Tickets." });
        }

        await ensureCompanyTicketDefaults(ctx.tenantId, ctx.companyId);

        const [
            [categories],
            [queues],
            [queueMembers],
            [slaPolicies],
            [rules],
            [users],
            [departments],
            [labels],
            [projects]
        ] = await Promise.all([
            db.execute(
                `SELECT c.*, q.name AS default_queue_name, s.name AS default_sla_name
                 FROM ticket_categories c
                 LEFT JOIN ticket_queues q ON q.id = c.default_queue_id
                 LEFT JOIN ticket_sla_policies s ON s.id = c.default_sla_policy_id
                 WHERE c.tenant_id = ? AND c.company_id = ?
                 ORDER BY c.sort_order ASC, c.name ASC`,
                [ctx.tenantId, ctx.companyId]
            ),
            db.execute(
                `SELECT q.*, d.department_name, u.name AS default_assignee_name, eu.name AS escalation_user_name
                 FROM ticket_queues q
                 LEFT JOIN departments d ON d.id = q.department_id
                 LEFT JOIN users u ON u.id = q.default_assignee_id
                 LEFT JOIN users eu ON eu.id = q.escalation_user_id
                 WHERE q.tenant_id = ? AND q.company_id = ?
                 ORDER BY q.is_default DESC, q.name ASC`,
                [ctx.tenantId, ctx.companyId]
            ),
            db.execute(
                `SELECT tqm.*, u.name, u.email, u.designation, u.active
                 FROM ticket_queue_members tqm
                 JOIN ticket_queues tq ON tq.id = tqm.queue_id
                 JOIN users u ON u.id = tqm.user_id
                 WHERE tq.tenant_id = ? AND tq.company_id = ?
                 ORDER BY tqm.member_role DESC, u.name ASC`,
                [ctx.tenantId, ctx.companyId]
            ),
            db.execute(
                `SELECT s.*, c.name AS category_name, eu.name AS escalate_to_user_name
                 FROM ticket_sla_policies s
                 LEFT JOIN ticket_categories c ON c.id = s.category_id
                 LEFT JOIN users eu ON eu.id = s.escalate_to_user_id
                 WHERE s.tenant_id = ? AND s.company_id = ?
                 ORDER BY s.is_default DESC, s.first_response_minutes ASC`,
                [ctx.tenantId, ctx.companyId]
            ),
            db.execute(
                `SELECT * FROM ticket_assignment_rules
                 WHERE tenant_id = ? AND company_id = ?
                 ORDER BY priority_order ASC, id ASC`,
                [ctx.tenantId, ctx.companyId]
            ),
            db.execute(
                `SELECT u.id, u.name, u.email, u.role, u.designation, u.department_id, d.department_name
                 FROM users u
                 LEFT JOIN departments d ON d.id = u.department_id
                 WHERE u.active = 1 AND (u.company_id = ? OR u.company_id IS NULL)
                 ORDER BY u.name ASC`,
                [ctx.companyId]
            ),
            db.execute(
                `SELECT id, department_name FROM departments
                 WHERE status = 'ACTIVE' AND (company_id = ? OR company_id IS NULL)
                 ORDER BY department_name ASC`,
                [ctx.companyId]
            ),
            db.execute(
                `SELECT id, name, color FROM task_labels
                 WHERE tenant_id = ? OR tenant_id = 1
                 ORDER BY name ASC`,
                [ctx.tenantId]
            ),
            db.execute(
                `SELECT id, name, code, status FROM projects
                 WHERE deleted_at IS NULL AND tenant_id = ? AND company_id = ?
                 ORDER BY name ASC`,
                [ctx.tenantId, ctx.companyId]
            )
        ]);

        // Nest members under queues
        const membersByQueue = new Map();
        for (const m of queueMembers) {
            if (!membersByQueue.has(m.queue_id)) membersByQueue.set(m.queue_id, []);
            membersByQueue.get(m.queue_id).push(m);
        }
        const hydratedQueues = queues.map((q) => ({
            ...q,
            members: membersByQueue.get(q.id) || []
        }));

        const formattedRules = rules.map((r) => ({
            ...r,
            conditions: safeJsonParse(r.conditions_json, {}),
            actions: safeJsonParse(r.actions_json, {})
        }));

        const formattedSla = slaPolicies.map((s) => ({
            ...s,
            business_hours: safeJsonParse(s.business_hours_json, null)
        }));

        return res.status(200).json({
            success: true,
            data: {
                permissions: {
                    isAdmin: ctx.isAdmin,
                    isAgent: ctx.isAgent,
                    canRead: ctx.canRead,
                    canWrite: ctx.canWrite,
                    canUpdate: ctx.canUpdate,
                    canDelete: ctx.canDelete
                },
                categories,
                queues: hydratedQueues,
                slaPolicies: formattedSla,
                assignmentRules: ctx.isAgent ? formattedRules : [],
                users,
                departments,
                labels,
                projects
            }
        });
    } catch (err) {
        console.error("[Tickets] getTicketMetadata error:", err);
        return res.status(500).json({ success: false, message: "Failed to load ticket metadata." });
    }
};

exports.getTicketQueueSummary = async (req, res) => {
    try {
        const ctx = await getTicketPermissionContext(req.user);
        if (!ctx.canRead) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        let scopeSql = "t.tenant_id = ? AND t.company_id = ? AND t.deleted_at IS NULL";
        const params = [ctx.tenantId, ctx.companyId];

        if (!ctx.isAgent) {
            scopeSql += " AND (t.requester_id = ? OR t.assignee_id = ? OR EXISTS (SELECT 1 FROM ticket_watchers tw WHERE tw.ticket_id = t.id AND tw.user_id = ?))";
            params.push(ctx.userId, ctx.userId, ctx.userId);
        }

        const [summaryRows] = await db.execute(
            `SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN t.status IN ('open', 'in_progress', 'pending_requester', 'escalated') THEN 1 ELSE 0 END) AS active_total,
                SUM(CASE WHEN t.assignee_id IS NULL AND t.status IN ('open', 'in_progress', 'escalated') THEN 1 ELSE 0 END) AS unassigned,
                SUM(CASE WHEN t.status = 'open' THEN 1 ELSE 0 END) AS open_count,
                SUM(CASE WHEN t.status = 'in_progress' THEN 1 ELSE 0 END) AS in_progress_count,
                SUM(CASE WHEN t.status = 'pending_requester' THEN 1 ELSE 0 END) AS pending_count,
                SUM(CASE WHEN t.status = 'escalated' THEN 1 ELSE 0 END) AS escalated_count,
                SUM(CASE WHEN t.status IN ('resolved', 'closed') THEN 1 ELSE 0 END) AS resolved_count,
                SUM(CASE WHEN (t.resolution_breached = 1 OR t.first_response_breached = 1) AND t.status NOT IN ('resolved', 'closed', 'merged') THEN 1 ELSE 0 END) AS sla_breached_count,
                SUM(CASE WHEN t.requester_id = ? THEN 1 ELSE 0 END) AS my_requests_count,
                SUM(CASE WHEN t.assignee_id = ? AND t.status NOT IN ('resolved', 'closed', 'merged') THEN 1 ELSE 0 END) AS assigned_to_me_count
             FROM tickets t
             WHERE ${scopeSql}`,
            [ctx.userId, ctx.userId, ...params]
        );

        const [queueCounts] = await db.execute(
            `SELECT q.id, q.name, q.slug, q.assignment_strategy, q.default_assignee_id,
                    (SELECT COUNT(*) FROM ticket_queue_members tqm
                     JOIN users u ON u.id = tqm.user_id AND u.active = 1
                     WHERE tqm.queue_id = q.id AND tqm.is_available = 1) AS agent_count,
                    COUNT(CASE WHEN t.status NOT IN ('resolved', 'closed', 'merged') THEN 1 END) AS active_count,
                    COUNT(CASE WHEN t.assignee_id IS NULL AND t.status IN ('open', 'in_progress', 'escalated') THEN 1 END) AS unassigned_count
             FROM ticket_queues q
             LEFT JOIN tickets t ON t.queue_id = q.id AND ${scopeSql}
             WHERE q.tenant_id = ? AND q.company_id = ? AND q.is_active = 1
             GROUP BY q.id, q.name, q.slug, q.assignment_strategy, q.default_assignee_id
             ORDER BY q.is_default DESC, q.name ASC`,
            [...params, ctx.tenantId, ctx.companyId]
        );

        return res.status(200).json({
            success: true,
            summary: summaryRows[0] || {},
            queues: queueCounts
        });
    } catch (err) {
        console.error("[Tickets] getTicketQueueSummary error:", err);
        return res.status(500).json({ success: false, message: "Failed to load queue summary." });
    }
};

// ─── TICKET LIST & DETAIL ────────────────────────────────────────────────────

exports.getTickets = async (req, res) => {
    try {
        const ctx = await getTicketPermissionContext(req.user);
        if (!ctx.canRead) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        const {
            scope = "all",
            queue_id,
            category_id,
            status,
            priority,
            assignee_id,
            requester_id,
            label_id,
            sla_state,
            search = "",
            page = 1,
            limit = 50
        } = req.query;

        const where = ["t.tenant_id = ?", "t.company_id = ?", "t.deleted_at IS NULL"];
        const params = [ctx.tenantId, ctx.companyId];

        if (!ctx.isAgent) {
            where.push("(t.requester_id = ? OR t.assignee_id = ? OR EXISTS (SELECT 1 FROM ticket_watchers tw WHERE tw.ticket_id = t.id AND tw.user_id = ?))");
            params.push(ctx.userId, ctx.userId, ctx.userId);
        }

        if (scope === "my_requests") {
            where.push("t.requester_id = ?");
            params.push(ctx.userId);
        } else if (scope === "assigned_to_me") {
            where.push("t.assignee_id = ?");
            params.push(ctx.userId);
        } else if (scope === "unassigned") {
            where.push("t.assignee_id IS NULL AND t.status NOT IN ('resolved', 'closed', 'merged')");
        } else if (scope === "escalated") {
            where.push("t.status = 'escalated'");
        } else if (scope === "sla_breached") {
            where.push("(t.resolution_breached = 1 OR t.first_response_breached = 1) AND t.status NOT IN ('resolved', 'closed', 'merged')");
        }

        if (queue_id) {
            where.push("t.queue_id = ?");
            params.push(Number(queue_id));
        }
        if (category_id) {
            where.push("t.category_id = ?");
            params.push(Number(category_id));
        }
        if (status) {
            const statuses = String(status).split(",").map((s) => s.trim()).filter(Boolean);
            if (statuses.length > 0) {
                where.push(`t.status IN (${statuses.map(() => "?").join(",")})`);
                params.push(...statuses);
            }
        }
        if (priority) {
            where.push("t.priority = ?");
            params.push(priority);
        }
        if (assignee_id) {
            where.push("t.assignee_id = ?");
            params.push(Number(assignee_id));
        }
        if (requester_id) {
            where.push("t.requester_id = ?");
            params.push(Number(requester_id));
        }
        if (label_id) {
            where.push("EXISTS (SELECT 1 FROM ticket_labels_map tlm WHERE tlm.ticket_id = t.id AND tlm.label_id = ?)");
            params.push(Number(label_id));
        }
        if (sla_state === "breached") {
            where.push("(t.resolution_breached = 1 OR t.first_response_breached = 1)");
        } else if (sla_state === "at_risk") {
            where.push("t.sla_warning_sent_at IS NOT NULL AND t.resolution_breached = 0 AND t.status NOT IN ('resolved', 'closed', 'merged')");
        }
        if (search && search.trim()) {
            const term = `%${search.trim()}%`;
            where.push("(t.ticket_code LIKE ? OR t.subject LIKE ? OR t.description LIKE ? OR req_u.name LIKE ?)");
            params.push(term, term, term, term);
        }

        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const pageLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
        const offset = (pageNum - 1) * pageLimit;

        const whereSQL = where.join(" AND ");

        const [countRows] = await db.execute(
            `SELECT COUNT(*) AS total
             FROM tickets t
             LEFT JOIN users req_u ON req_u.id = t.requester_id
             WHERE ${whereSQL}`,
            params
        );
        const total = Number(countRows[0]?.total || 0);

        const [rows] = await db.execute(
            `SELECT t.*,
                    c.name AS category_name, c.color AS category_color, c.icon AS category_icon,
                    q.name AS queue_name,
                    d.department_name AS team_name,
                    req_u.name AS requester_name, req_u.email AS requester_email,
                    asg_u.name AS assignee_name, asg_u.email AS assignee_email,
                    p.name AS project_name, p.code AS project_code,
                    sla.name AS sla_policy_name,
                    (SELECT COUNT(*) FROM ticket_comments tc WHERE tc.ticket_id = t.id AND (? = 1 OR tc.visibility = 'public_reply')) AS comment_count,
                    (SELECT COUNT(*) FROM ticket_attachments ta WHERE ta.ticket_id = t.id) AS attachment_count,
                    (SELECT COUNT(*) FROM tasks tk WHERE tk.ticket_id = t.id AND tk.deleted_at IS NULL) AS linked_task_count
             FROM tickets t
             LEFT JOIN ticket_categories c ON c.id = t.category_id
             LEFT JOIN ticket_queues q ON q.id = t.queue_id
             LEFT JOIN departments d ON d.id = t.assigned_team_id
             LEFT JOIN users req_u ON req_u.id = t.requester_id
             LEFT JOIN users asg_u ON asg_u.id = t.assignee_id
             LEFT JOIN projects p ON p.id = t.project_id
             LEFT JOIN ticket_sla_policies sla ON sla.id = t.sla_policy_id
             WHERE ${whereSQL}
             ORDER BY
                CASE WHEN t.status = 'escalated' THEN 0 ELSE 1 END ASC,
                CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END ASC,
                t.updated_at DESC
             LIMIT ${pageLimit} OFFSET ${offset}`,
            [ctx.isAgent ? 1 : 0, ...params]
        );

        // Hydrate labels for returned tickets
        if (rows.length > 0) {
            const ids = rows.map((r) => r.id);
            const [lblRows] = await db.execute(
                `SELECT tlm.ticket_id, tl.id, tl.name, tl.color
                 FROM ticket_labels_map tlm
                 JOIN task_labels tl ON tl.id = tlm.label_id
                 WHERE tlm.ticket_id IN (${ids.map(() => "?").join(",")})`,
                ids
            );
            const lblMap = new Map();
            for (const l of lblRows) {
                if (!lblMap.has(l.ticket_id)) lblMap.set(l.ticket_id, []);
                lblMap.get(l.ticket_id).push({ id: l.id, name: l.name, color: l.color });
            }
            for (const row of rows) {
                row.labels = lblMap.get(row.id) || [];
            }
        }

        return res.status(200).json({
            success: true,
            tickets: rows,
            pagination: {
                total,
                page: pageNum,
                limit: pageLimit,
                totalPages: Math.ceil(total / pageLimit)
            }
        });
    } catch (err) {
        console.error("[Tickets] getTickets error:", err);
        return res.status(500).json({ success: false, message: "Failed to fetch tickets." });
    }
};

exports.getTicketById = async (req, res) => {
    try {
        const ctx = await getTicketPermissionContext(req.user);
        if (!ctx.canRead) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        const ticketId = Number(req.params.id);
        const [rows] = await db.execute(
            `SELECT t.*,
                    c.name AS category_name, c.color AS category_color, c.icon AS category_icon,
                    q.name AS queue_name, q.assignment_strategy,
                    d.department_name AS team_name,
                    req_u.name AS requester_name, req_u.email AS requester_email, req_u.designation AS requester_designation,
                    asg_u.name AS assignee_name, asg_u.email AS assignee_email,
                    esc_u.name AS escalated_to_name,
                    p.name AS project_name, p.code AS project_code,
                    sla.name AS sla_policy_name, sla.first_response_minutes, sla.resolution_minutes, sla.warning_threshold_pct,
                    mt.ticket_code AS merged_into_code, mt.subject AS merged_into_subject,
                    dt.ticket_code AS duplicate_of_code, dt.subject AS duplicate_of_subject
             FROM tickets t
             LEFT JOIN ticket_categories c ON c.id = t.category_id
             LEFT JOIN ticket_queues q ON q.id = t.queue_id
             LEFT JOIN departments d ON d.id = t.assigned_team_id
             LEFT JOIN users req_u ON req_u.id = t.requester_id
             LEFT JOIN users asg_u ON asg_u.id = t.assignee_id
             LEFT JOIN users esc_u ON esc_u.id = t.escalated_to_id
             LEFT JOIN projects p ON p.id = t.project_id
             LEFT JOIN ticket_sla_policies sla ON sla.id = t.sla_policy_id
             LEFT JOIN tickets mt ON mt.id = t.merged_into_ticket_id
             LEFT JOIN tickets dt ON dt.id = t.duplicate_of_ticket_id
             WHERE t.id = ? AND t.deleted_at IS NULL
             LIMIT 1`,
            [ticketId]
        );

        if (rows.length === 0) {
            return res.status(404).json({ success: false, message: "Ticket not found." });
        }

        const ticket = rows[0];
        const allowed = await canAccessTicket(ctx, ticket);
        if (!allowed) {
            return res.status(403).json({ success: false, message: "You do not have permission to view this ticket." });
        }

        // Strict server-side isolation: never expose internal_note comments to non-agent requesters
        const commentVisibilitySql = ctx.isAgent ? "" : "AND tc.visibility = 'public_reply'";
        const kbEnabled = await isKbModuleEnabledForUser(req.user);

        const [
            [comments],
            [attachments],
            [labels],
            [watchers],
            [linkedTasks],
            [linkedKbArticles],
            [childMergedTickets],
            [auditLogs]
        ] = await Promise.all([
            db.execute(
                `SELECT tc.*, u.name AS author_name, u.email AS author_email, u.role AS author_role
                 FROM ticket_comments tc
                 JOIN users u ON u.id = tc.user_id
                 WHERE tc.ticket_id = ? ${commentVisibilitySql}
                 ORDER BY tc.created_at ASC`,
                [ticketId]
            ),
            db.execute(
                `SELECT ta.*, u.name AS uploaded_by_name
                 FROM ticket_attachments ta
                 LEFT JOIN users u ON u.id = ta.uploaded_by
                 WHERE ta.ticket_id = ?
                 ORDER BY ta.created_at ASC`,
                [ticketId]
            ),
            db.execute(
                `SELECT tl.id, tl.name, tl.color
                 FROM ticket_labels_map tlm
                 JOIN task_labels tl ON tl.id = tlm.label_id
                 WHERE tlm.ticket_id = ?`,
                [ticketId]
            ),
            db.execute(
                `SELECT tw.user_id, u.name, u.email
                 FROM ticket_watchers tw
                 JOIN users u ON u.id = tw.user_id
                 WHERE tw.ticket_id = ?`,
                [ticketId]
            ),
            db.execute(
                `SELECT tk.id, tk.task_code, tk.title, tk.status, tk.priority, tk.due_date, tk.project_id, p.name AS project_name, p.code AS project_code
                 FROM tasks tk
                 LEFT JOIN projects p ON p.id = tk.project_id
                 WHERE tk.ticket_id = ? AND tk.deleted_at IS NULL
                 ORDER BY tk.created_at DESC`,
                [ticketId]
            ),
            kbEnabled ? db.execute(
                `SELECT tkl.id AS link_id, tkl.link_type, tkl.is_helpful, tkl.created_at AS linked_at,
                        a.id AS article_id, a.title, a.summary, a.article_type, c.name AS category_name
                 FROM ticket_kb_links tkl
                 JOIN kb_articles a ON a.id = tkl.article_id
                 LEFT JOIN kb_categories c ON c.id = a.category_id
                 WHERE tkl.ticket_id = ?
                 ORDER BY tkl.created_at DESC`,
                [ticketId]
            ) : Promise.resolve([[]]),
            db.execute(
                `SELECT id, ticket_code, subject, status, merged_into_ticket_id, duplicate_of_ticket_id
                 FROM tickets
                 WHERE (merged_into_ticket_id = ? OR duplicate_of_ticket_id = ?) AND deleted_at IS NULL`,
                [ticketId, ticketId]
            ),
            db.execute(
                `SELECT tal.*, u.name AS actor_name
                 FROM ticket_audit_logs tal
                 LEFT JOIN users u ON u.id = tal.actor_id
                 WHERE tal.ticket_id = ? ${ctx.isAgent ? "" : "AND tal.action NOT IN ('internal_note_added')"}
                 ORDER BY tal.created_at DESC`,
                [ticketId]
            )
        ]);

        // Hydrate comment attachments
        const commentAttMap = new Map();
        const ticketAttachments = [];
        for (const att of attachments) {
            if (att.comment_id) {
                if (!commentAttMap.has(att.comment_id)) commentAttMap.set(att.comment_id, []);
                commentAttMap.get(att.comment_id).push(att);
            } else {
                ticketAttachments.push(att);
            }
        }
        const hydratedComments = comments.map((c) => ({
            ...c,
            attachments: commentAttMap.get(c.id) || []
        }));

        const parsedAudit = auditLogs.map((a) => ({
            ...a,
            old_value: safeJsonParse(a.old_value, null),
            new_value: safeJsonParse(a.new_value, null)
        }));

        return res.status(200).json({
            success: true,
            ticket: {
                ...ticket,
                labels,
                watchers,
                attachments: ticketAttachments,
                allAttachments: attachments,
                comments: hydratedComments,
                linkedTasks,
                linkedKbArticles,
                relatedTickets: childMergedTickets,
                auditLogs: parsedAudit,
                viewerCanInternal: ctx.isAgent
            }
        });
    } catch (err) {
        console.error("[Tickets] getTicketById error:", err);
        return res.status(500).json({ success: false, message: "Failed to load ticket details." });
    }
};

// ─── CREATE & UPDATE TICKET ──────────────────────────────────────────────────

exports.createTicket = async (req, res) => {
    try {
        const ctx = await getTicketPermissionContext(req.user);
        if (!ctx.canWrite) {
            return res.status(403).json({ success: false, message: "You do not have permission to create tickets." });
        }

        await ensureCompanyTicketDefaults(ctx.tenantId, ctx.companyId);

        const body = req.body || {};
        const subject = String(body.subject || "").trim();
        const description = body.description ? String(body.description) : "";
        if (!subject) {
            return res.status(400).json({ success: false, message: "Ticket subject is required." });
        }

        const requesterId = ctx.isAgent && body.requester_id ? Number(body.requester_id) : ctx.userId;
        const categoryId = body.category_id ? Number(body.category_id) : null;
        let requestedPriority = body.priority || null;

        // If priority omitted, inherit category default
        if (!requestedPriority && categoryId) {
            const [catRows] = await db.execute("SELECT default_priority FROM ticket_categories WHERE id = ? LIMIT 1", [categoryId]);
            requestedPriority = catRows[0]?.default_priority || "medium";
        }
        requestedPriority = requestedPriority || "medium";

        // Fetch requester department for assignment rule matching
        const [reqUserRows] = await db.execute("SELECT department_id, name, email FROM users WHERE id = ? LIMIT 1", [requesterId]);
        const requesterDeptId = reqUserRows[0]?.department_id || null;

        // Routing & Rule Evaluation
        const routing = await evaluateTicketRouting({
            tenantId: ctx.tenantId,
            companyId: ctx.companyId,
            categoryId,
            priority: requestedPriority,
            subject,
            description,
            requesterDepartmentId: requesterDeptId,
            explicitQueueId: body.queue_id ? Number(body.queue_id) : null,
            explicitAssigneeId: ctx.isAgent && body.assignee_id ? Number(body.assignee_id) : null,
            explicitSlaPolicyId: ctx.isAgent && body.sla_policy_id ? Number(body.sla_policy_id) : null
        });

        const assignedTeamId = body.assigned_team_id
            ? Number(body.assigned_team_id)
            : routing.assignedTeamId;

        // Resolve SLA policy & target timestamps
        const slaPolicy = await resolveSlaPolicy({
            tenantId: ctx.tenantId,
            companyId: ctx.companyId,
            categoryId,
            priority: routing.priority,
            explicitPolicyId: routing.slaPolicyId
        });
        const slaDeadlines = computeSlaDeadlines(slaPolicy, new Date());

        const ticketCode = await generateNextTicketCode(ctx.tenantId);

        const [insertRes] = await db.execute(
            `INSERT INTO tickets (
                tenant_id, company_id, ticket_code, subject, description,
                category_id, queue_id, requester_id, assignee_id, assigned_team_id,
                project_id, status, priority, source,
                sla_policy_id, first_response_due_at, resolution_due_at, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?)`,
            [
                ctx.tenantId,
                ctx.companyId,
                ticketCode,
                subject,
                description,
                categoryId,
                routing.queueId || null,
                requesterId,
                routing.assigneeId || null,
                assignedTeamId || null,
                body.project_id ? Number(body.project_id) : null,
                routing.priority,
                body.source || "portal",
                slaDeadlines.sla_policy_id,
                slaDeadlines.first_response_due_at,
                slaDeadlines.resolution_due_at,
                ctx.userId
            ]
        );
        const ticketId = insertRes.insertId;

        // Labels (explicit + auto-matched from rules)
        let labelIds = [];
        if (body.labels) {
            const parsedLabels = Array.isArray(body.labels) ? body.labels : safeJsonParse(body.labels, []);
            if (Array.isArray(parsedLabels)) labelIds = parsedLabels.map(Number).filter(Boolean);
        }
        const mergedLabels = [...new Set([...labelIds, ...routing.autoLabelIds])];
        for (const lid of mergedLabels) {
            await db.execute("INSERT IGNORE INTO ticket_labels_map (ticket_id, label_id) VALUES (?, ?)", [ticketId, lid]);
        }

        // Watchers
        if (body.watchers) {
            const parsedWatchers = Array.isArray(body.watchers) ? body.watchers : safeJsonParse(body.watchers, []);
            if (Array.isArray(parsedWatchers)) {
                for (const wid of parsedWatchers.map(Number).filter(Boolean)) {
                    await db.execute("INSERT IGNORE INTO ticket_watchers (ticket_id, user_id) VALUES (?, ?)", [ticketId, wid]);
                }
            }
        }

        // Attachments (Multer req.files)
        if (Array.isArray(req.files) && req.files.length > 0) {
            await persistUploadedFiles(req, req.files, "public");
            for (const f of req.files) {
                await db.execute(
                    `INSERT INTO ticket_attachments (ticket_id, file_name, file_path, file_size, mime_type, uploaded_by)
                     VALUES (?, ?, ?, ?, ?, ?)`,
                    [ticketId, f.originalname, f.filename, f.size || 0, f.mimetype || "application/octet-stream", ctx.userId]
                );
            }
        }

        // Log KB deflection outcome if user previewed articles before creating ticket
        if (body.viewed_kb_article_ids) {
            const viewedIds = Array.isArray(body.viewed_kb_article_ids)
                ? body.viewed_kb_article_ids
                : safeJsonParse(body.viewed_kb_article_ids, []);
            for (const aid of viewedIds.map(Number).filter(Boolean)) {
                await db.execute(
                    `INSERT INTO ticket_kb_deflections (tenant_id, company_id, user_id, article_id, category_id, search_query, outcome)
                     VALUES (?, ?, ?, ?, ?, ?, 'proceeded_to_ticket')`,
                    [ctx.tenantId, ctx.companyId, ctx.userId, aid, categoryId, subject.slice(0, 250)]
                );
                await db.execute(
                    "INSERT IGNORE INTO ticket_kb_links (ticket_id, article_id, link_type, linked_by) VALUES (?, ?, 'suggested', ?)",
                    [ticketId, aid, ctx.userId]
                );
            }
        }

        const ruleNote = routing.matchedRuleNames.length
            ? ` (Routed by rule: ${routing.matchedRuleNames.join(", ")})`
            : "";

        await logTicketAudit({
            ticketId,
            tenantId: ctx.tenantId,
            companyId: ctx.companyId,
            actorId: ctx.userId,
            action: "created",
            newValue: {
                ticket_code: ticketCode,
                priority: routing.priority,
                queue_id: routing.queueId,
                assignee_id: routing.assigneeId,
                sla_policy_id: slaDeadlines.sla_policy_id
            },
            description: `Ticket ${ticketCode} created${ruleNote}.`
        });

        await logRequestAudit(req, "Tickets", "created", null, {
            id: ticketId,
            ticket_code: ticketCode,
            subject,
            priority: routing.priority,
            queue_id: routing.queueId,
            assignee_id: routing.assigneeId
        });

        const io = getIO();
        if (io) {
            const payload = {
                ticketId,
                ticketCode,
                subject,
                priority: routing.priority,
                queueId: routing.queueId,
                assigneeId: routing.assigneeId,
                requesterId
            };
            if (routing.assigneeId) io.to(`user_${routing.assigneeId}`).emit("ticket_created", payload);
            io.emit("ticket_queue_updated", { companyId: ctx.companyId, queueId: routing.queueId });
        }

        return res.status(201).json({
            success: true,
            message: `Ticket ${ticketCode} created successfully.`,
            warning: routing.autoAssignWarning || null,
            ticket: {
                id: ticketId,
                ticket_code: ticketCode,
                queue_id: routing.queueId,
                assignee_id: routing.assigneeId,
                priority: routing.priority,
                sla_policy_id: slaDeadlines.sla_policy_id
            }
        });
    } catch (err) {
        console.error("[Tickets] createTicket error:", err);
        return res.status(500).json({ success: false, message: "Failed to create ticket." });
    }
};

exports.updateTicket = async (req, res) => {
    try {
        const ctx = await getTicketPermissionContext(req.user);
        if (!ctx.canRead) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        const ticketId = Number(req.params.id);
        const [rows] = await db.execute("SELECT * FROM tickets WHERE id = ? AND deleted_at IS NULL LIMIT 1", [ticketId]);
        if (rows.length === 0) {
            return res.status(404).json({ success: false, message: "Ticket not found." });
        }
        const prev = rows[0];
        const allowed = await canAccessTicket(ctx, prev);
        if (!allowed) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        // Non-agents can only update limited fields on their own ticket (e.g., resolve/close if permitted, or watchers)
        const {
            subject,
            description,
            status,
            priority,
            category_id,
            queue_id,
            assignee_id,
            assigned_team_id,
            project_id,
            sla_policy_id,
            resolution_summary,
            labels,
            watchers
        } = req.body || {};

        if (!ctx.isAgent && (assignee_id !== undefined || queue_id !== undefined || sla_policy_id !== undefined)) {
            return res.status(403).json({ success: false, message: "Only support agents or admins can modify routing, assignees, or SLA policies." });
        }

        // Prevent editing merged tickets' status directly unless reopening/unmerging
        if (prev.status === "merged" && status && status !== "merged") {
            return res.status(400).json({ success: false, message: "Merged tickets cannot be transitioned directly. Manage the primary merged ticket instead." });
        }

        const updates = [];
        const updateParams = [];
        const changedOld = {};
        const changedNew = {};
        const extraAuditEvents = [];

        if (subject !== undefined && subject.trim() && subject.trim() !== prev.subject) {
            updates.push("subject = ?");
            updateParams.push(subject.trim());
            changedOld.subject = prev.subject;
            changedNew.subject = subject.trim();
        }
        if (description !== undefined && description !== prev.description) {
            updates.push("description = ?");
            updateParams.push(description);
            changedOld.description = "updated";
            changedNew.description = "updated";
        }
        if (priority !== undefined && priority !== prev.priority) {
            updates.push("priority = ?");
            updateParams.push(priority);
            changedOld.priority = prev.priority;
            changedNew.priority = priority;
        }
        if (category_id !== undefined && Number(category_id || 0) !== Number(prev.category_id || 0)) {
            updates.push("category_id = ?");
            updateParams.push(category_id ? Number(category_id) : null);
            changedOld.category_id = prev.category_id;
            changedNew.category_id = category_id ? Number(category_id) : null;
        }
        if (queue_id !== undefined && Number(queue_id || 0) !== Number(prev.queue_id || 0)) {
            updates.push("queue_id = ?");
            updateParams.push(queue_id ? Number(queue_id) : null);
            changedOld.queue_id = prev.queue_id;
            changedNew.queue_id = queue_id ? Number(queue_id) : null;
        }
        if (assignee_id !== undefined && Number(assignee_id || 0) !== Number(prev.assignee_id || 0)) {
            updates.push("assignee_id = ?");
            updateParams.push(assignee_id ? Number(assignee_id) : null);
            changedOld.assignee_id = prev.assignee_id;
            changedNew.assignee_id = assignee_id ? Number(assignee_id) : null;
        }
        if (assigned_team_id !== undefined && Number(assigned_team_id || 0) !== Number(prev.assigned_team_id || 0)) {
            updates.push("assigned_team_id = ?");
            updateParams.push(assigned_team_id ? Number(assigned_team_id) : null);
            changedOld.assigned_team_id = prev.assigned_team_id;
            changedNew.assigned_team_id = assigned_team_id ? Number(assigned_team_id) : null;
        }
        if (project_id !== undefined && Number(project_id || 0) !== Number(prev.project_id || 0)) {
            updates.push("project_id = ?");
            updateParams.push(project_id ? Number(project_id) : null);
            changedOld.project_id = prev.project_id;
            changedNew.project_id = project_id ? Number(project_id) : null;
        }
        if (resolution_summary !== undefined && resolution_summary !== prev.resolution_summary) {
            updates.push("resolution_summary = ?");
            updateParams.push(resolution_summary);
        }

        // Status transitions + SLA pause/resume + resolution timestamps
        if (status !== undefined && status !== prev.status) {
            updates.push("status = ?");
            updateParams.push(status);
            changedOld.status = prev.status;
            changedNew.status = status;

            // Entering pending_requester -> pause SLA
            if (status === "pending_requester" && !prev.sla_paused_at) {
                updates.push("sla_paused_at = NOW()");
                extraAuditEvents.push({
                    action: "sla_paused",
                    description: "SLA clock paused while awaiting requester response."
                });
            }

            // Leaving pending_requester -> resume SLA & shift due dates forward
            if (prev.status === "pending_requester" && status !== "pending_requester" && prev.sla_paused_at) {
                const pausedMs = Math.max(0, Date.now() - new Date(prev.sla_paused_at).getTime());
                const pausedSec = Math.round(pausedMs / 1000);
                updates.push("sla_paused_at = NULL");
                updates.push("sla_paused_seconds = sla_paused_seconds + ?");
                updateParams.push(pausedSec);

                if (prev.resolution_due_at) {
                    const shiftedRes = new Date(new Date(prev.resolution_due_at).getTime() + pausedMs);
                    updates.push("resolution_due_at = ?");
                    updateParams.push(shiftedRes);
                }
                if (prev.first_response_due_at && !prev.first_response_at) {
                    const shiftedFr = new Date(new Date(prev.first_response_due_at).getTime() + pausedMs);
                    updates.push("first_response_due_at = ?");
                    updateParams.push(shiftedFr);
                }
                extraAuditEvents.push({
                    action: "sla_resumed",
                    description: `SLA clock resumed after ${Math.round(pausedSec / 60)} minute(s) paused.`
                });
            }

            if (status === "resolved") {
                updates.push("resolved_at = COALESCE(resolved_at, NOW())");
            } else if (status === "closed") {
                updates.push("resolved_at = COALESCE(resolved_at, NOW())");
                updates.push("closed_at = NOW()");
            } else if (["resolved", "closed"].includes(prev.status) && !["resolved", "closed", "merged"].includes(status)) {
                updates.push("resolved_at = NULL", "closed_at = NULL", "reopened_count = reopened_count + 1", "last_reopened_at = NOW()");
            }
        }

        // Explicit SLA Policy change
        if (sla_policy_id !== undefined && Number(sla_policy_id || 0) !== Number(prev.sla_policy_id || 0)) {
            const newPolicy = await resolveSlaPolicy({
                tenantId: ctx.tenantId,
                companyId: ctx.companyId,
                explicitPolicyId: sla_policy_id ? Number(sla_policy_id) : null
            });
            const deadlines = computeSlaDeadlines(newPolicy, new Date(prev.created_at));
            updates.push("sla_policy_id = ?", "first_response_due_at = ?", "resolution_due_at = ?");
            updateParams.push(deadlines.sla_policy_id, deadlines.first_response_due_at, deadlines.resolution_due_at);
            changedOld.sla_policy_id = prev.sla_policy_id;
            changedNew.sla_policy_id = deadlines.sla_policy_id;
        }

        if (updates.length > 0) {
            await db.execute(
                `UPDATE tickets SET ${updates.join(", ")} WHERE id = ?`,
                [...updateParams, ticketId]
            );
        }

        if (Array.isArray(labels)) {
            await db.execute("DELETE FROM ticket_labels_map WHERE ticket_id = ?", [ticketId]);
            for (const lid of labels.map(Number).filter(Boolean)) {
                await db.execute("INSERT IGNORE INTO ticket_labels_map (ticket_id, label_id) VALUES (?, ?)", [ticketId, lid]);
            }
        }

        if (Array.isArray(watchers)) {
            await db.execute("DELETE FROM ticket_watchers WHERE ticket_id = ?", [ticketId]);
            for (const wid of watchers.map(Number).filter(Boolean)) {
                await db.execute("INSERT IGNORE INTO ticket_watchers (ticket_id, user_id) VALUES (?, ?)", [ticketId, wid]);
            }
        }

        if (Object.keys(changedNew).length > 0) {
            const changedKeys = Object.keys(changedNew).join(", ");
            await logTicketAudit({
                ticketId,
                tenantId: ctx.tenantId,
                companyId: ctx.companyId,
                actorId: ctx.userId,
                action: "updated",
                oldValue: changedOld,
                newValue: changedNew,
                description: `Updated ${changedKeys}.`
            });

            if (changedNew.status !== undefined || changedNew.assignee_id !== undefined || changedNew.priority !== undefined) {
                const actionLabel = changedNew.status !== undefined
                    ? "status_changed"
                    : changedNew.assignee_id !== undefined
                        ? "assigned"
                        : "updated";
                await logRequestAudit(
                    req,
                    "Tickets",
                    actionLabel,
                    { ticket_code: prev.ticket_code, ...changedOld },
                    { ticket_code: prev.ticket_code, ...changedNew }
                );
            }
        }

        for (const ev of extraAuditEvents) {
            await logTicketAudit({
                ticketId,
                tenantId: ctx.tenantId,
                companyId: ctx.companyId,
                actorId: ctx.userId,
                action: ev.action,
                description: ev.description
            });
        }

        const io = getIO();
        if (io) {
            io.to(`ticket_${ticketId}`).emit("ticket_updated", { ticketId, changedNew });
            if (assignee_id && Number(assignee_id) !== Number(prev.assignee_id)) {
                io.to(`user_${assignee_id}`).emit("ticket_assigned", {
                    ticketId,
                    ticketCode: prev.ticket_code,
                    subject: prev.subject
                });
            }
            io.emit("ticket_queue_updated", { companyId: ctx.companyId });
        }

        return res.status(200).json({ success: true, message: "Ticket updated successfully." });
    } catch (err) {
        console.error("[Tickets] updateTicket error:", err);
        return res.status(500).json({ success: false, message: "Failed to update ticket." });
    }
};

exports.deleteTicket = async (req, res) => {
    try {
        const ctx = await getTicketPermissionContext(req.user);
        if (!ctx.isAdmin && !ctx.canDelete) {
            return res.status(403).json({ success: false, message: "You do not have permission to delete tickets." });
        }

        const ticketId = Number(req.params.id);
        const [rows] = await db.execute("SELECT * FROM tickets WHERE id = ? AND deleted_at IS NULL LIMIT 1", [ticketId]);
        if (rows.length === 0) {
            return res.status(404).json({ success: false, message: "Ticket not found." });
        }
        const ticket = rows[0];
        if (!ctx.isSuper && (Number(ticket.tenant_id) !== Number(ctx.tenantId) || Number(ticket.company_id) !== Number(ctx.companyId))) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        await db.execute("UPDATE tickets SET deleted_at = NOW() WHERE id = ?", [ticketId]);
        await logTicketAudit({
            ticketId,
            tenantId: ctx.tenantId,
            companyId: ctx.companyId,
            actorId: ctx.userId,
            action: "deleted",
            description: `Ticket ${ticket.ticket_code} deleted.`
        });

        await logRequestAudit(req, "Tickets", "deleted", { id: ticketId, ticket_code: ticket.ticket_code, subject: ticket.subject }, null);

        return res.status(200).json({ success: true, message: "Ticket deleted." });
    } catch (err) {
        console.error("[Tickets] deleteTicket error:", err);
        return res.status(500).json({ success: false, message: "Failed to delete ticket." });
    }
};

// ─── COMMENTS & ATTACHMENTS ──────────────────────────────────────────────────

exports.addTicketComment = async (req, res) => {
    try {
        const ctx = await getTicketPermissionContext(req.user);
        const ticketId = Number(req.params.id);

        const [rows] = await db.execute("SELECT * FROM tickets WHERE id = ? AND deleted_at IS NULL LIMIT 1", [ticketId]);
        if (rows.length === 0) {
            return res.status(404).json({ success: false, message: "Ticket not found." });
        }
        const ticket = rows[0];
        const allowed = await canAccessTicket(ctx, ticket);
        if (!allowed) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        const body = String(req.body?.body || "").trim();
        const visibility = req.body?.visibility === "internal_note" ? "internal_note" : "public_reply";
        const isResolution = Boolean(req.body?.is_resolution === true || req.body?.is_resolution === "true" || req.body?.is_resolution === 1);
        const markResolved = Boolean(req.body?.mark_resolved === true || req.body?.mark_resolved === "true");

        if (!body) {
            return res.status(400).json({ success: false, message: "Comment text is required." });
        }
        if (visibility === "internal_note" && !ctx.isAgent) {
            return res.status(403).json({ success: false, message: "Only support agents or admins can post internal notes." });
        }

        const [ins] = await db.execute(
            `INSERT INTO ticket_comments (ticket_id, user_id, body, visibility, is_resolution)
             VALUES (?, ?, ?, ?, ?)`,
            [ticketId, ctx.userId, body, visibility, isResolution ? 1 : 0]
        );
        const commentId = ins.insertId;

        // Optional comment attachments
        if (Array.isArray(req.files) && req.files.length > 0) {
            await persistUploadedFiles(req, req.files, "public");
            for (const f of req.files) {
                await db.execute(
                    `INSERT INTO ticket_attachments (ticket_id, comment_id, file_name, file_path, file_size, mime_type, uploaded_by)
                     VALUES (?, ?, ?, ?, ?, ?, ?)`,
                    [ticketId, commentId, f.originalname, f.filename, f.size || 0, f.mimetype || "application/octet-stream", ctx.userId]
                );
            }
        }

        // First response SLA tracking when an agent posts a public reply
        if (visibility === "public_reply" && ctx.isAgent && Number(ctx.userId) !== Number(ticket.requester_id) && !ticket.first_response_at) {
            const breached = ticket.first_response_due_at && new Date() > new Date(ticket.first_response_due_at) ? 1 : 0;
            await db.execute(
                "UPDATE tickets SET first_response_at = NOW(), first_response_breached = GREATEST(first_response_breached, ?) WHERE id = ?",
                [breached, ticketId]
            );
        }

        // If requester replies while pending_requester, auto-resume ticket to in_progress
        if (visibility === "public_reply" && Number(ctx.userId) === Number(ticket.requester_id) && ticket.status === "pending_requester") {
            const pausedMs = ticket.sla_paused_at ? Math.max(0, Date.now() - new Date(ticket.sla_paused_at).getTime()) : 0;
            const pausedSec = Math.round(pausedMs / 1000);
            const shiftedRes = ticket.resolution_due_at ? new Date(new Date(ticket.resolution_due_at).getTime() + pausedMs) : null;
            await db.execute(
                `UPDATE tickets
                 SET status = 'in_progress',
                     sla_paused_at = NULL,
                     sla_paused_seconds = sla_paused_seconds + ?,
                     resolution_due_at = COALESCE(?, resolution_due_at)
                 WHERE id = ?`,
                [pausedSec, shiftedRes, ticketId]
            );
            await logTicketAudit({
                ticketId,
                tenantId: ctx.tenantId,
                companyId: ctx.companyId,
                actorId: ctx.userId,
                action: "sla_resumed",
                description: "Requester replied; ticket resumed to In Progress."
            });
        }

        // Mark resolved if requested
        if (markResolved && ctx.isAgent) {
            await db.execute(
                `UPDATE tickets
                 SET status = 'resolved',
                     resolved_at = COALESCE(resolved_at, NOW()),
                     sla_paused_at = NULL,
                     resolution_summary = COALESCE(?, resolution_summary)
                 WHERE id = ?`,
                [body.slice(0, 1000), ticketId]
            );
            await logTicketAudit({
                ticketId,
                tenantId: ctx.tenantId,
                companyId: ctx.companyId,
                actorId: ctx.userId,
                action: "resolved",
                description: "Ticket marked as Resolved with reply."
            });
        }

        await logTicketAudit({
            ticketId,
            tenantId: ctx.tenantId,
            companyId: ctx.companyId,
            actorId: ctx.userId,
            action: visibility === "internal_note" ? "internal_note_added" : "public_reply_added",
            description: visibility === "internal_note" ? "Added an internal agent note." : "Posted a requester-visible reply."
        });

        const io = getIO();
        if (io) {
            if (visibility === "public_reply") {
                io.to(`ticket_${ticketId}`).emit("ticket_comment_added", { ticketId, commentId, visibility });
                if (Number(ctx.userId) !== Number(ticket.requester_id)) {
                    io.to(`user_${ticket.requester_id}`).emit("ticket_reply_notification", {
                        ticketId,
                        ticketCode: ticket.ticket_code,
                        subject: ticket.subject
                    });
                }
            } else {
                // Only notify assignee if internal note
                if (ticket.assignee_id && Number(ticket.assignee_id) !== Number(ctx.userId)) {
                    io.to(`user_${ticket.assignee_id}`).emit("ticket_comment_added", { ticketId, commentId, visibility });
                }
            }
        }

        return res.status(201).json({ success: true, message: "Comment added.", commentId });
    } catch (err) {
        console.error("[Tickets] addTicketComment error:", err);
        return res.status(500).json({ success: false, message: "Failed to post comment." });
    }
};

exports.uploadTicketAttachments = async (req, res) => {
    try {
        const ctx = await getTicketPermissionContext(req.user);
        const ticketId = Number(req.params.id);
        const [rows] = await db.execute("SELECT * FROM tickets WHERE id = ? AND deleted_at IS NULL LIMIT 1", [ticketId]);
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Ticket not found." });
        if (!(await canAccessTicket(ctx, rows[0]))) return res.status(403).json({ success: false, message: "Access denied." });

        const files = Array.isArray(req.files) ? req.files : [];
        if (files.length === 0) return res.status(400).json({ success: false, message: "No files uploaded." });

        await persistUploadedFiles(req, files, "public");
        const inserted = [];
        for (const f of files) {
            const [ins] = await db.execute(
                `INSERT INTO ticket_attachments (ticket_id, file_name, file_path, file_size, mime_type, uploaded_by)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [ticketId, f.originalname, f.filename, f.size || 0, f.mimetype || "application/octet-stream", ctx.userId]
            );
            inserted.push({ id: ins.insertId, file_name: f.originalname, file_path: f.filename, file_size: f.size, mime_type: f.mimetype });
        }

        await logTicketAudit({
            ticketId,
            tenantId: ctx.tenantId,
            companyId: ctx.companyId,
            actorId: ctx.userId,
            action: "attachment_added",
            description: `Uploaded ${files.length} attachment(s).`
        });

        return res.status(201).json({ success: true, attachments: inserted });
    } catch (err) {
        console.error("[Tickets] uploadTicketAttachments error:", err);
        return res.status(500).json({ success: false, message: "Failed to upload attachments." });
    }
};

exports.deleteTicketAttachment = async (req, res) => {
    try {
        const ctx = await getTicketPermissionContext(req.user);
        const ticketId = Number(req.params.id);
        const attachmentId = Number(req.params.attachmentId);

        const [attRows] = await db.execute(
            `SELECT ta.*, t.tenant_id, t.company_id
             FROM ticket_attachments ta
             JOIN tickets t ON t.id = ta.ticket_id
             WHERE ta.id = ? AND ta.ticket_id = ? LIMIT 1`,
            [attachmentId, ticketId]
        );
        if (attRows.length === 0) return res.status(404).json({ success: false, message: "Attachment not found." });

        const att = attRows[0];
        if (!ctx.isAgent && Number(att.uploaded_by) !== Number(ctx.userId)) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }

        await db.execute("DELETE FROM ticket_attachments WHERE id = ?", [attachmentId]);
        if (att.file_path) {
            await storageService.deleteObject({
                tenant: req.tenant,
                scope: "public",
                key: att.file_path
            }).catch(() => {});
        }
        await logTicketAudit({
            ticketId,
            tenantId: att.tenant_id,
            companyId: att.company_id,
            actorId: ctx.userId,
            action: "attachment_deleted",
            description: `Removed attachment "${att.file_name}".`
        });

        return res.status(200).json({ success: true, message: "Attachment removed." });
    } catch (err) {
        console.error("[Tickets] deleteTicketAttachment error:", err);
        return res.status(500).json({ success: false, message: "Failed to delete attachment." });
    }
};

// ─── ESCALATION, MERGE / DUPLICATE & REOPEN ──────────────────────────────────

exports.escalateTicket = async (req, res) => {
    try {
        const ctx = await getTicketPermissionContext(req.user);
        if (!ctx.isAgent) {
            return res.status(403).json({ success: false, message: "Only support agents or admins can escalate tickets." });
        }

        const ticketId = Number(req.params.id);
        const [rows] = await db.execute("SELECT * FROM tickets WHERE id = ? AND deleted_at IS NULL LIMIT 1", [ticketId]);
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Ticket not found." });

        const ticket = rows[0];
        if (!ctx.isSuper && (Number(ticket.tenant_id) !== Number(ctx.tenantId) || Number(ticket.company_id) !== Number(ctx.companyId))) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        const { escalate_to_id, reason = "Manual escalation triggered" } = req.body || {};
        let targetId = escalate_to_id ? Number(escalate_to_id) : null;
        if (!targetId) {
            targetId = await resolveEscalationTarget(ticket, null);
        }

        const nextLevel = Number(ticket.escalation_level || 0) + 1;

        await db.execute(
            `UPDATE tickets
             SET status = 'escalated',
                 escalation_level = ?,
                 escalated_at = NOW(),
                 escalated_to_id = COALESCE(?, escalated_to_id),
                 assignee_id = COALESCE(?, assignee_id),
                 sla_paused_at = NULL
             WHERE id = ?`,
            [nextLevel, targetId, targetId, ticketId]
        );

        await db.execute(
            `INSERT INTO ticket_comments (ticket_id, user_id, body, visibility)
             VALUES (?, ?, ?, 'internal_note')`,
            [ticketId, ctx.userId, `[ESCALATED - Level ${nextLevel}] ${reason}`]
        );

        await logTicketAudit({
            ticketId,
            tenantId: ctx.tenantId,
            companyId: ctx.companyId,
            actorId: ctx.userId,
            action: "escalated",
            oldValue: { status: ticket.status, escalation_level: ticket.escalation_level },
            newValue: { status: "escalated", escalation_level: nextLevel, escalated_to_id: targetId },
            description: `Escalated to level ${nextLevel}. Reason: ${reason}`
        });

        await logRequestAudit(
            req,
            "Tickets",
            "escalated",
            { ticket_code: ticket.ticket_code, status: ticket.status, escalation_level: ticket.escalation_level },
            { ticket_code: ticket.ticket_code, status: "escalated", escalation_level: nextLevel, escalated_to_id: targetId, reason }
        );

        const io = getIO();
        if (io) {
            if (targetId) {
                io.to(`user_${targetId}`).emit("ticket_escalated", {
                    ticketId,
                    ticketCode: ticket.ticket_code,
                    subject: ticket.subject,
                    escalationLevel: nextLevel
                });
            }
            io.to(`ticket_${ticketId}`).emit("ticket_updated", { ticketId, action: "escalated" });
        }

        return res.status(200).json({ success: true, message: `Ticket escalated (Level ${nextLevel}).` });
    } catch (err) {
        console.error("[Tickets] escalateTicket error:", err);
        return res.status(500).json({ success: false, message: "Failed to escalate ticket." });
    }
};

exports.mergeTicket = async (req, res) => {
    try {
        const ctx = await getTicketPermissionContext(req.user);
        if (!ctx.isAgent) {
            return res.status(403).json({ success: false, message: "Only support agents or admins can merge tickets." });
        }

        const sourceId = Number(req.params.id);
        const targetId = Number(req.body?.target_ticket_id);
        const reason = String(req.body?.reason || "Merged duplicate request").trim();

        if (!targetId || sourceId === targetId) {
            return res.status(400).json({ success: false, message: "Please select a valid different target ticket." });
        }

        const [[srcRows], [tgtRows]] = await Promise.all([
            db.execute("SELECT * FROM tickets WHERE id = ? AND deleted_at IS NULL LIMIT 1", [sourceId]),
            db.execute("SELECT * FROM tickets WHERE id = ? AND deleted_at IS NULL LIMIT 1", [targetId])
        ]);

        if (srcRows.length === 0 || tgtRows.length === 0) {
            return res.status(404).json({ success: false, message: "Source or target ticket not found." });
        }
        const src = srcRows[0];
        const tgt = tgtRows[0];

        if (Number(src.tenant_id) !== Number(tgt.tenant_id) || Number(src.company_id) !== Number(tgt.company_id)) {
            return res.status(400).json({ success: false, message: "Cannot merge tickets across different companies." });
        }
        if (src.status === "merged" || tgt.status === "merged") {
            return res.status(400).json({ success: false, message: "One of the selected tickets is already merged." });
        }

        // Update source ticket
        await db.execute(
            `UPDATE tickets
             SET status = 'merged',
                 merged_into_ticket_id = ?,
                 resolved_at = COALESCE(resolved_at, NOW()),
                 closed_at = COALESCE(closed_at, NOW()),
                 sla_paused_at = NULL
             WHERE id = ?`,
            [targetId, sourceId]
        );

        // Add source requester as watcher on target ticket
        await db.execute("INSERT IGNORE INTO ticket_watchers (ticket_id, user_id) VALUES (?, ?)", [targetId, src.requester_id]);

        // Copy source attachments reference to target ticket
        const [srcAttachments] = await db.execute("SELECT * FROM ticket_attachments WHERE ticket_id = ?", [sourceId]);
        for (const att of srcAttachments) {
            await db.execute(
                `INSERT INTO ticket_attachments (ticket_id, file_name, file_path, file_size, mime_type, uploaded_by)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [targetId, att.file_name, att.file_path, att.file_size, att.mime_type, att.uploaded_by]
            );
        }

        // Add transparent comments & audit entries on both tickets
        await db.execute(
            `INSERT INTO ticket_comments (ticket_id, user_id, body, visibility)
             VALUES (?, ?, ?, 'public_reply')`,
            [sourceId, ctx.userId, `This ticket was merged into ${tgt.ticket_code} ("${tgt.subject}"). ${reason}`]
        );
        await db.execute(
            `INSERT INTO ticket_comments (ticket_id, user_id, body, visibility)
             VALUES (?, ?, ?, 'internal_note')`,
            [targetId, ctx.userId, `Merged ${src.ticket_code} ("${src.subject}") into this ticket. Notes: ${reason}`]
        );

        await Promise.all([
            logTicketAudit({
                ticketId: sourceId,
                tenantId: src.tenant_id,
                companyId: src.company_id,
                actorId: ctx.userId,
                action: "merged",
                oldValue: { status: src.status },
                newValue: { status: "merged", merged_into_ticket_id: targetId, merged_into_code: tgt.ticket_code },
                description: `Merged into ${tgt.ticket_code}.`
            }),
            logTicketAudit({
                ticketId: targetId,
                tenantId: tgt.tenant_id,
                companyId: tgt.company_id,
                actorId: ctx.userId,
                action: "merged_child_received",
                newValue: { source_ticket_id: sourceId, source_ticket_code: src.ticket_code },
                description: `Received merged ticket ${src.ticket_code}.`
            })
        ]);

        await logRequestAudit(
            req,
            "Tickets",
            "merged",
            { ticket_code: src.ticket_code, status: src.status },
            { source_ticket_code: src.ticket_code, target_ticket_code: tgt.ticket_code, reason }
        );

        const io = getIO();
        if (io) {
            io.to(`ticket_${sourceId}`).emit("ticket_updated", { ticketId: sourceId, action: "merged" });
            io.to(`ticket_${targetId}`).emit("ticket_updated", { ticketId: targetId, action: "merged_child_received" });
        }

        return res.status(200).json({ success: true, message: `${src.ticket_code} merged into ${tgt.ticket_code}.` });
    } catch (err) {
        console.error("[Tickets] mergeTicket error:", err);
        return res.status(500).json({ success: false, message: "Failed to merge tickets." });
    }
};

exports.markDuplicateTicket = async (req, res) => {
    try {
        const ctx = await getTicketPermissionContext(req.user);
        if (!ctx.isAgent) {
            return res.status(403).json({ success: false, message: "Only support agents or admins can mark duplicates." });
        }

        const sourceId = Number(req.params.id);
        const targetId = Number(req.body?.target_ticket_id);
        const closeSource = req.body?.close_ticket !== false;

        if (!targetId || sourceId === targetId) {
            return res.status(400).json({ success: false, message: "Select a valid original ticket." });
        }

        const [[srcRows], [tgtRows]] = await Promise.all([
            db.execute("SELECT * FROM tickets WHERE id = ? AND deleted_at IS NULL LIMIT 1", [sourceId]),
            db.execute("SELECT * FROM tickets WHERE id = ? AND deleted_at IS NULL LIMIT 1", [targetId])
        ]);

        if (srcRows.length === 0 || tgtRows.length === 0) {
            return res.status(404).json({ success: false, message: "Ticket not found." });
        }
        const src = srcRows[0];
        const tgt = tgtRows[0];

        await db.execute(
            `UPDATE tickets
             SET duplicate_of_ticket_id = ?,
                 status = CASE WHEN ? = 1 THEN 'closed' ELSE status END,
                 resolved_at = CASE WHEN ? = 1 THEN COALESCE(resolved_at, NOW()) ELSE resolved_at END,
                 closed_at = CASE WHEN ? = 1 THEN COALESCE(closed_at, NOW()) ELSE closed_at END
             WHERE id = ?`,
            [targetId, closeSource ? 1 : 0, closeSource ? 1 : 0, closeSource ? 1 : 0, sourceId]
        );

        await logTicketAudit({
            ticketId: sourceId,
            tenantId: src.tenant_id,
            companyId: src.company_id,
            actorId: ctx.userId,
            action: "marked_duplicate",
            newValue: { duplicate_of_ticket_id: targetId, duplicate_of_code: tgt.ticket_code },
            description: `Marked as duplicate of ${tgt.ticket_code}.`
        });

        return res.status(200).json({ success: true, message: `Marked as duplicate of ${tgt.ticket_code}.` });
    } catch (err) {
        console.error("[Tickets] markDuplicateTicket error:", err);
        return res.status(500).json({ success: false, message: "Failed to mark duplicate." });
    }
};

exports.reopenTicket = async (req, res) => {
    try {
        const ctx = await getTicketPermissionContext(req.user);
        const ticketId = Number(req.params.id);
        const reason = String(req.body?.reason || "Ticket reopened for follow-up").trim();

        const [rows] = await db.execute("SELECT * FROM tickets WHERE id = ? AND deleted_at IS NULL LIMIT 1", [ticketId]);
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Ticket not found." });

        const ticket = rows[0];
        if (!(await canAccessTicket(ctx, ticket))) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        if (!["resolved", "closed"].includes(ticket.status)) {
            return res.status(400).json({ success: false, message: "Only resolved or closed tickets can be reopened." });
        }

        // Recalculate fresh resolution SLA window if previously expired
        let nextResolutionDue = ticket.resolution_due_at;
        if (!nextResolutionDue || new Date(nextResolutionDue) < new Date()) {
            const policy = await resolveSlaPolicy({
                tenantId: ticket.tenant_id,
                companyId: ticket.company_id,
                categoryId: ticket.category_id,
                priority: ticket.priority,
                explicitPolicyId: ticket.sla_policy_id
            });
            const reopenMinutes = policy ? Math.max(60, Math.round(policy.resolution_minutes / 2)) : 480;
            nextResolutionDue = addSlaMinutes(new Date(), reopenMinutes, policy);
        }

        const nextStatus = ticket.assignee_id ? "in_progress" : "open";
        const nextReopenCount = Number(ticket.reopened_count || 0) + 1;

        await db.execute(
            `UPDATE tickets
             SET status = ?,
                 resolved_at = NULL,
                 closed_at = NULL,
                 sla_paused_at = NULL,
                 sla_warning_sent_at = NULL,
                 resolution_due_at = ?,
                 reopened_count = ?,
                 last_reopened_at = NOW()
             WHERE id = ?`,
            [nextStatus, nextResolutionDue, nextReopenCount, ticketId]
        );

        await db.execute(
            `INSERT INTO ticket_comments (ticket_id, user_id, body, visibility)
             VALUES (?, ?, ?, 'public_reply')`,
            [ticketId, ctx.userId, `[Ticket Reopened #${nextReopenCount}] ${reason}`]
        );

        await logTicketAudit({
            ticketId,
            tenantId: ticket.tenant_id,
            companyId: ticket.company_id,
            actorId: ctx.userId,
            action: "reopened",
            oldValue: { status: ticket.status, reopened_count: ticket.reopened_count },
            newValue: { status: nextStatus, reopened_count: nextReopenCount },
            description: `Ticket reopened (#${nextReopenCount}). Reason: ${reason}`
        });

        await logRequestAudit(
            req,
            "Tickets",
            "reopened",
            { ticket_code: ticket.ticket_code, status: ticket.status },
            { ticket_code: ticket.ticket_code, status: nextStatus, reopened_count: nextReopenCount, reason }
        );

        const io = getIO();
        if (io) {
            io.to(`ticket_${ticketId}`).emit("ticket_updated", { ticketId, action: "reopened" });
            if (ticket.assignee_id) {
                io.to(`user_${ticket.assignee_id}`).emit("ticket_reopened", {
                    ticketId,
                    ticketCode: ticket.ticket_code,
                    subject: ticket.subject
                });
            }
        }

        return res.status(200).json({ success: true, message: `Ticket reopened (#${nextReopenCount}).` });
    } catch (err) {
        console.error("[Tickets] reopenTicket error:", err);
        return res.status(500).json({ success: false, message: "Failed to reopen ticket." });
    }
};

// ─── KNOWLEDGE BASE SUGGESTIONS & LINKS ──────────────────────────────────────

exports.getTicketKbSuggestions = async (req, res) => {
    try {
        if (!(await isKbModuleEnabledForUser(req.user))) {
            return res.status(200).json({ success: true, suggestions: [] });
        }
        const kbCtx = await getUserAclContext(req.user);
        if (!kbCtx.kbPerm.canRead && !kbCtx.isAdmin) {
            return res.status(200).json({ success: true, suggestions: [] });
        }

        const queryText = `${req.query.subject || ""} ${req.query.description || ""} ${req.query.q || ""}`.trim();
        const categoryName = String(req.query.category_name || "").trim();
        const keywords = extractKeywords(`${queryText} ${categoryName}`);

        const acl = buildAclSqlFilter(kbCtx, "a", { includeUnpublishedForAuthor: false });
        const whereParts = [acl.sql, "a.status = 'published'"];
        const params = [...acl.params];

        let scoreExpr = "(a.is_pinned * 2 + LEAST(a.helpful_count, 20) * 0.25)";
        const scoreParams = [];

        if (keywords.length > 0) {
            const kwConds = [];
            const scoreParts = [];
            for (const kw of keywords) {
                const likeKw = `%${kw}%`;
                kwConds.push("(a.title LIKE ? OR a.summary LIKE ? OR a.content_text LIKE ? OR LOWER(COALESCE(CAST(a.tags AS CHAR), '')) LIKE ?)");
                params.push(likeKw, likeKw, likeKw, likeKw);

                scoreParts.push(
                    "(CASE WHEN a.title LIKE ? THEN 8 ELSE 0 END + CASE WHEN LOWER(COALESCE(CAST(a.tags AS CHAR), '')) LIKE ? THEN 5 ELSE 0 END + CASE WHEN a.summary LIKE ? THEN 3 ELSE 0 END + CASE WHEN a.content_text LIKE ? THEN 1 ELSE 0 END)"
                );
                scoreParams.push(likeKw, likeKw, likeKw, likeKw);
            }
            whereParts.push(`(${kwConds.join(" OR ")})`);
            scoreExpr = `(${scoreParts.join(" + ")} + ${scoreExpr})`;
        }

        const [rows] = await db.execute(
            `SELECT a.id, a.title, a.slug, a.summary, a.article_type, a.priority, a.tags, a.helpful_count, a.view_count,
                    c.name AS category_name, c.color AS category_color,
                    ${scoreExpr} AS relevance_score
             FROM kb_articles a
             LEFT JOIN kb_categories c ON c.id = a.category_id
             WHERE ${whereParts.join(" AND ")}
             ORDER BY relevance_score DESC, a.updated_at DESC
             LIMIT 6`,
            [...scoreParams, ...params]
        );

        const suggestions = rows.map((r) => ({
            ...r,
            tags: safeJsonParse(r.tags, [])
        }));

        return res.status(200).json({ success: true, suggestions, keywords });
    } catch (err) {
        console.error("[Tickets] getTicketKbSuggestions error:", err);
        return res.status(500).json({ success: false, message: "Failed to fetch KB suggestions." });
    }
};

exports.recordKbDeflection = async (req, res) => {
    try {
        if (!(await ensureKbModuleEnabled(req, res))) return;
        const ctx = await getTicketPermissionContext(req.user);
        const { article_id, category_id = null, search_query = "", outcome = "viewed" } = req.body || {};
        if (!article_id) {
            return res.status(400).json({ success: false, message: "article_id is required." });
        }

        await db.execute(
            `INSERT INTO ticket_kb_deflections (tenant_id, company_id, user_id, article_id, category_id, search_query, outcome)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [ctx.tenantId, ctx.companyId, ctx.userId, Number(article_id), category_id ? Number(category_id) : null, String(search_query).slice(0, 250), outcome]
        );

        return res.status(201).json({ success: true, message: "Deflection event recorded." });
    } catch (err) {
        console.error("[Tickets] recordKbDeflection error:", err);
        return res.status(500).json({ success: false, message: "Failed to record KB deflection." });
    }
};

exports.linkKbArticle = async (req, res) => {
    try {
        if (!(await ensureKbModuleEnabled(req, res))) return;
        const ctx = await getTicketPermissionContext(req.user);
        const ticketId = Number(req.params.id);
        const { article_id, link_type = "resolution_cited", is_helpful = true } = req.body || {};
        if (!article_id) return res.status(400).json({ success: false, message: "article_id is required." });

        const [rows] = await db.execute("SELECT * FROM tickets WHERE id = ? AND deleted_at IS NULL LIMIT 1", [ticketId]);
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Ticket not found." });
        if (!(await canAccessTicket(ctx, rows[0]))) return res.status(403).json({ success: false, message: "Access denied." });

        await db.execute(
            `INSERT INTO ticket_kb_links (ticket_id, article_id, link_type, is_helpful, linked_by)
             VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE is_helpful = VALUES(is_helpful), linked_by = VALUES(linked_by)`,
            [ticketId, Number(article_id), link_type, is_helpful ? 1 : 0, ctx.userId]
        );

        await logTicketAudit({
            ticketId,
            tenantId: ctx.tenantId,
            companyId: ctx.companyId,
            actorId: ctx.userId,
            action: "kb_linked",
            newValue: { article_id: Number(article_id), link_type },
            description: `Linked Knowledge Base article #${article_id} (${link_type}).`
        });

        return res.status(200).json({ success: true, message: "KB article linked to ticket." });
    } catch (err) {
        console.error("[Tickets] linkKbArticle error:", err);
        return res.status(500).json({ success: false, message: "Failed to link KB article." });
    }
};

exports.unlinkKbArticle = async (req, res) => {
    try {
        if (!(await ensureKbModuleEnabled(req, res))) return;
        const ctx = await getTicketPermissionContext(req.user);
        const ticketId = Number(req.params.id);
        const articleId = Number(req.params.articleId);

        const [rows] = await db.execute("SELECT * FROM tickets WHERE id = ? AND deleted_at IS NULL LIMIT 1", [ticketId]);
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Ticket not found." });
        if (!ctx.isAgent) return res.status(403).json({ success: false, message: "Only agents can unlink KB articles." });

        await db.execute("DELETE FROM ticket_kb_links WHERE ticket_id = ? AND article_id = ?", [ticketId, articleId]);
        return res.status(200).json({ success: true, message: "KB article unlinked." });
    } catch (err) {
        console.error("[Tickets] unlinkKbArticle error:", err);
        return res.status(500).json({ success: false, message: "Failed to unlink KB article." });
    }
};

// ─── TICKET-TO-TASK / PROJECT LINKS ──────────────────────────────────────────

exports.createOrLinkTask = async (req, res) => {
    try {
        const ctx = await getTicketPermissionContext(req.user);
        const ticketId = Number(req.params.id);

        const [rows] = await db.execute("SELECT * FROM tickets WHERE id = ? AND deleted_at IS NULL LIMIT 1", [ticketId]);
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Ticket not found." });
        const ticket = rows[0];
        if (!ctx.isAgent && Number(ticket.requester_id) !== Number(ctx.userId)) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        const { existing_task_id, title, description, project_id, priority, due_date, assignee_ids = [] } = req.body || {};

        if (existing_task_id) {
            const [tRows] = await db.execute(
                "SELECT id, task_code, title FROM tasks WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL LIMIT 1",
                [Number(existing_task_id), ctx.tenantId]
            );
            if (tRows.length === 0) return res.status(404).json({ success: false, message: "Task not found." });

            await db.execute("UPDATE tasks SET ticket_id = ? WHERE id = ?", [ticketId, Number(existing_task_id)]);
            await logTicketAudit({
                ticketId,
                tenantId: ctx.tenantId,
                companyId: ctx.companyId,
                actorId: ctx.userId,
                action: "task_linked",
                newValue: { task_id: Number(existing_task_id), task_code: tRows[0].task_code },
                description: `Linked existing task ${tRows[0].task_code} ("${tRows[0].title}").`
            });
            return res.status(200).json({ success: true, message: `Linked task ${tRows[0].task_code}.`, task: tRows[0] });
        }

        const taskTitle = String(title || `[${ticket.ticket_code}] ${ticket.subject}`).trim();
        const [countRow] = await db.execute("SELECT COUNT(*) AS total FROM tasks");
        const taskCode = `TSK-${1000 + Number(countRow[0]?.total || 0) + 1}`;
        const targetProjectId = project_id !== undefined ? (project_id ? Number(project_id) : null) : ticket.project_id;

        const [ins] = await db.execute(
            `INSERT INTO tasks (
                tenant_id, company_id, task_code, title, description, status, priority,
                owner_id, project_id, ticket_id, due_date
            ) VALUES (?, ?, ?, ?, ?, 'todo', ?, ?, ?, ?, ?)`,
            [
                ctx.tenantId,
                ctx.companyId,
                taskCode,
                taskTitle,
                description || ticket.description || "",
                priority || ticket.priority || "medium",
                ctx.userId,
                targetProjectId,
                ticketId,
                due_date || null
            ]
        );
        const newTaskId = ins.insertId;

        const finalAssignees = Array.isArray(assignee_ids) && assignee_ids.length > 0
            ? assignee_ids
            : (ticket.assignee_id ? [ticket.assignee_id] : [ctx.userId]);
        for (const uid of finalAssignees.map(Number).filter(Boolean)) {
            await db.execute("INSERT IGNORE INTO task_assignees (task_id, user_id) VALUES (?, ?)", [newTaskId, uid]);
        }

        await logTicketAudit({
            ticketId,
            tenantId: ctx.tenantId,
            companyId: ctx.companyId,
            actorId: ctx.userId,
            action: "task_created_and_linked",
            newValue: { task_id: newTaskId, task_code: taskCode, project_id: targetProjectId },
            description: `Created and linked task ${taskCode} ("${taskTitle}").`
        });

        return res.status(201).json({
            success: true,
            message: `Created linked task ${taskCode}.`,
            task: { id: newTaskId, task_code: taskCode, title: taskTitle, project_id: targetProjectId }
        });
    } catch (err) {
        console.error("[Tickets] createOrLinkTask error:", err);
        return res.status(500).json({ success: false, message: "Failed to link task." });
    }
};

exports.unlinkTask = async (req, res) => {
    try {
        const ctx = await getTicketPermissionContext(req.user);
        if (!ctx.isAgent) return res.status(403).json({ success: false, message: "Only agents can unlink tasks." });

        const ticketId = Number(req.params.id);
        const taskId = Number(req.params.taskId);

        await db.execute("UPDATE tasks SET ticket_id = NULL WHERE id = ? AND ticket_id = ?", [taskId, ticketId]);
        await logTicketAudit({
            ticketId,
            tenantId: ctx.tenantId,
            companyId: ctx.companyId,
            actorId: ctx.userId,
            action: "task_unlinked",
            oldValue: { task_id: taskId },
            description: `Unlinked task #${taskId}.`
        });

        return res.status(200).json({ success: true, message: "Task unlinked from ticket." });
    } catch (err) {
        console.error("[Tickets] unlinkTask error:", err);
        return res.status(500).json({ success: false, message: "Failed to unlink task." });
    }
};

// ─── REPORTS & ANALYTICS ─────────────────────────────────────────────────────

exports.getTicketReports = async (req, res) => {
    try {
        const ctx = await getTicketPermissionContext(req.user);
        if (!ctx.canRead) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        const days = Math.min(365, Math.max(7, parseInt(req.query.days, 10) || 30));
        const queueId = req.query.queue_id ? Number(req.query.queue_id) : null;
        const categoryId = req.query.category_id ? Number(req.query.category_id) : null;

        const where = [
            "t.tenant_id = ?",
            "t.company_id = ?",
            "t.deleted_at IS NULL",
            `t.created_at >= DATE_SUB(NOW(), INTERVAL ${days} DAY)`
        ];
        const params = [ctx.tenantId, ctx.companyId];

        if (!ctx.isAgent) {
            where.push("t.requester_id = ?");
            params.push(ctx.userId);
        }
        if (queueId) {
            where.push("t.queue_id = ?");
            params.push(queueId);
        }
        if (categoryId) {
            where.push("t.category_id = ?");
            params.push(categoryId);
        }

        const whereSQL = where.join(" AND ");

        const [
            [kpiRows],
            [byStatus],
            [byPriority],
            [byCategory],
            [byQueue],
            [dailyTrend],
            [agentLeaderboard],
            [deflectionRows]
        ] = await Promise.all([
            db.execute(
                `SELECT
                    COUNT(*) AS total_tickets,
                    SUM(CASE WHEN t.status IN ('resolved', 'closed') THEN 1 ELSE 0 END) AS resolved_tickets,
                    SUM(CASE WHEN t.status IN ('open', 'in_progress', 'pending_requester', 'escalated') THEN 1 ELSE 0 END) AS active_tickets,
                    SUM(CASE WHEN t.resolution_breached = 0 AND t.first_response_breached = 0 THEN 1 ELSE 0 END) AS sla_compliant_count,
                    SUM(CASE WHEN t.resolution_breached = 1 OR t.first_response_breached = 1 THEN 1 ELSE 0 END) AS sla_breached_count,
                    SUM(CASE WHEN t.reopened_count > 0 THEN 1 ELSE 0 END) AS reopened_tickets,
                    SUM(CASE WHEN t.escalation_level > 0 THEN 1 ELSE 0 END) AS escalated_tickets,
                    SUM(CASE WHEN t.status = 'merged' THEN 1 ELSE 0 END) AS merged_tickets,
                    AVG(CASE WHEN t.first_response_at IS NOT NULL THEN TIMESTAMPDIFF(MINUTE, t.created_at, t.first_response_at) END) AS avg_first_response_mins,
                    AVG(CASE WHEN t.resolved_at IS NOT NULL THEN GREATEST(0, TIMESTAMPDIFF(MINUTE, t.created_at, t.resolved_at) - ROUND(t.sla_paused_seconds / 60)) END) AS avg_resolution_mins
                 FROM tickets t
                 WHERE ${whereSQL}`,
                params
            ),
            db.execute(
                `SELECT t.status, COUNT(*) AS count FROM tickets t WHERE ${whereSQL} GROUP BY t.status ORDER BY count DESC`,
                params
            ),
            db.execute(
                `SELECT t.priority, COUNT(*) AS count FROM tickets t WHERE ${whereSQL} GROUP BY t.priority ORDER BY FIELD(t.priority, 'urgent', 'high', 'medium', 'low')`,
                params
            ),
            db.execute(
                `SELECT COALESCE(c.name, 'Uncategorized') AS name, COALESCE(c.color, '#64748B') AS color,
                        COUNT(*) AS total,
                        SUM(CASE WHEN t.resolution_breached = 1 THEN 1 ELSE 0 END) AS breached
                 FROM tickets t
                 LEFT JOIN ticket_categories c ON c.id = t.category_id
                 WHERE ${whereSQL}
                 GROUP BY c.id, c.name, c.color
                 ORDER BY total DESC`,
                params
            ),
            db.execute(
                `SELECT COALESCE(q.name, 'Unassigned Queue') AS name,
                        COUNT(*) AS total,
                        SUM(CASE WHEN t.status IN ('resolved', 'closed') THEN 1 ELSE 0 END) AS resolved,
                        SUM(CASE WHEN t.resolution_breached = 1 THEN 1 ELSE 0 END) AS breached
                 FROM tickets t
                 LEFT JOIN ticket_queues q ON q.id = t.queue_id
                 WHERE ${whereSQL}
                 GROUP BY q.id, q.name
                 ORDER BY total DESC`,
                params
            ),
            db.execute(
                `SELECT DATE(t.created_at) AS day,
                        COUNT(*) AS created_count,
                        SUM(CASE WHEN t.status IN ('resolved', 'closed') THEN 1 ELSE 0 END) AS resolved_count
                 FROM tickets t
                 WHERE ${whereSQL}
                 GROUP BY DATE(t.created_at)
                 ORDER BY day ASC`,
                params
            ),
            db.execute(
                `SELECT u.id, u.name,
                        COUNT(*) AS assigned_count,
                        SUM(CASE WHEN t.status IN ('resolved', 'closed') THEN 1 ELSE 0 END) AS resolved_count,
                        SUM(CASE WHEN t.resolution_breached = 1 THEN 1 ELSE 0 END) AS breached_count,
                        AVG(CASE WHEN t.resolved_at IS NOT NULL THEN TIMESTAMPDIFF(MINUTE, t.created_at, t.resolved_at) END) AS avg_resolution_mins
                 FROM tickets t
                 JOIN users u ON u.id = t.assignee_id
                 WHERE ${whereSQL}
                 GROUP BY u.id, u.name
                 ORDER BY resolved_count DESC, assigned_count DESC
                 LIMIT 15`,
                params
            ),
            db.execute(
                `SELECT
                    COUNT(*) AS total_events,
                    SUM(CASE WHEN outcome = 'deflected_resolved' THEN 1 ELSE 0 END) AS deflected_count,
                    SUM(CASE WHEN outcome = 'proceeded_to_ticket' THEN 1 ELSE 0 END) AS proceeded_count
                 FROM ticket_kb_deflections
                 WHERE tenant_id = ? AND company_id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL ${days} DAY)`,
                [ctx.tenantId, ctx.companyId]
            )
        ]);

        const kpi = kpiRows[0] || {};
        const total = Number(kpi.total_tickets || 0);
        const slaCompliancePct = total > 0 ? Math.round((Number(kpi.sla_compliant_count || 0) / total) * 1000) / 10 : null;
        const reopenRatePct = total > 0 ? Math.round((Number(kpi.reopened_tickets || 0) / total) * 1000) / 10 : 0;
        const escalationRatePct = total > 0 ? Math.round((Number(kpi.escalated_tickets || 0) / total) * 1000) / 10 : 0;

        const defl = deflectionRows[0] || {};
        const totalDeflEvents = Number(defl.deflected_count || 0) + Number(defl.proceeded_count || 0);
        const deflectionRatePct = totalDeflEvents > 0
            ? Math.round((Number(defl.deflected_count || 0) / totalDeflEvents) * 1000) / 10
            : 0;

        return res.status(200).json({
            success: true,
            reports: {
                days,
                kpi: {
                    ...kpi,
                    sla_compliance_pct: slaCompliancePct,
                    reopen_rate_pct: reopenRatePct,
                    escalation_rate_pct: escalationRatePct,
                    deflected_count: Number(defl.deflected_count || 0),
                    deflection_rate_pct: deflectionRatePct
                },
                byStatus,
                byPriority,
                byCategory,
                byQueue,
                dailyTrend,
                agentLeaderboard
            }
        });
    } catch (err) {
        console.error("[Tickets] getTicketReports error:", err);
        return res.status(500).json({ success: false, message: "Failed to generate ticket reports." });
    }
};

// ─── ADMIN SETTINGS: CATEGORIES, QUEUES, SLA POLICIES & ASSIGNMENT RULES ─────

const requireAdminOrTicketManager = async (req, res) => {
    const ctx = await getTicketPermissionContext(req.user);
    if (!ctx.isAdmin && !ctx.canUpdate) {
        res.status(403).json({ success: false, message: "Only administrators or ticket managers can modify settings." });
        return null;
    }
    return ctx;
};

exports.saveCategory = async (req, res) => {
    try {
        const ctx = await requireAdminOrTicketManager(req, res);
        if (!ctx) return;

        const id = req.params.id ? Number(req.params.id) : null;
        const {
            name,
            description = "",
            icon = "fa-ticket",
            color = "#2878C7",
            default_priority = "medium",
            default_queue_id = null,
            default_sla_policy_id = null,
            sort_order = 0,
            is_active = true
        } = req.body || {};

        if (!name || !name.trim()) return res.status(400).json({ success: false, message: "Category name is required." });

        const slug = slugify(name);
        if (id) {
            await db.execute(
                `UPDATE ticket_categories
                 SET name = ?, description = ?, icon = ?, color = ?, default_priority = ?,
                     default_queue_id = ?, default_sla_policy_id = ?, sort_order = ?, is_active = ?
                 WHERE id = ? AND tenant_id = ? AND company_id = ?`,
                [name.trim(), description, icon, color, default_priority, default_queue_id || null, default_sla_policy_id || null, sort_order, is_active ? 1 : 0, id, ctx.tenantId, ctx.companyId]
            );
        } else {
            await db.execute(
                `INSERT INTO ticket_categories
                 (tenant_id, company_id, name, slug, description, icon, color, default_priority, default_queue_id, default_sla_policy_id, sort_order, is_active, created_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [ctx.tenantId, ctx.companyId, name.trim(), `${slug}-${Date.now().toString().slice(-4)}`, description, icon, color, default_priority, default_queue_id || null, default_sla_policy_id || null, sort_order, is_active ? 1 : 0, ctx.userId]
            );
        }

        await createAuditLog(ctx.userId, req.user?.username, null, "Ticket Categories", id ? "UPDATE" : "CREATE", null, { name }, null, ctx.companyId);
        return res.status(200).json({ success: true, message: `Category ${id ? "updated" : "created"}.` });
    } catch (err) {
        console.error("[Tickets] saveCategory error:", err);
        return res.status(500).json({ success: false, message: "Failed to save category." });
    }
};

exports.deleteCategory = async (req, res) => {
    try {
        const ctx = await requireAdminOrTicketManager(req, res);
        if (!ctx) return;
        await db.execute("DELETE FROM ticket_categories WHERE id = ? AND tenant_id = ? AND company_id = ?", [Number(req.params.id), ctx.tenantId, ctx.companyId]);
        await logRequestAudit(req, "Ticket Categories", "deleted", { id: Number(req.params.id) }, null, { companyId: ctx.companyId, organizationId: ctx.tenantId });
        return res.status(200).json({ success: true, message: "Category deleted." });
    } catch (err) {
        console.error("[Tickets] deleteCategory error:", err);
        return res.status(500).json({ success: false, message: "Failed to delete category." });
    }
};

exports.saveQueue = async (req, res) => {
    try {
        const ctx = await requireAdminOrTicketManager(req, res);
        if (!ctx) return;

        const id = req.params.id ? Number(req.params.id) : null;
        const {
            name,
            description = "",
            department_id = null,
            assignment_strategy = "round_robin",
            default_assignee_id = null,
            escalation_user_id = null,
            is_default = false,
            is_active = true,
            members = [] // [{ user_id, member_role, is_available }]
        } = req.body || {};

        if (!name || !name.trim()) return res.status(400).json({ success: false, message: "Queue name is required." });

        const usesAutoAssign = assignment_strategy === "round_robin" || assignment_strategy === "least_loaded";
        if (is_active && usesAutoAssign) {
            let activeCandidateCount = 0;
            if (Array.isArray(members)) {
                const candidateIds = members
                    .filter((m) => m && m.is_available !== false && m.is_available !== 0)
                    .map((m) => Number(m.user_id || m))
                    .filter((uid) => Number.isInteger(uid) && uid > 0);
                if (candidateIds.length > 0) {
                    const placeholders = candidateIds.map(() => "?").join(",");
                    const [activeUsers] = await db.execute(
                        `SELECT COUNT(*) AS cnt FROM users WHERE id IN (${placeholders}) AND active = 1`,
                        candidateIds
                    );
                    activeCandidateCount = Number(activeUsers[0]?.cnt || 0);
                }
            } else if (id) {
                const [existingAvail] = await db.execute(
                    `SELECT COUNT(*) AS cnt
                     FROM ticket_queue_members tqm
                     JOIN users u ON u.id = tqm.user_id AND u.active = 1
                     WHERE tqm.queue_id = ? AND tqm.is_available = 1`,
                    [id]
                );
                activeCandidateCount = Number(existingAvail[0]?.cnt || 0);
            }

            if (activeCandidateCount === 0) {
                return res.status(400).json({
                    success: false,
                    message: `Queue "${name.trim()}" uses ${assignment_strategy === "round_robin" ? "Round Robin" : "Least Loaded"} auto-assign and requires at least one available agent (or switch to Manual Triage).`
                });
            }
        }

        if (is_default) {
            await db.execute("UPDATE ticket_queues SET is_default = 0 WHERE tenant_id = ? AND company_id = ?", [ctx.tenantId, ctx.companyId]);
        }

        let queueId = id;
        if (id) {
            await db.execute(
                `UPDATE ticket_queues
                 SET name = ?, description = ?, department_id = ?, assignment_strategy = ?,
                     default_assignee_id = ?, escalation_user_id = ?, is_default = ?, is_active = ?
                 WHERE id = ? AND tenant_id = ? AND company_id = ?`,
                [name.trim(), description, department_id || null, assignment_strategy, default_assignee_id || null, escalation_user_id || null, is_default ? 1 : 0, is_active ? 1 : 0, id, ctx.tenantId, ctx.companyId]
            );
        } else {
            const [ins] = await db.execute(
                `INSERT INTO ticket_queues
                 (tenant_id, company_id, name, slug, description, department_id, assignment_strategy, default_assignee_id, escalation_user_id, is_default, is_active)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [ctx.tenantId, ctx.companyId, name.trim(), `${slugify(name)}-${Date.now().toString().slice(-4)}`, description, department_id || null, assignment_strategy, default_assignee_id || null, escalation_user_id || null, is_default ? 1 : 0, is_active ? 1 : 0]
            );
            queueId = ins.insertId;
        }

        if (Array.isArray(members)) {
            await db.execute("DELETE FROM ticket_queue_members WHERE queue_id = ?", [queueId]);
            for (const m of members) {
                const uid = Number(m.user_id || m);
                if (!uid) continue;
                const isAvail = m.is_available === false || m.is_available === 0 ? 0 : 1;
                await db.execute(
                    `INSERT INTO ticket_queue_members (queue_id, user_id, member_role, is_available)
                     VALUES (?, ?, ?, ?)`,
                    [queueId, uid, m.member_role === "lead" ? "lead" : "agent", isAvail]
                );
            }
        }

        await createAuditLog(ctx.userId, req.user?.username, null, "Ticket Queues", id ? "UPDATE" : "CREATE", null, { name, assignment_strategy }, null, ctx.companyId);
        return res.status(200).json({ success: true, message: `Queue ${id ? "updated" : "created"}.`, queueId });
    } catch (err) {
        console.error("[Tickets] saveQueue error:", err);
        return res.status(500).json({ success: false, message: "Failed to save queue." });
    }
};

exports.deleteQueue = async (req, res) => {
    try {
        const ctx = await requireAdminOrTicketManager(req, res);
        if (!ctx) return;
        await db.execute("DELETE FROM ticket_queues WHERE id = ? AND tenant_id = ? AND company_id = ?", [Number(req.params.id), ctx.tenantId, ctx.companyId]);
        await logRequestAudit(req, "Ticket Queues", "deleted", { id: Number(req.params.id) }, null, { companyId: ctx.companyId, organizationId: ctx.tenantId });
        return res.status(200).json({ success: true, message: "Queue deleted." });
    } catch (err) {
        console.error("[Tickets] deleteQueue error:", err);
        return res.status(500).json({ success: false, message: "Failed to delete queue." });
    }
};

exports.saveSlaPolicy = async (req, res) => {
    try {
        const ctx = await requireAdminOrTicketManager(req, res);
        if (!ctx) return;

        const id = req.params.id ? Number(req.params.id) : null;
        const {
            name,
            description = "",
            priority = "all",
            category_id = null,
            first_response_minutes = 240,
            resolution_minutes = 1440,
            warning_threshold_pct = 80,
            business_hours_only = false,
            business_hours = null,
            auto_escalate_on_breach = true,
            escalate_to_role = "queue_lead",
            escalate_to_user_id = null,
            is_default = false,
            is_active = true
        } = req.body || {};

        if (!name || !name.trim()) return res.status(400).json({ success: false, message: "SLA policy name is required." });

        if (is_default) {
            await db.execute("UPDATE ticket_sla_policies SET is_default = 0 WHERE tenant_id = ? AND company_id = ?", [ctx.tenantId, ctx.companyId]);
        }

        const bhJson = business_hours ? JSON.stringify(business_hours) : null;

        if (id) {
            await db.execute(
                `UPDATE ticket_sla_policies
                 SET name = ?, description = ?, priority = ?, category_id = ?,
                     first_response_minutes = ?, resolution_minutes = ?, warning_threshold_pct = ?,
                     business_hours_only = ?, business_hours_json = ?, auto_escalate_on_breach = ?,
                     escalate_to_role = ?, escalate_to_user_id = ?, is_default = ?, is_active = ?
                 WHERE id = ? AND tenant_id = ? AND company_id = ?`,
                [
                    name.trim(), description, priority, category_id || null,
                    Number(first_response_minutes) || 60, Number(resolution_minutes) || 480, Number(warning_threshold_pct) || 80,
                    business_hours_only ? 1 : 0, bhJson, auto_escalate_on_breach ? 1 : 0,
                    escalate_to_role, escalate_to_user_id || null, is_default ? 1 : 0, is_active ? 1 : 0,
                    id, ctx.tenantId, ctx.companyId
                ]
            );
        } else {
            await db.execute(
                `INSERT INTO ticket_sla_policies (
                    tenant_id, company_id, name, description, priority, category_id,
                    first_response_minutes, resolution_minutes, warning_threshold_pct,
                    business_hours_only, business_hours_json, auto_escalate_on_breach,
                    escalate_to_role, escalate_to_user_id, is_default, is_active
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    ctx.tenantId, ctx.companyId, name.trim(), description, priority, category_id || null,
                    Number(first_response_minutes) || 60, Number(resolution_minutes) || 480, Number(warning_threshold_pct) || 80,
                    business_hours_only ? 1 : 0, bhJson, auto_escalate_on_breach ? 1 : 0,
                    escalate_to_role, escalate_to_user_id || null, is_default ? 1 : 0, is_active ? 1 : 0
                ]
            );
        }

        await createAuditLog(ctx.userId, req.user?.username, null, "Ticket SLA Policies", id ? "UPDATE" : "CREATE", null, { name, first_response_minutes, resolution_minutes }, null, ctx.companyId);
        return res.status(200).json({ success: true, message: `SLA policy ${id ? "updated" : "created"}.` });
    } catch (err) {
        console.error("[Tickets] saveSlaPolicy error:", err);
        return res.status(500).json({ success: false, message: "Failed to save SLA policy." });
    }
};

exports.deleteSlaPolicy = async (req, res) => {
    try {
        const ctx = await requireAdminOrTicketManager(req, res);
        if (!ctx) return;
        await db.execute("DELETE FROM ticket_sla_policies WHERE id = ? AND tenant_id = ? AND company_id = ?", [Number(req.params.id), ctx.tenantId, ctx.companyId]);
        await logRequestAudit(req, "Ticket SLA Policies", "deleted", { id: Number(req.params.id) }, null, { companyId: ctx.companyId, organizationId: ctx.tenantId });
        return res.status(200).json({ success: true, message: "SLA policy deleted." });
    } catch (err) {
        console.error("[Tickets] deleteSlaPolicy error:", err);
        return res.status(500).json({ success: false, message: "Failed to delete SLA policy." });
    }
};

exports.saveAssignmentRule = async (req, res) => {
    try {
        const ctx = await requireAdminOrTicketManager(req, res);
        if (!ctx) return;

        const id = req.params.id ? Number(req.params.id) : null;
        const {
            name,
            description = "",
            priority_order = 100,
            conditions = {},
            actions = {},
            is_active = true
        } = req.body || {};

        if (!name || !name.trim()) return res.status(400).json({ success: false, message: "Rule name is required." });

        if (id) {
            await db.execute(
                `UPDATE ticket_assignment_rules
                 SET name = ?, description = ?, priority_order = ?, conditions_json = ?, actions_json = ?, is_active = ?
                 WHERE id = ? AND tenant_id = ? AND company_id = ?`,
                [name.trim(), description, Number(priority_order) || 100, JSON.stringify(conditions), JSON.stringify(actions), is_active ? 1 : 0, id, ctx.tenantId, ctx.companyId]
            );
        } else {
            await db.execute(
                `INSERT INTO ticket_assignment_rules
                 (tenant_id, company_id, name, description, priority_order, conditions_json, actions_json, is_active, created_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [ctx.tenantId, ctx.companyId, name.trim(), description, Number(priority_order) || 100, JSON.stringify(conditions), JSON.stringify(actions), is_active ? 1 : 0, ctx.userId]
            );
        }

        await createAuditLog(ctx.userId, req.user?.username, null, "Ticket Assignment Rules", id ? "UPDATE" : "CREATE", null, { name }, null, ctx.companyId);
        return res.status(200).json({ success: true, message: `Assignment rule ${id ? "updated" : "created"}.` });
    } catch (err) {
        console.error("[Tickets] saveAssignmentRule error:", err);
        return res.status(500).json({ success: false, message: "Failed to save assignment rule." });
    }
};

exports.deleteAssignmentRule = async (req, res) => {
    try {
        const ctx = await requireAdminOrTicketManager(req, res);
        if (!ctx) return;
        await db.execute("DELETE FROM ticket_assignment_rules WHERE id = ? AND tenant_id = ? AND company_id = ?", [Number(req.params.id), ctx.tenantId, ctx.companyId]);
        await logRequestAudit(req, "Ticket Assignment Rules", "deleted", { id: Number(req.params.id) }, null, { companyId: ctx.companyId, organizationId: ctx.tenantId });
        return res.status(200).json({ success: true, message: "Assignment rule deleted." });
    } catch (err) {
        console.error("[Tickets] deleteAssignmentRule error:", err);
        return res.status(500).json({ success: false, message: "Failed to delete assignment rule." });
    }
};
