const db = require("../config/db.js");
const { getMetricsForDashboard, buildFreshnessMetadata } = require("./analyticsMetricRegistry.js");
const { ALL_DOMAINS } = require("./analyticsScopeService.js");
const { DOMAIN_SUPPORTED_FILTERS, getPermittedFilterKeys, sanitizeAndClampFilters } = require("./analyticsFilterService.js");

const inClause = (ids) => ids.map(() => "?").join(",");

const getScopeUserIds = (ctx, domain) => {
    const scope = ctx.domainAccess[domain]?.scope || "SELF";
    if (scope === "ORG") return null; // unrestricted within org+company
    if (scope === "TEAM_DEPT") return ctx.managedUserIds;
    return [ctx.userId];
};

/**
 * Resolve permitted filter options for dropdowns.
 */
const getFilterOptions = async (ctx) => {
    const { organizationId, companyId, isAdmin, managedDepartmentIds, managedUserIds, userId } = ctx;

    // Departments
    let departments = [];
    if (isAdmin || ctx.isTeamOrDeptManager) {
        const deptWhere = ["company_id = ?", "status = 'ACTIVE'"];
        const deptParams = [companyId];
        if (!isAdmin && managedDepartmentIds.length > 0) {
            deptWhere.push(`id IN (${inClause(managedDepartmentIds)})`);
            deptParams.push(...managedDepartmentIds);
        } else if (!isAdmin) {
            deptWhere.push("1 = 0");
        }
        const [dRows] = await db.execute(
            `SELECT id, department_name FROM departments WHERE ${deptWhere.join(" AND ")} ORDER BY department_name ASC`,
            deptParams
        );
        departments = dRows;
    }

    // Employees (only for ORG or TEAM_DEPT)
    let employees = [];
    if (isAdmin || ctx.isTeamOrDeptManager) {
        const empWhere = ["organization_id = ?", "(company_id = ? OR company_id IS NULL)", "active = 1"];
        const empParams = [organizationId, companyId];
        if (!isAdmin) {
            empWhere.push(`id IN (${inClause(managedUserIds)})`);
            empParams.push(...managedUserIds);
        }
        const [uRows] = await db.execute(
            `SELECT id, name, employee_code, department_id, manager_id
             FROM users
             WHERE ${empWhere.join(" AND ")}
             ORDER BY name ASC`,
            empParams
        );
        employees = uRows;
    }

    // Manager-led teams (users who manage at least one active user in scope)
    let teams = [];
    if (isAdmin || ctx.isTeamOrDeptManager) {
        const teamWhere = ["u.organization_id = ?", "(u.company_id = ? OR u.company_id IS NULL)", "u.active = 1", "u.manager_id IS NOT NULL"];
        const teamParams = [organizationId, companyId];
        if (!isAdmin) {
            teamWhere.push(`u.id IN (${inClause(managedUserIds)})`);
            teamParams.push(...managedUserIds);
        }
        const [tRows] = await db.execute(
            `SELECT DISTINCT mgr.id, CONCAT(mgr.name, '''s Team') AS name
             FROM users u
             JOIN users mgr ON mgr.id = u.manager_id
             WHERE ${teamWhere.join(" AND ")}
             ORDER BY name ASC`,
            teamParams
        );
        teams = tRows;
    }

    // Document teams (for documents dashboard)
    let docTeams = [];
    if (ctx.domainAccess.documents?.allowed && (isAdmin || ctx.isTeamOrDeptManager)) {
        const dtWhere = ["organization_id = ?", "company_id = ?", "status = 'ACTIVE'"];
        const dtParams = [organizationId, companyId];
        if (!ctx.domainAccess.documents?.hasAuditAccess) {
            const allowedDtIds = ctx.managedDocTeamIds || [];
            if (allowedDtIds.length > 0) {
                dtWhere.push(`id IN (${inClause(allowedDtIds)})`);
                dtParams.push(...allowedDtIds);
            } else {
                dtWhere.push("1 = 0");
            }
        }
        const [dtRows] = await db.execute(
            `SELECT id, name FROM doc_teams
             WHERE ${dtWhere.join(" AND ")}
             ORDER BY name ASC`,
            dtParams
        );
        docTeams = dtRows;
    }

    // Projects (permitted)
    let projects = [];
    if (isAdmin) {
        const [pRows] = await db.execute(
            `SELECT id, code, name FROM projects
             WHERE tenant_id = ? AND company_id = ? AND deleted_at IS NULL
             ORDER BY name ASC`,
            [organizationId, companyId]
        );
        projects = pRows;
    } else {
        const [pRows] = await db.execute(
            `SELECT DISTINCT p.id, p.code, p.name
             FROM projects p
             LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?
             WHERE p.tenant_id = ? AND p.company_id = ? AND p.deleted_at IS NULL
               AND (p.visibility = 'public' OR p.owner_id = ? OR p.sponsor_id = ? OR pm.user_id IS NOT NULL)
             ORDER BY p.name ASC`,
            [userId, organizationId, companyId, userId, userId]
        );
        projects = pRows;
    }

    // Labels
    const [labels] = await db.execute(
        `SELECT id, name, color FROM task_labels WHERE tenant_id = ? ORDER BY name ASC`,
        [organizationId]
    );

    return {
        permittedDashboards: [
            ...(ctx.canAccessWorkDashboard ? ["work"] : []),
            ...ctx.permittedDomains
        ],
        permittedFiltersByDashboard: Object.fromEntries(
            ["work", ...ALL_DOMAINS].map((k) => [
                k,
                {
                    permitted: getPermittedFilterKeys(ctx, k),
                    supported: DOMAIN_SUPPORTED_FILTERS[k]
                }
            ])
        ),
        options: {
            departments,
            teams,
            docTeams,
            employees,
            projects,
            labels,
            priorities: ["low", "medium", "high", "urgent"]
        }
    };
};

// ─── 1. PROJECTS QUERY ───────────────────────────────────────────────────────
const queryProjectsDashboard = async (ctx, filters) => {
    const scopeUserIds = getScopeUserIds(ctx, "projects");
    const where = ["p.tenant_id = ?", "p.company_id = ?", "p.deleted_at IS NULL"];
    const params = [ctx.organizationId, ctx.companyId];

    if (!ctx.isAdmin) {
        where.push(`(p.visibility = 'public' OR p.owner_id = ? OR p.sponsor_id = ? OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = ?))`);
        params.push(ctx.userId, ctx.userId, ctx.userId);
    }

    if (scopeUserIds) {
        where.push(`(p.owner_id IN (${inClause(scopeUserIds)}) OR EXISTS (SELECT 1 FROM project_members pm2 WHERE pm2.project_id = p.id AND pm2.user_id IN (${inClause(scopeUserIds)})))`);
        params.push(...scopeUserIds, ...scopeUserIds);
    }

    if (filters.date_from) {
        where.push("DATE(p.created_at) >= ?");
        params.push(filters.date_from);
    }
    if (filters.date_to) {
        where.push("DATE(p.created_at) <= ?");
        params.push(filters.date_to);
    }
    if (filters.project_id) {
        where.push("p.id = ?");
        params.push(filters.project_id);
    }
    if (filters.status) {
        where.push("p.status = ?");
        params.push(filters.status);
    }
    if (filters.priority) {
        where.push("p.priority = ?");
        params.push(filters.priority);
    }
    if (filters.department_id) {
        where.push(`EXISTS (SELECT 1 FROM users u WHERE u.id = p.owner_id AND u.department_id = ?)`);
        params.push(filters.department_id);
    }
    if (filters.team_id) {
        where.push(`EXISTS (SELECT 1 FROM users u WHERE u.id = p.owner_id AND (u.manager_id = ? OR u.id = ?))`);
        params.push(filters.team_id, filters.team_id);
    }
    if (filters.employee_id) {
        where.push(`(p.owner_id = ? OR EXISTS (SELECT 1 FROM project_members pm3 WHERE pm3.project_id = p.id AND pm3.user_id = ?))`);
        params.push(filters.employee_id, filters.employee_id);
    }

    const whereSql = where.join(" AND ");

    const [[projRows], [milestoneStatusRows], [statusBreakdown], [milestoneRows]] = await Promise.all([
        db.execute(
            `SELECT p.id, p.code, p.name, p.status, p.priority, p.start_date, p.end_date,
                    p.progress_percentage, u.name AS owner_name,
                    (SELECT COUNT(*) FROM project_milestones m WHERE m.project_id = p.id) AS total_milestones,
                    (SELECT COUNT(*) FROM project_milestones m WHERE m.project_id = p.id AND m.status = 'achieved') AS achieved_milestones,
                    (SELECT COUNT(*) FROM project_milestones m WHERE m.project_id = p.id AND m.status = 'delayed') AS delayed_milestones
             FROM projects p
             LEFT JOIN users u ON u.id = p.owner_id
             WHERE ${whereSql}
             ORDER BY p.created_at DESC
             LIMIT 200`,
            params
        ),
        db.execute(
            `SELECT m.status, COUNT(*) AS count
             FROM project_milestones m
             JOIN projects p ON p.id = m.project_id
             WHERE ${whereSql}
             GROUP BY m.status`,
            params
        ),
        db.execute(
            `SELECT p.status, COUNT(*) AS count
             FROM projects p
             WHERE ${whereSql}
             GROUP BY p.status`,
            params
        ),
        db.execute(
            `SELECT m.id, p.code AS project_code, p.name AS project_name, m.title, m.due_date, m.achieved_date, m.status
             FROM project_milestones m
             JOIN projects p ON p.id = m.project_id
             WHERE ${whereSql}
             ORDER BY m.due_date ASC
             LIMIT 100`,
            params
        )
    ]);

    const statusCountMap = {};
    for (const r of statusBreakdown) {
        statusCountMap[r.status] = Number(r.count || 0);
    }
    const totalProjectsUncapped = Object.values(statusCountMap).reduce((acc, c) => acc + c, 0);

    const milestoneMap = { pending: 0, achieved: 0, delayed: 0 };
    for (const r of milestoneStatusRows) {
        milestoneMap[r.status] = Number(r.count || 0);
    }
    const totalMilestones = milestoneMap.pending + milestoneMap.achieved + milestoneMap.delayed;

    return {
        summary_kpis: {
            total_projects: totalProjectsUncapped,
            active_projects: statusCountMap.active || 0,
            completed_projects: statusCountMap.completed || 0,
            total_milestones: totalMilestones,
            milestones_achieved: milestoneMap.achieved,
            milestones_pending: milestoneMap.pending,
            milestones_delayed: milestoneMap.delayed
        },
        breakdowns: {
            byStatus: statusBreakdown,
            milestonesByStatus: [
                { status: "achieved", count: milestoneMap.achieved },
                { status: "pending", count: milestoneMap.pending },
                { status: "delayed", count: milestoneMap.delayed }
            ]
        },
        rows: projRows,
        milestones: milestoneRows
    };
};

// ─── 2. TASKS QUERY ──────────────────────────────────────────────────────────
const queryTasksDashboard = async (ctx, filters) => {
    const scopeUserIds = getScopeUserIds(ctx, "tasks");
    const where = ["t.tenant_id = ?", "t.company_id = ?", "t.deleted_at IS NULL"];
    const params = [ctx.organizationId, ctx.companyId];

    if (scopeUserIds) {
        where.push(`(t.owner_id IN (${inClause(scopeUserIds)}) OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.user_id IN (${inClause(scopeUserIds)})))`);
        params.push(...scopeUserIds, ...scopeUserIds);
    }
    if (filters.date_from) {
        where.push("DATE(t.created_at) >= ?");
        params.push(filters.date_from);
    }
    if (filters.date_to) {
        where.push("DATE(t.created_at) <= ?");
        params.push(filters.date_to);
    }
    if (filters.project_id) {
        where.push("t.project_id = ?");
        params.push(filters.project_id);
    }
    if (filters.status) {
        where.push("t.status = ?");
        params.push(filters.status);
    }
    if (filters.priority) {
        where.push("t.priority = ?");
        params.push(filters.priority);
    }
    if (filters.label_id) {
        where.push(`EXISTS (SELECT 1 FROM task_labels_map tlm WHERE tlm.task_id = t.id AND tlm.label_id = ?)`);
        params.push(filters.label_id);
    }
    if (filters.department_id) {
        where.push(`(t.assigned_team_id = ? OR EXISTS (SELECT 1 FROM task_assignees ta2 JOIN users u2 ON u2.id = ta2.user_id WHERE ta2.task_id = t.id AND u2.department_id = ?))`);
        params.push(filters.department_id, filters.department_id);
    }
    if (filters.team_id) {
        where.push(`EXISTS (SELECT 1 FROM task_assignees ta3 JOIN users u3 ON u3.id = ta3.user_id WHERE ta3.task_id = t.id AND (u3.manager_id = ? OR u3.id = ?))`);
        params.push(filters.team_id, filters.team_id);
    }
    if (filters.employee_id) {
        where.push(`(t.owner_id = ? OR EXISTS (SELECT 1 FROM task_assignees ta4 WHERE ta4.task_id = t.id AND ta4.user_id = ?))`);
        params.push(filters.employee_id, filters.employee_id);
    }

    const whereSql = where.join(" AND ");

    const workloadWhere = ["t.tenant_id = ?", "t.company_id = ?", "t.deleted_at IS NULL", "t.status NOT IN ('done', 'cancelled')"];
    const workloadParams = [ctx.organizationId, ctx.companyId];
    if (scopeUserIds) {
        workloadWhere.push(`u.id IN (${inClause(scopeUserIds)})`);
        workloadParams.push(...scopeUserIds);
    }
    if (filters.employee_id) {
        workloadWhere.push("u.id = ?");
        workloadParams.push(filters.employee_id);
    }
    if (filters.department_id) {
        workloadWhere.push("u.department_id = ?");
        workloadParams.push(filters.department_id);
    }
    if (filters.team_id) {
        workloadWhere.push("(u.manager_id = ? OR u.id = ?)");
        workloadParams.push(filters.team_id, filters.team_id);
    }
    if (filters.project_id) {
        workloadWhere.push("t.project_id = ?");
        workloadParams.push(filters.project_id);
    }

    const [[kpiRows], [byStatus], [byPriority], [workloadRows], [taskRows]] = await Promise.all([
        db.execute(
            `SELECT
                COUNT(*) AS total_tasks,
                SUM(CASE WHEN t.status <> 'cancelled' THEN 1 ELSE 0 END) AS active_denominator,
                SUM(CASE WHEN t.status = 'done' THEN 1 ELSE 0 END) AS completed_tasks,
                SUM(CASE WHEN t.status NOT IN ('done', 'cancelled') AND t.due_date IS NOT NULL AND t.due_date < NOW() THEN 1 ELSE 0 END) AS overdue_tasks,
                SUM(CASE WHEN t.status NOT IN ('done', 'cancelled') THEN 1 ELSE 0 END) AS open_tasks
             FROM tasks t
             WHERE ${whereSql}`,
            params
        ),
        db.execute(
            `SELECT t.status, COUNT(*) AS count FROM tasks t WHERE ${whereSql} GROUP BY t.status`,
            params
        ),
        db.execute(
            `SELECT t.priority, COUNT(*) AS count FROM tasks t WHERE ${whereSql} GROUP BY t.priority`,
            params
        ),
        db.execute(
            `SELECT u.id AS user_id, u.name AS employee_name, d.department_name,
                    COUNT(DISTINCT t.id) AS active_tasks,
                    COALESCE(SUM(t.estimated_hours), 0) AS total_estimated_hours,
                    COALESCE(SUM(t.actual_hours), 0) AS total_actual_hours
             FROM task_assignees ta
             JOIN tasks t ON t.id = ta.task_id
             JOIN users u ON u.id = ta.user_id
             LEFT JOIN departments d ON d.id = u.department_id
             WHERE ${workloadWhere.join(" AND ")}
             GROUP BY u.id, u.name, d.department_name
             ORDER BY active_tasks DESC, total_estimated_hours DESC
             LIMIT 50`,
            workloadParams
        ),
        db.execute(
            `SELECT t.id, t.task_code, t.title, t.status, t.priority, t.due_date, t.estimated_hours, t.actual_hours,
                    p.name AS project_name,
                    CASE WHEN t.status NOT IN ('done', 'cancelled') AND t.due_date IS NOT NULL AND t.due_date < NOW() THEN 1 ELSE 0 END AS is_overdue
             FROM tasks t
             LEFT JOIN projects p ON p.id = t.project_id
             WHERE ${whereSql}
             ORDER BY is_overdue DESC, t.due_date ASC, t.id DESC
             LIMIT 200`,
            params
        )
    ]);

    const kpi = kpiRows[0] || {};
    const denom = Number(kpi.active_denominator || 0);
    const completed = Number(kpi.completed_tasks || 0);
    const completionRate = denom > 0 ? Number(((completed / denom) * 100).toFixed(1)) : 0;

    return {
        summary_kpis: {
            total_tasks: Number(kpi.total_tasks || 0),
            completed_tasks: completed,
            open_tasks: Number(kpi.open_tasks || 0),
            overdue_tasks: Number(kpi.overdue_tasks || 0),
            task_completion_rate_pct: completionRate
        },
        breakdowns: {
            byStatus,
            byPriority,
            workload: workloadRows
        },
        rows: taskRows
    };
};

// ─── 3. TICKETS QUERY ────────────────────────────────────────────────────────
const queryTicketsDashboard = async (ctx, filters) => {
    const scopeUserIds = getScopeUserIds(ctx, "tickets");
    const where = ["t.tenant_id = ?", "t.company_id = ?", "t.deleted_at IS NULL"];
    const params = [ctx.organizationId, ctx.companyId];

    if (scopeUserIds) {
        const queueIds = ctx.managedTicketQueueIds || [];
        if (queueIds.length > 0) {
            where.push(`(t.requester_id IN (${inClause(scopeUserIds)}) OR t.assignee_id IN (${inClause(scopeUserIds)}) OR t.queue_id IN (${inClause(queueIds)}))`);
            params.push(...scopeUserIds, ...scopeUserIds, ...queueIds);
        } else {
            where.push(`(t.requester_id IN (${inClause(scopeUserIds)}) OR t.assignee_id IN (${inClause(scopeUserIds)}))`);
            params.push(...scopeUserIds, ...scopeUserIds);
        }
    }
    if (filters.date_from) {
        where.push("DATE(t.created_at) >= ?");
        params.push(filters.date_from);
    }
    if (filters.date_to) {
        where.push("DATE(t.created_at) <= ?");
        params.push(filters.date_to);
    }
    if (filters.department_id) {
        where.push("(t.assigned_team_id = ? OR EXISTS (SELECT 1 FROM ticket_queues tq WHERE tq.id = t.queue_id AND tq.department_id = ?))");
        params.push(filters.department_id, filters.department_id);
    }
    if (filters.team_id) {
        where.push("EXISTS (SELECT 1 FROM users u WHERE (u.id = t.assignee_id OR u.id = t.requester_id) AND (u.manager_id = ? OR u.id = ?))");
        params.push(filters.team_id, filters.team_id);
    }
    if (filters.employee_id) {
        where.push("(t.assignee_id = ? OR t.requester_id = ?)");
        params.push(filters.employee_id, filters.employee_id);
    }
    if (filters.project_id) {
        where.push("t.project_id = ?");
        params.push(filters.project_id);
    }
    if (filters.status) {
        where.push("t.status = ?");
        params.push(filters.status);
    }
    if (filters.priority) {
        where.push("t.priority = ?");
        params.push(filters.priority);
    }
    if (filters.label_id) {
        where.push("EXISTS (SELECT 1 FROM ticket_labels_map tlm WHERE tlm.ticket_id = t.id AND tlm.label_id = ?)");
        params.push(filters.label_id);
    }

    const whereSql = where.join(" AND ");

    const [[kpiRows], [byStatus], [byPriority], [byQueue], [ticketRows]] = await Promise.all([
        db.execute(
            `SELECT
                COUNT(*) AS total_tickets,
                SUM(CASE WHEN t.status IN ('open', 'in_progress', 'pending_requester', 'escalated') THEN 1 ELSE 0 END) AS active_tickets,
                SUM(CASE WHEN t.status IN ('resolved', 'closed') THEN 1 ELSE 0 END) AS resolved_tickets,
                SUM(CASE WHEN t.first_response_breached = 0 AND t.resolution_breached = 0 THEN 1 ELSE 0 END) AS sla_compliant_count,
                SUM(CASE WHEN t.first_response_breached = 1 OR t.resolution_breached = 1 THEN 1 ELSE 0 END) AS sla_breached_count,
                AVG(CASE WHEN t.first_response_at IS NOT NULL THEN TIMESTAMPDIFF(MINUTE, t.created_at, t.first_response_at) END) AS avg_first_response_mins,
                AVG(CASE WHEN t.resolved_at IS NOT NULL THEN GREATEST(0, TIMESTAMPDIFF(MINUTE, t.created_at, t.resolved_at) - ROUND(t.sla_paused_seconds / 60)) END) AS avg_resolution_mins
             FROM tickets t
             WHERE ${whereSql}`,
            params
        ),
        db.execute(`SELECT t.status, COUNT(*) AS count FROM tickets t WHERE ${whereSql} GROUP BY t.status`, params),
        db.execute(`SELECT t.priority, COUNT(*) AS count FROM tickets t WHERE ${whereSql} GROUP BY t.priority`, params),
        db.execute(
            `SELECT COALESCE(q.name, 'Unassigned Queue') AS queue_name,
                    COUNT(*) AS total,
                    SUM(CASE WHEN t.status IN ('resolved', 'closed') THEN 1 ELSE 0 END) AS resolved,
                    SUM(CASE WHEN t.first_response_breached = 1 OR t.resolution_breached = 1 THEN 1 ELSE 0 END) AS breached
             FROM tickets t
             LEFT JOIN ticket_queues q ON q.id = t.queue_id
             WHERE ${whereSql}
             GROUP BY q.id, q.name`,
            params
        ),
        db.execute(
            `SELECT t.id, t.ticket_code, t.subject, t.status, t.priority,
                    COALESCE(q.name, 'Unassigned') AS queue_name,
                    COALESCE(c.name, 'Uncategorized') AS category_name,
                    t.first_response_breached, t.resolution_breached,
                    t.created_at, t.first_response_at, t.resolved_at
             FROM tickets t
             LEFT JOIN ticket_queues q ON q.id = t.queue_id
             LEFT JOIN ticket_categories c ON c.id = t.category_id
             WHERE ${whereSql}
             ORDER BY t.created_at DESC
             LIMIT 200`,
            params
        )
    ]);

    const kpi = kpiRows[0] || {};
    const total = Number(kpi.total_tickets || 0);
    const slaPct = total > 0 ? Number(((Number(kpi.sla_compliant_count || 0) / total) * 100).toFixed(1)) : null;

    return {
        summary_kpis: {
            total_tickets: total,
            active_tickets: Number(kpi.active_tickets || 0),
            resolved_tickets: Number(kpi.resolved_tickets || 0),
            avg_first_response_mins: kpi.avg_first_response_mins !== null ? Math.round(Number(kpi.avg_first_response_mins)) : null,
            avg_resolution_mins: kpi.avg_resolution_mins !== null ? Math.round(Number(kpi.avg_resolution_mins)) : null,
            sla_compliance_pct: slaPct,
            sla_breached_count: Number(kpi.sla_breached_count || 0)
        },
        breakdowns: {
            byStatus,
            byPriority,
            byQueue
        },
        rows: ticketRows
    };
};

// ─── 4. DOCUMENTS QUERY ──────────────────────────────────────────────────────
const queryDocumentsDashboard = async (ctx, filters) => {
    const hasAudit = Boolean(ctx.domainAccess.documents?.hasAuditAccess);
    const scopeUserIds = getScopeUserIds(ctx, "documents");

    const where = ["d.organization_id = ?", "d.company_id = ?", "d.deleted_at IS NULL"];
    const params = [ctx.organizationId, ctx.companyId];

    if (scopeUserIds && !hasAudit) {
        where.push(`(d.owner_id IN (${inClause(scopeUserIds)}) OR d.team_id IN (SELECT team_id FROM doc_team_members WHERE user_id = ?))`);
        params.push(...scopeUserIds, ctx.userId);
    }
    if (filters.date_from) {
        where.push("DATE(d.created_at) >= ?");
        params.push(filters.date_from);
    }
    if (filters.date_to) {
        where.push("DATE(d.created_at) <= ?");
        params.push(filters.date_to);
    }
    if (filters.department_id) {
        where.push("d.department_id = ?");
        params.push(filters.department_id);
    }
    if (filters.team_id) {
        where.push("d.team_id = ?");
        params.push(filters.team_id);
    }
    if (filters.employee_id) {
        where.push("d.owner_id = ?");
        params.push(filters.employee_id);
    }
    if (filters.project_id) {
        where.push("d.project_id = ?");
        params.push(filters.project_id);
    }
    if (filters.status) {
        where.push("d.status = ?");
        params.push(filters.status);
    }
    if (filters.priority) {
        where.push("d.priority = ?");
        params.push(filters.priority);
    }
    if (filters.label_id) {
        const [lblRows] = await db.execute(`SELECT name FROM task_labels WHERE id = ? LIMIT 1`, [filters.label_id]);
        const lblName = lblRows[0]?.name;
        if (lblName) {
            where.push("JSON_SEARCH(d.labels_json, 'one', ?) IS NOT NULL");
            params.push(lblName);
        } else {
            where.push("1 = 0");
        }
    }

    const whereSql = where.join(" AND ");

    // Access events filter (aggregated; actor details never leaked to non-audit roles)
    const audWhere = [
        "l.organization_id = ?",
        "l.company_id = ?",
        "l.action IN ('view_granted', 'view_denied', 'download_attempt', 'download_completed', 'download_denied')"
    ];
    const audParams = [ctx.organizationId, ctx.companyId];
    if (!hasAudit) {
        audWhere.push("l.actor_user_id IN (" + inClause(scopeUserIds || [ctx.userId]) + ")");
        audParams.push(...(scopeUserIds || [ctx.userId]));
    }
    if (filters.date_from) {
        audWhere.push("DATE(l.created_at) >= ?");
        audParams.push(filters.date_from);
    }
    if (filters.date_to) {
        audWhere.push("DATE(l.created_at) <= ?");
        audParams.push(filters.date_to);
    }
    if (filters.employee_id && hasAudit) {
        audWhere.push("l.actor_user_id = ?");
        audParams.push(filters.employee_id);
    }

    const wfWhere = ["w.organization_id = ?", "w.company_id = ?", "w.status = 'pending'", "d.deleted_at IS NULL"];
    const wfParams = [ctx.organizationId, ctx.companyId];
    if (!hasAudit) {
        if (scopeUserIds && scopeUserIds.length > 1) {
            wfWhere.push(`(d.owner_id IN (${inClause(scopeUserIds)}) OR w.submitted_by IN (${inClause(scopeUserIds)}) OR EXISTS (SELECT 1 FROM doc_approval_steps s WHERE s.workflow_id = w.id AND s.approver_id = ?))`);
            wfParams.push(...scopeUserIds, ...scopeUserIds, ctx.userId);
        } else {
            wfWhere.push(`(w.submitted_by = ? OR EXISTS (SELECT 1 FROM doc_approval_steps s WHERE s.workflow_id = w.id AND s.approver_id = ?))`);
            wfParams.push(ctx.userId, ctx.userId);
        }
    }
    if (filters.date_from) {
        wfWhere.push("DATE(w.created_at) >= ?");
        wfParams.push(filters.date_from);
    }
    if (filters.date_to) {
        wfWhere.push("DATE(w.created_at) <= ?");
        wfParams.push(filters.date_to);
    }
    if (filters.department_id) {
        wfWhere.push("d.department_id = ?");
        wfParams.push(filters.department_id);
    }
    if (filters.team_id) {
        wfWhere.push("d.team_id = ?");
        wfParams.push(filters.team_id);
    }
    if (filters.employee_id) {
        wfWhere.push("(d.owner_id = ? OR w.submitted_by = ?)");
        wfParams.push(filters.employee_id, filters.employee_id);
    }
    if (filters.project_id) {
        wfWhere.push("d.project_id = ?");
        wfParams.push(filters.project_id);
    }
    if (filters.priority) {
        wfWhere.push("d.priority = ?");
        wfParams.push(filters.priority);
    }
    if (filters.label_id) {
        const [lblRows] = await db.execute(`SELECT name FROM task_labels WHERE id = ? LIMIT 1`, [filters.label_id]);
        const lblName = lblRows[0]?.name;
        if (lblName) {
            wfWhere.push("JSON_SEARCH(d.labels_json, 'one', ?) IS NOT NULL");
            wfParams.push(lblName);
        } else {
            wfWhere.push("1 = 0");
        }
    }

    const spaceWhere = ["s.organization_id = ?", "s.company_id = ?", "s.is_active = 1"];
    const spaceParams = [ctx.organizationId, ctx.companyId];
    if (!hasAudit) {
        spaceWhere.push(`(
            (s.space_type = 'personal' AND s.owner_user_id = ?)
            OR (s.space_type = 'department' AND (
                EXISTS (SELECT 1 FROM users u_s WHERE u_s.id = ? AND u_s.department_id = s.department_id)
                OR EXISTS (SELECT 1 FROM user_departments ud_s WHERE ud_s.department_id = s.department_id AND ud_s.user_id = ?)
            ))
            OR (s.space_type = 'team' AND (
                EXISTS (SELECT 1 FROM doc_team_members dtm_s WHERE dtm_s.team_id = s.team_id AND dtm_s.user_id = ?)
                OR EXISTS (SELECT 1 FROM doc_teams dt_s WHERE dt_s.id = s.team_id AND dt_s.lead_user_id = ?)
            ))
            OR (s.space_type = 'project' AND (
                EXISTS (SELECT 1 FROM project_members pm_s WHERE pm_s.project_id = s.project_id AND pm_s.user_id = ?)
                OR EXISTS (SELECT 1 FROM projects p_s WHERE p_s.id = s.project_id AND p_s.owner_id = ?)
            ))
        )`);
        spaceParams.push(ctx.userId, ctx.userId, ctx.userId, ctx.userId, ctx.userId, ctx.userId, ctx.userId);
    }
    if (filters.department_id) {
        spaceWhere.push("s.department_id = ?");
        spaceParams.push(filters.department_id);
    }
    if (filters.team_id) {
        spaceWhere.push("s.team_id = ?");
        spaceParams.push(filters.team_id);
    }
    if (filters.project_id) {
        spaceWhere.push("s.project_id = ?");
        spaceParams.push(filters.project_id);
    }

    const [[storageRows], [byClassification], [accessSummaryRows], [pendingCountRows], [pendingReviewRows], [spaceRows]] = await Promise.all([
        db.execute(
            `SELECT COUNT(DISTINCT d.id) AS total_documents,
                    COALESCE(SUM(v.size_bytes), 0) AS total_storage_bytes
             FROM documents d
             LEFT JOIN document_versions v ON v.id = d.current_version_id
             WHERE ${whereSql}`,
            params
        ),
        db.execute(
            `SELECT d.classification_key,
                    COUNT(DISTINCT d.id) AS doc_count,
                    COALESCE(SUM(v.size_bytes), 0) AS total_bytes
             FROM documents d
             LEFT JOIN document_versions v ON v.id = d.current_version_id
             WHERE ${whereSql}
             GROUP BY d.classification_key
             ORDER BY doc_count DESC`,
            params
        ),
        db.execute(
            `SELECT l.action, l.outcome, COUNT(*) AS event_count
             FROM doc_audit_logs l
             WHERE ${audWhere.join(" AND ")}
             GROUP BY l.action, l.outcome
             ORDER BY event_count DESC`,
            audParams
        ),
        db.execute(
            `SELECT COUNT(*) AS total_pending
             FROM doc_approval_workflows w
             JOIN documents d ON d.id = w.document_id
             WHERE ${wfWhere.join(" AND ")}`,
            wfParams
        ),
        db.execute(
            `SELECT w.id, d.doc_code,
                    CASE WHEN ? = 1 OR d.owner_id = ? THEN d.title ELSE CONCAT('Restricted Document #', d.id) END AS document_title,
                    d.classification_key, w.current_step, w.total_steps, w.status, w.created_at
             FROM doc_approval_workflows w
             JOIN documents d ON d.id = w.document_id
             WHERE ${wfWhere.join(" AND ")}
             ORDER BY w.created_at ASC
             LIMIT 100`,
            [hasAudit ? 1 : 0, ctx.userId, ...wfParams]
        ),
        db.execute(
            `SELECT s.id, s.name AS space_name, s.space_type, s.quota_bytes,
                    COUNT(DISTINCT CASE WHEN d.deleted_at IS NULL THEN d.id END) AS doc_count,
                    COALESCE(SUM(CASE WHEN d.deleted_at IS NULL THEN v.size_bytes ELSE 0 END), 0) AS used_bytes
             FROM doc_spaces s
             LEFT JOIN documents d ON d.space_id = s.id
             LEFT JOIN document_versions v ON v.id = d.current_version_id
             WHERE ${spaceWhere.join(" AND ")}
             GROUP BY s.id, s.name, s.space_type, s.quota_bytes
             ORDER BY used_bytes DESC`,
            spaceParams
        )
    ]);

    const totalAccessEvents = accessSummaryRows.reduce((acc, r) => acc + Number(r.event_count || 0), 0);
    const totalQuotaBytes = spaceRows.reduce((acc, s) => acc + Number(s.quota_bytes || 0), 0);

    return {
        summary_kpis: {
            total_documents: Number(storageRows[0]?.total_documents || 0),
            total_storage_bytes: Number(storageRows[0]?.total_storage_bytes || 0),
            total_quota_bytes: totalQuotaBytes,
            total_access_events: totalAccessEvents,
            pending_reviews_count: Number(pendingCountRows[0]?.total_pending || 0)
        },
        breakdowns: {
            byClassification,
            byAccessEvent: accessSummaryRows,
            bySpace: spaceRows
        },
        rows: pendingReviewRows
    };
};

// ─── 5. TIME QUERY (Attendance & Timesheets) ─────────────────────────────────
const queryTimeDashboard = async (ctx, filters) => {
    const scopeUserIds = getScopeUserIds(ctx, "time");

    // A. Attendance Exceptions
    const attWhere = [
        "ads.organization_id = ?",
        "(ads.company_id = ? OR ? = 1)",
        `(ads.late_minutes > 0 OR ads.early_exit_minutes > 0 OR ads.overtime_minutes > 0 OR ads.status IN ('LATE', 'HALF_DAY', 'ABSENT') OR (ads.first_clock_in IS NOT NULL AND ads.last_clock_out IS NULL AND ads.work_date < CURDATE()))`
    ];
    const attParams = [ctx.organizationId, ctx.companyId, ctx.companyId];
    if (scopeUserIds) {
        attWhere.push(`ads.user_id IN (${inClause(scopeUserIds)})`);
        attParams.push(...scopeUserIds);
    }
    if (filters.date_from) {
        attWhere.push("ads.work_date >= ?");
        attParams.push(filters.date_from);
    }
    if (filters.date_to) {
        attWhere.push("ads.work_date <= ?");
        attParams.push(filters.date_to);
    }
    if (filters.department_id) {
        attWhere.push("u.department_id = ?");
        attParams.push(filters.department_id);
    }
    if (filters.team_id) {
        attWhere.push("(u.manager_id = ? OR u.id = ?)");
        attParams.push(filters.team_id, filters.team_id);
    }
    if (filters.employee_id) {
        attWhere.push("ads.user_id = ?");
        attParams.push(filters.employee_id);
    }

    // B. Timesheets (submitted / approved hours)
    const tsWhere = ["ts.organization_id = ?", "(ts.company_id = ? OR ? = 1)"];
    const tsParams = [ctx.organizationId, ctx.companyId, ctx.companyId];
    if (scopeUserIds) {
        tsWhere.push(`ts.user_id IN (${inClause(scopeUserIds)})`);
        tsParams.push(...scopeUserIds);
    }
    if (filters.date_from) {
        tsWhere.push("ts.period_end_date >= ?");
        tsParams.push(filters.date_from);
    }
    if (filters.date_to) {
        tsWhere.push("ts.period_start_date <= ?");
        tsParams.push(filters.date_to);
    }
    if (filters.department_id) {
        tsWhere.push("u.department_id = ?");
        tsParams.push(filters.department_id);
    }
    if (filters.team_id) {
        tsWhere.push("(u.manager_id = ? OR u.id = ?)");
        tsParams.push(filters.team_id, filters.team_id);
    }
    if (filters.employee_id) {
        tsWhere.push("ts.user_id = ?");
        tsParams.push(filters.employee_id);
    }
    if (filters.status) {
        tsWhere.push("ts.status = ?");
        tsParams.push(filters.status);
    }

    // C. Project Time Allocation
    const teWhere = ["te.organization_id = ?", "(te.company_id = ? OR ? = 1)"];
    const teParams = [ctx.organizationId, ctx.companyId, ctx.companyId];
    if (scopeUserIds) {
        teWhere.push(`te.user_id IN (${inClause(scopeUserIds)})`);
        teParams.push(...scopeUserIds);
    }
    if (filters.date_from) {
        teWhere.push("te.work_date >= ?");
        teParams.push(filters.date_from);
    }
    if (filters.date_to) {
        teWhere.push("te.work_date <= ?");
        teParams.push(filters.date_to);
    }
    if (filters.department_id) {
        teWhere.push("u.department_id = ?");
        teParams.push(filters.department_id);
    }
    if (filters.team_id) {
        teWhere.push("(u.manager_id = ? OR u.id = ?)");
        teParams.push(filters.team_id, filters.team_id);
    }
    if (filters.employee_id) {
        teWhere.push("te.user_id = ?");
        teParams.push(filters.employee_id);
    }
    if (filters.project_id) {
        teWhere.push("te.project_id = ?");
        teParams.push(filters.project_id);
    }
    if (filters.status) {
        teWhere.push("ts.status = ?");
        teParams.push(filters.status);
    }

    const [[attCountRows], [exceptionRows], [tsStatusRows], [projectAllocRows]] = await Promise.all([
        db.execute(
            `SELECT COUNT(*) AS total_exceptions,
                    SUM(CASE WHEN ads.late_minutes > 0 OR ads.status = 'LATE' THEN 1 ELSE 0 END) AS late_arrivals_count
             FROM attendance_daily_summaries ads
             JOIN users u ON u.id = ads.user_id
             WHERE ${attWhere.join(" AND ")}`,
            attParams
        ),
        db.execute(
            `SELECT ads.id, DATE_FORMAT(ads.work_date, '%Y-%m-%d') AS work_date,
                    ads.status, ads.late_minutes, ads.early_exit_minutes, ads.overtime_minutes,
                    ads.total_work_minutes, u.name AS employee_name, d.department_name
             FROM attendance_daily_summaries ads
             JOIN users u ON u.id = ads.user_id
             LEFT JOIN departments d ON d.id = u.department_id
             WHERE ${attWhere.join(" AND ")}
             ORDER BY ads.work_date DESC
             LIMIT 200`,
            attParams
        ),
        db.execute(
            `SELECT ts.status,
                    COUNT(*) AS timesheet_count,
                    COALESCE(SUM(ts.total_hours), 0) AS total_hours,
                    COALESCE(SUM(ts.billable_hours), 0) AS billable_hours
             FROM timesheets ts
             JOIN users u ON u.id = ts.user_id
             WHERE ${tsWhere.join(" AND ")}
             GROUP BY ts.status`,
            tsParams
        ),
        db.execute(
            `SELECT p.id AS project_id, p.code AS project_code, p.name AS project_name,
                    COALESCE(SUM(te.duration_hours), 0) AS total_hours,
                    COALESCE(SUM(CASE WHEN te.is_billable = 1 THEN te.duration_hours ELSE 0 END), 0) AS billable_hours,
                    COALESCE(SUM(CASE WHEN te.is_billable = 0 THEN te.duration_hours ELSE 0 END), 0) AS non_billable_hours
             FROM time_entries te
             JOIN timesheets ts ON ts.id = te.timesheet_id
             JOIN projects p ON p.id = te.project_id
             JOIN users u ON u.id = te.user_id
             WHERE ${teWhere.join(" AND ")}
             GROUP BY p.id, p.code, p.name
             ORDER BY total_hours DESC
             LIMIT 100`,
            teParams
        )
    ]);

    const hoursByStatus = { DRAFT: 0, SUBMITTED: 0, APPROVED: 0, REJECTED: 0 };
    for (const r of tsStatusRows) {
        hoursByStatus[r.status] = Number(Number(r.total_hours || 0).toFixed(2));
    }

    return {
        summary_kpis: {
            attendance_exceptions_count: Number(attCountRows[0]?.total_exceptions || 0),
            late_arrivals_count: Number(attCountRows[0]?.late_arrivals_count || 0),
            submitted_hours: hoursByStatus.SUBMITTED,
            approved_hours: hoursByStatus.APPROVED,
            draft_hours: hoursByStatus.DRAFT,
            total_allocated_project_hours: Number(projectAllocRows.reduce((a, p) => a + Number(p.total_hours || 0), 0).toFixed(2))
        },
        breakdowns: {
            timesheetByStatus: tsStatusRows,
            projectTimeAllocation: projectAllocRows
        },
        rows: exceptionRows
    };
};

// ─── 6. EXPENSES QUERY ───────────────────────────────────────────────────────
const queryExpensesDashboard = async (ctx, filters) => {
    const scopeUserIds = getScopeUserIds(ctx, "expenses");
    const where = ["ec.organization_id = ?", "ec.company_id = ?", "ec.deleted_at IS NULL", "ec.status <> 'CANCELLED'"];
    const params = [ctx.organizationId, ctx.companyId];

    if (scopeUserIds) {
        where.push(`ec.user_id IN (${inClause(scopeUserIds)})`);
        params.push(...scopeUserIds);
    }
    if (filters.date_from) {
        where.push("eci.expense_date >= ?");
        params.push(filters.date_from);
    }
    if (filters.date_to) {
        where.push("eci.expense_date <= ?");
        params.push(filters.date_to);
    }
    if (filters.department_id) {
        where.push("ec.department_id = ?");
        params.push(filters.department_id);
    }
    if (filters.team_id) {
        where.push("EXISTS (SELECT 1 FROM users u WHERE u.id = ec.user_id AND (u.manager_id = ? OR u.id = ?))");
        params.push(filters.team_id, filters.team_id);
    }
    if (filters.employee_id) {
        where.push("ec.user_id = ?");
        params.push(filters.employee_id);
    }
    if (filters.project_id) {
        where.push("eci.project_id = ?");
        params.push(filters.project_id);
    }
    if (filters.status) {
        where.push("ec.status = ?");
        params.push(filters.status);
    }

    const whereSql = where.join(" AND ");
    const claimWhere = where.filter((c) => !c.startsWith("eci."));
    const claimParams = [ctx.organizationId, ctx.companyId];
    if (scopeUserIds) claimParams.push(...scopeUserIds);
    if (filters.department_id) claimParams.push(filters.department_id);
    if (filters.team_id) claimParams.push(filters.team_id, filters.team_id);
    if (filters.employee_id) claimParams.push(filters.employee_id);
    if (filters.status) claimParams.push(filters.status);

    const itemSubWhere = [];
    const itemSubParams = [];
    if (filters.date_from) {
        itemSubWhere.push("eci.expense_date >= ?");
        itemSubParams.push(filters.date_from);
    }
    if (filters.date_to) {
        itemSubWhere.push("eci.expense_date <= ?");
        itemSubParams.push(filters.date_to);
    }
    if (filters.project_id) {
        itemSubWhere.push("eci.project_id = ?");
        itemSubParams.push(filters.project_id);
    }
    if (itemSubWhere.length > 0) {
        claimWhere.push(`EXISTS (SELECT 1 FROM expense_claim_items eci WHERE eci.claim_id = ec.id AND ${itemSubWhere.join(" AND ")})`);
        claimParams.push(...itemSubParams);
    }
    const claimWhereSql = claimWhere.join(" AND ");

    const [compRows] = await db.execute(
        "SELECT COALESCE(default_currency, 'INR') AS base_currency FROM companies WHERE id = ? LIMIT 1",
        [ctx.companyId]
    );
    const baseCurrency = compRows[0]?.base_currency || "INR";

    const [[kpiRows], [reimbursementRows], [agingRows], [claimListRows]] = await Promise.all([
        db.execute(
            `SELECT
                COUNT(DISTINCT ec.id) AS total_claims,
                COALESCE(SUM(eci.base_amount), 0) AS total_claimed,
                COALESCE(SUM(CASE WHEN ec.status IN ('APPROVED', 'REIMBURSEMENT_PROCESSING', 'PAID') THEN eci.base_amount ELSE 0 END), 0) AS total_approved,
                COALESCE(SUM(CASE WHEN ec.status = 'PAID' THEN eci.base_amount ELSE 0 END), 0) AS total_paid,
                COALESCE(SUM(CASE WHEN ec.status = 'REJECTED' THEN eci.base_amount ELSE 0 END), 0) AS total_rejected
             FROM expense_claims ec
             JOIN expense_claim_items eci ON eci.claim_id = ec.id
             WHERE ${whereSql}`,
            params
        ),
        db.execute(
            `SELECT ec.reimbursement_status,
                    COUNT(DISTINCT ec.id) AS claim_count,
                    COALESCE(SUM(eci.base_amount), 0) AS total_amount
             FROM expense_claims ec
             JOIN expense_claim_items eci ON eci.claim_id = ec.id
             WHERE ${whereSql}
             GROUP BY ec.reimbursement_status`,
            params
        ),
        db.execute(
            `SELECT
                SUM(CASE WHEN TIMESTAMPDIFF(DAY, COALESCE(ec.submitted_at, ec.created_at), NOW()) <= 2 THEN 1 ELSE 0 END) AS bucket_0_2d,
                SUM(CASE WHEN TIMESTAMPDIFF(DAY, COALESCE(ec.submitted_at, ec.created_at), NOW()) BETWEEN 3 AND 7 THEN 1 ELSE 0 END) AS bucket_3_7d,
                SUM(CASE WHEN TIMESTAMPDIFF(DAY, COALESCE(ec.submitted_at, ec.created_at), NOW()) BETWEEN 8 AND 14 THEN 1 ELSE 0 END) AS bucket_8_14d,
                SUM(CASE WHEN TIMESTAMPDIFF(DAY, COALESCE(ec.submitted_at, ec.created_at), NOW()) >= 15 THEN 1 ELSE 0 END) AS bucket_15_plus,
                AVG(TIMESTAMPDIFF(DAY, COALESCE(ec.submitted_at, ec.created_at), NOW())) AS avg_pending_age_days,
                COUNT(*) AS pending_count
             FROM expense_claims ec
             WHERE ${claimWhereSql}
               AND ec.status IN ('SUBMITTED', 'IN_REVIEW', 'CLARIFICATION_REQUESTED', 'FINANCE_REVIEW')`,
            claimParams
        ),
        db.execute(
            `SELECT ec.id, ec.claim_code, ec.title, ec.status, ec.reimbursement_status,
                    u.name AS employee_name, d.department_name,
                    ec.base_currency, COALESCE(SUM(eci.base_amount), 0) AS total_base_amount,
                    ec.submitted_at,
                    CASE WHEN ec.status IN ('SUBMITTED', 'IN_REVIEW', 'CLARIFICATION_REQUESTED', 'FINANCE_REVIEW')
                         THEN TIMESTAMPDIFF(DAY, COALESCE(ec.submitted_at, ec.created_at), NOW())
                         ELSE NULL END AS pending_age_days
             FROM expense_claims ec
             JOIN expense_claim_items eci ON eci.claim_id = ec.id
             JOIN users u ON u.id = ec.user_id
             LEFT JOIN departments d ON d.id = ec.department_id
             WHERE ${whereSql}
             GROUP BY ec.id, ec.claim_code, ec.title, ec.status, ec.reimbursement_status, u.name, d.department_name, ec.base_currency, ec.submitted_at, ec.created_at
             ORDER BY ec.created_at DESC
             LIMIT 200`,
            params
        )
    ]);

    const k = kpiRows[0] || {};
    const ag = agingRows[0] || {};

    return {
        summary_kpis: {
            base_currency: baseCurrency,
            total_claims: Number(k.total_claims || 0),
            total_claimed: Number(Number(k.total_claimed || 0).toFixed(2)),
            total_approved: Number(Number(k.total_approved || 0).toFixed(2)),
            total_paid: Number(Number(k.total_paid || 0).toFixed(2)),
            total_rejected: Number(Number(k.total_rejected || 0).toFixed(2)),
            pending_approval_count: Number(ag.pending_count || 0),
            avg_approval_aging_days: ag.avg_pending_age_days !== null ? Number(Number(ag.avg_pending_age_days).toFixed(1)) : 0
        },
        breakdowns: {
            approvalAgingBuckets: [
                { bucket: "0-2 days", count: Number(ag.bucket_0_2d || 0) },
                { bucket: "3-7 days", count: Number(ag.bucket_3_7d || 0) },
                { bucket: "8-14 days", count: Number(ag.bucket_8_14d || 0) },
                { bucket: "15+ days", count: Number(ag.bucket_15_plus || 0) }
            ],
            byReimbursementStatus: reimbursementRows
        },
        rows: claimListRows
    };
};

// ─── 7. PERFORMANCE QUERY ────────────────────────────────────────────────────
const queryPerformanceDashboard = async (ctx, filters) => {
    const scopeUserIds = getScopeUserIds(ctx, "performance");
    const isHrAdmin = Boolean(ctx.domainAccess.performance?.hasHrAdminAccess);

    const revWhere = ["r.organization_id = ?", "r.company_id = ?"];
    const revParams = [ctx.organizationId, ctx.companyId];
    if (scopeUserIds) {
        revWhere.push(`r.employee_id IN (${inClause(scopeUserIds)})`);
        revParams.push(...scopeUserIds);
    }
    if (filters.date_from) {
        revWhere.push("c.end_date >= ?");
        revParams.push(filters.date_from);
    }
    if (filters.date_to) {
        revWhere.push("c.start_date <= ?");
        revParams.push(filters.date_to);
    }
    if (filters.department_id) {
        revWhere.push("r.department_id = ?");
        revParams.push(filters.department_id);
    }
    if (filters.team_id) {
        revWhere.push("r.manager_id = ?");
        revParams.push(filters.team_id);
    }
    if (filters.employee_id) {
        revWhere.push("r.employee_id = ?");
        revParams.push(filters.employee_id);
    }
    if (filters.status) {
        revWhere.push("r.status = ?");
        revParams.push(filters.status);
    }

    const goalWhere = ["g.organization_id = ?", "g.company_id = ?", "g.status <> 'CANCELLED'"];
    const goalParams = [ctx.organizationId, ctx.companyId];
    if (scopeUserIds) {
        goalWhere.push(`g.owner_user_id IN (${inClause(scopeUserIds)})`);
        goalParams.push(...scopeUserIds);
    }
    if (filters.date_from) {
        goalWhere.push("(g.end_date IS NULL OR g.end_date >= ?)");
        goalParams.push(filters.date_from);
    }
    if (filters.date_to) {
        goalWhere.push("(g.start_date IS NULL OR g.start_date <= ?)");
        goalParams.push(filters.date_to);
    }
    if (filters.department_id) {
        goalWhere.push("g.department_id = ?");
        goalParams.push(filters.department_id);
    }
    if (filters.team_id) {
        goalWhere.push("EXISTS (SELECT 1 FROM users u WHERE u.id = g.owner_user_id AND (u.manager_id = ? OR u.id = ?))");
        goalParams.push(filters.team_id, filters.team_id);
    }
    if (filters.employee_id) {
        goalWhere.push("g.owner_user_id = ?");
        goalParams.push(filters.employee_id);
    }

    const [[reviews], [reviewAggRows], [reviewStatusRows], [goals], [goalStatusRows], [policyRows]] = await Promise.all([
        db.execute(
            `SELECT r.id, r.cycle_id, c.name AS cycle_name, r.employee_id, emp.name AS employee_name,
                    r.manager_id, mgr.name AS manager_name, d.department_name,
                    r.status, r.calculated_score, r.final_rating_label, r.released_to_employee
             FROM perf_reviews r
             JOIN perf_review_cycles c ON c.id = r.cycle_id
             JOIN users emp ON emp.id = r.employee_id
             LEFT JOIN users mgr ON mgr.id = r.manager_id
             LEFT JOIN departments d ON d.id = r.department_id
             WHERE ${revWhere.join(" AND ")}
             ORDER BY c.end_date DESC, emp.name ASC
             LIMIT 200`,
            revParams
        ),
        db.execute(
            `SELECT r.employee_id, r.manager_id, d.department_name,
                    r.status, r.calculated_score, r.released_to_employee
             FROM perf_reviews r
             JOIN perf_review_cycles c ON c.id = r.cycle_id
             LEFT JOIN departments d ON d.id = r.department_id
             WHERE ${revWhere.join(" AND ")}`,
            revParams
        ),
        db.execute(
            `SELECT r.status, COUNT(*) AS count
             FROM perf_reviews r
             JOIN perf_review_cycles c ON c.id = r.cycle_id
             WHERE ${revWhere.join(" AND ")}
             GROUP BY r.status`,
            revParams
        ),
        db.execute(
            `SELECT g.id, g.owner_user_id, g.progress_pct, g.status
             FROM perf_goals g
             WHERE ${goalWhere.join(" AND ")}`,
            goalParams
        ),
        db.execute(
            `SELECT g.status, COUNT(*) AS count
             FROM perf_goals g
             WHERE ${goalWhere.join(" AND ")}
             GROUP BY g.status`,
            goalParams
        ),
        db.execute(
            `SELECT min_anonymous_responses FROM perf_policies WHERE organization_id = ? AND company_id = ? LIMIT 1`,
            [ctx.organizationId, ctx.companyId]
        )
    ]);

    const minAnon = Number(policyRows[0]?.min_anonymous_responses || 3);

    // Build per-user goal average map
    const goalByUser = new Map();
    for (const g of goals) {
        const uid = Number(g.owner_user_id);
        if (!goalByUser.has(uid)) goalByUser.set(uid, []);
        goalByUser.get(uid).push(Number(g.progress_pct || 0));
    }

    const sanitizeReview = (r) => {
        const canViewScore = isHrAdmin || Number(r.manager_id) === ctx.userId || Boolean(r.released_to_employee);
        const uGoals = goalByUser.get(Number(r.employee_id)) || [];
        const avgUserGoal = uGoals.length ? Number((uGoals.reduce((a, b) => a + b, 0) / uGoals.length).toFixed(1)) : 0;
        return {
            canViewScore,
            avgUserGoal,
            score: canViewScore && r.calculated_score !== null ? Number(r.calculated_score) : null,
            ratingLabel: canViewScore ? r.final_rating_label : null
        };
    };

    // Strictly redact scores/ratings on unreleased reviews for subjects; never expose private_manager_notes
    const sanitizedReviews = reviews.map((r) => {
        const s = sanitizeReview(r);
        return {
            id: r.id,
            cycle_name: r.cycle_name,
            employee_name: r.employee_name,
            department_name: r.department_name || "Unassigned",
            manager_name: r.manager_name || "—",
            status: r.status,
            released_to_employee: Boolean(r.released_to_employee),
            calculated_score: s.score,
            final_rating_label: s.ratingLabel,
            avg_goal_progress: s.avgUserGoal
        };
    });

    const totalReviews = reviewAggRows.length;
    const releasedReviews = reviewAggRows.filter((r) => r.status === "RELEASED" || Boolean(r.released_to_employee)).length;
    const cycleCompletionPct = totalReviews > 0 ? Number(((releasedReviews / totalReviews) * 100).toFixed(1)) : 0;

    const avgGoalProgress = goals.length
        ? Number((goals.reduce((a, b) => a + Number(b.progress_pct || 0), 0) / goals.length).toFixed(1))
        : 0;

    // Department aggregate (uncapped) with small-group privacy threshold on scores
    const deptAggMap = new Map();
    for (const r of reviewAggRows) {
        const s = sanitizeReview(r);
        const dept = r.department_name || "Unassigned";
        if (!deptAggMap.has(dept)) {
            deptAggMap.set(dept, { department_name: dept, review_count: 0, released_count: 0, scores: [], goalPcts: [] });
        }
        const entry = deptAggMap.get(dept);
        entry.review_count++;
        if (r.released_to_employee) entry.released_count++;
        if (s.score !== null) entry.scores.push(s.score);
        entry.goalPcts.push(s.avgUserGoal);
    }

    const byDepartment = Array.from(deptAggMap.values()).map((d) => ({
        department_name: d.department_name,
        review_count: d.review_count,
        released_count: d.released_count,
        avg_score: d.scores.length >= minAnon || isHrAdmin
            ? (d.scores.length ? Number((d.scores.reduce((a, b) => a + b, 0) / d.scores.length).toFixed(2)) : null)
            : null,
        avg_goal_progress: d.goalPcts.length ? Number((d.goalPcts.reduce((a, b) => a + b, 0) / d.goalPcts.length).toFixed(1)) : 0
    }));

    return {
        summary_kpis: {
            total_reviews: totalReviews,
            released_reviews: releasedReviews,
            cycle_completion_pct: cycleCompletionPct,
            total_goals: goals.length,
            avg_goal_progress_pct: avgGoalProgress,
            completed_goals: goals.filter((g) => g.status === "COMPLETED").length
        },
        breakdowns: {
            reviewsByStatus: reviewStatusRows,
            goalsByStatus: goalStatusRows,
            byDepartment
        },
        rows: sanitizedReviews
    };
};

// ─── 8. WORK DASHBOARD (Aggregates Permitted Domains) ────────────────────────
const queryWorkDashboard = async (ctx, filters) => {
    const domainSummaries = {};
    const domainHandlers = {
        projects: queryProjectsDashboard,
        tasks: queryTasksDashboard,
        tickets: queryTicketsDashboard,
        documents: queryDocumentsDashboard,
        time: queryTimeDashboard,
        expenses: queryExpensesDashboard,
        performance: queryPerformanceDashboard
    };

    await Promise.all(
        ctx.permittedDomains.map(async (domain) => {
            const { filters: clamped } = sanitizeAndClampFilters(ctx, domain, filters);
            const result = await domainHandlers[domain](ctx, clamped);
            domainSummaries[domain] = result.summary_kpis;
        })
    );

    const rows = Object.entries(domainSummaries).map(([domain, kpis]) => ({
        domain,
        scope: ctx.domainAccess[domain]?.scope || "SELF",
        ...kpis
    }));

    return {
        summary_kpis: {
            permitted_domains_count: ctx.permittedDomains.length,
            projects_active: domainSummaries.projects?.active_projects ?? null,
            tasks_completion_rate_pct: domainSummaries.tasks?.task_completion_rate_pct ?? null,
            tasks_overdue: domainSummaries.tasks?.overdue_tasks ?? null,
            tickets_total: domainSummaries.tickets?.total_tickets ?? null,
            tickets_sla_compliance_pct: domainSummaries.tickets?.sla_compliance_pct ?? null,
            documents_pending_reviews: domainSummaries.documents?.pending_reviews_count ?? null,
            time_approved_hours: domainSummaries.time?.approved_hours ?? null,
            expenses_total_claimed: domainSummaries.expenses?.total_claimed ?? null,
            performance_cycle_completion_pct: domainSummaries.performance?.cycle_completion_pct ?? null
        },
        breakdowns: {
            domainSummaries
        },
        rows
    };
};

const DASHBOARD_RUNNERS = {
    work: queryWorkDashboard,
    projects: queryProjectsDashboard,
    tasks: queryTasksDashboard,
    tickets: queryTicketsDashboard,
    documents: queryDocumentsDashboard,
    time: queryTimeDashboard,
    expenses: queryExpensesDashboard,
    performance: queryPerformanceDashboard
};

/**
 * Main entry point for dashboard retrieval with permission & filter validation.
 */
const getDashboardData = async (ctx, dashboardKey, rawFilters = {}) => {
    if (!DASHBOARD_RUNNERS[dashboardKey]) {
        const err = new Error(`Unknown dashboard '${dashboardKey}'.`);
        err.statusCode = 400;
        throw err;
    }

    if (dashboardKey === "work") {
        if (!ctx.canAccessWorkDashboard) {
            const err = new Error("Access Denied. You do not have permission to view analytics dashboards.");
            err.statusCode = 403;
            throw err;
        }
    } else if (!ctx.domainAccess[dashboardKey]?.allowed) {
        const err = new Error(`Access Denied. Missing permission for '${dashboardKey}' analytics.`);
        err.statusCode = 403;
        throw err;
    }

    const { filters, permittedFilters, supportedFilters, effectiveScope } = sanitizeAndClampFilters(
        ctx,
        dashboardKey,
        rawFilters
    );

    const payload = await DASHBOARD_RUNNERS[dashboardKey](ctx, filters);
    const metricDefinitions = getMetricsForDashboard(dashboardKey).filter((m) =>
        dashboardKey === "work" ? ctx.permittedDomains.includes(m.domain) : true
    );

    return {
        dashboard: dashboardKey,
        effective_scope: effectiveScope,
        applied_filters: filters,
        permitted_filters: permittedFilters,
        supported_filters: supportedFilters,
        freshness: buildFreshnessMetadata(),
        metric_definitions: metricDefinitions,
        ...payload
    };
};

module.exports = {
    getFilterOptions,
    getDashboardData
};
