const db = require("../config/db.js");
const { getModuleForMaster } = require("../config/moduleRegistry.js");
const { getEnabledModulesForOrg } = require("./moduleService.js");

const ALL_DOMAINS = Object.freeze([
    "projects",
    "tasks",
    "tickets",
    "documents",
    "time",
    "expenses",
    "performance"
]);

const DOMAIN_PERMISSIONS_MAP = Object.freeze({
    projects: ["projects"],
    tasks: ["tasks"],
    tickets: ["tickets"],
    documents: ["documents", "document_audit"],
    time: ["attendance", "timesheets"],
    expenses: ["expenses", "expense_reports", "expense_finance", "expense_approvals"],
    performance: ["performance", "performance_reports", "performance_reviews", "performance_admin"]
});

const isSystemAdminRole = (role) => {
    const r = String(role || "").toLowerCase();
    return ["admin", "super admin", "super_admin", "developer"].includes(r);
};

/**
 * Load all user_type_permissions for a user and resolve:
 * - module permissions
 * - organization/company managed departments & direct/dept reportees
 * - per-domain access and scope tier ('ORG' | 'TEAM_DEPT' | 'SELF')
 */
const resolveAnalyticsContext = async (user) => {
    const userId = Number(user.id);
    const organizationId = Number(user.organization_id || 1);
    const companyId = Number(user.company_id || 1);
    const isAdmin = isSystemAdminRole(user.role);
    const enabledModules = await getEnabledModulesForOrg(organizationId);
    const enabledSet = new Set(enabledModules);

    // Fetch user's department & user_type_id
    const [uRows] = await db.execute(
        `SELECT id, user_type_id, department_id, manager_id, name, username, email
         FROM users WHERE id = ? LIMIT 1`,
        [userId]
    );
    const userRow = uRows[0] || {};
    const userTypeId = userRow.user_type_id || null;

    const perms = {};
    if (!isAdmin && userTypeId) {
        const [permRows] = await db.execute(
            `SELECT master_name, can_read, can_write, can_update, can_delete
             FROM user_type_permissions
             WHERE user_type_id = ?`,
            [userTypeId]
        );
        for (const p of permRows) {
            perms[p.master_name] = {
                read: !!p.can_read,
                write: !!p.can_write,
                update: !!p.can_update,
                delete: !!p.can_delete
            };
        }
    }

    const hasMasterRead = (masterKey) => {
        const modKey = getModuleForMaster(masterKey);
        if (modKey && !enabledSet.has(modKey)) return false;
        return isAdmin || Boolean(perms[masterKey]?.read);
    };
    const isAnalyticsEnabled = enabledSet.has("analytics");
    const canReadAnalytics = isAnalyticsEnabled && (isAdmin || hasMasterRead("analytics_reports"));
    const canManageSchedules = isAnalyticsEnabled && (isAdmin || Boolean(
        perms.scheduled_reports?.read ||
        perms.scheduled_reports?.write ||
        perms.scheduled_reports?.update ||
        perms.scheduled_reports?.delete
    ));

    // Resolve managed departments (dept head OR user_departments ADMIN)
    let managedDepartmentIds = [];
    let managedUserIds = [];
    let managedTicketQueueIds = [];
    let managedDocTeamIds = [];
    if (!isAdmin) {
        const [deptRows] = await db.execute(
            `SELECT DISTINCT d.id
             FROM departments d
             LEFT JOIN user_departments ud ON ud.department_id = d.id AND ud.user_id = ? AND ud.department_role = 'ADMIN'
             WHERE d.company_id = ?
               AND (d.head_user_id = ? OR ud.user_id IS NOT NULL)`,
            [userId, companyId, userId]
        );
        managedDepartmentIds = deptRows.map((d) => Number(d.id));

        const [empRows] = await db.execute(
            `SELECT DISTINCT u.id
             FROM users u
             LEFT JOIN user_departments ud ON ud.user_id = u.id
             WHERE u.organization_id = ?
               AND (u.company_id = ? OR u.company_id IS NULL)
               AND u.active = 1
               AND (
                   u.id = ?
                   OR u.manager_id = ?
                   ${managedDepartmentIds.length ? `OR u.department_id IN (${managedDepartmentIds.map(() => "?").join(",")}) OR ud.department_id IN (${managedDepartmentIds.map(() => "?").join(",")})` : ""}
               )`,
            [
                organizationId,
                companyId,
                userId,
                userId,
                ...managedDepartmentIds,
                ...managedDepartmentIds
            ]
        );
        managedUserIds = empRows.map((r) => Number(r.id));

        if (hasMasterRead("tickets")) {
            const [qmRows] = await db.execute(
                `SELECT DISTINCT tqm.queue_id
                 FROM ticket_queue_members tqm
                 JOIN ticket_queues tq ON tq.id = tqm.queue_id
                 WHERE tqm.user_id = ? AND tq.tenant_id = ? AND tq.company_id = ?`,
                [userId, organizationId, companyId]
            );
            managedTicketQueueIds = qmRows.map((q) => Number(q.queue_id));
        }

        if (hasMasterRead("documents")) {
            const [dtRows] = await db.execute(
                `SELECT DISTINCT dtm.team_id
                 FROM doc_team_members dtm
                 JOIN doc_teams dt ON dt.id = dtm.team_id
                 WHERE dtm.user_id = ? AND dt.organization_id = ? AND dt.company_id = ? AND dt.status = 'ACTIVE'`,
                [userId, organizationId, companyId]
            );
            managedDocTeamIds = dtRows.map((t) => Number(t.team_id));
        }
    }

    const isTeamOrDeptManager = isAdmin || managedDepartmentIds.length > 0 || managedUserIds.some((id) => id !== userId);

    // Resolve per-domain access and scope tier
    const DOMAIN_TENANT_MODULES = {
        projects: ["projects"],
        tasks: ["tasks"],
        tickets: ["tickets"],
        documents: ["documents"],
        time: ["attendance", "timesheets"],
        expenses: ["expenses"],
        performance: ["performance"]
    };
    const domainAccess = {};
    for (const domain of ALL_DOMAINS) {
        const reqMods = DOMAIN_TENANT_MODULES[domain] || [];
        const tenantHasDomain = reqMods.length === 0 || reqMods.some((m) => enabledSet.has(m));
        const masters = DOMAIN_PERMISSIONS_MAP[domain] || [];
        const allowedByModule = tenantHasDomain && (isAdmin || masters.some((m) => hasMasterRead(m)));
        const allowed = canReadAnalytics && allowedByModule;

        let scope = "SELF";
        if (isAdmin) {
            scope = "ORG";
        } else if (
            (domain === "documents" && hasMasterRead("document_audit")) ||
            (domain === "expenses" && (hasMasterRead("expense_finance") || hasMasterRead("expense_reports"))) ||
            (domain === "performance" && hasMasterRead("performance_admin"))
        ) {
            scope = "ORG";
        } else if (isTeamOrDeptManager) {
            scope = "TEAM_DEPT";
        } else if (domain === "tickets" && hasMasterRead("tickets") && managedTicketQueueIds.length > 0) {
            scope = "TEAM_DEPT";
        }

        domainAccess[domain] = {
            allowed,
            scope,
            hasAuditAccess: isAdmin || (domain === "documents" && hasMasterRead("document_audit")),
            hasHrAdminAccess: isAdmin || (domain === "performance" && hasMasterRead("performance_admin")),
            hasFinanceAccess: isAdmin || (domain === "expenses" && (hasMasterRead("expense_finance") || hasMasterRead("expense_reports")))
        };
    }

    const permittedDomains = ALL_DOMAINS.filter((d) => domainAccess[d].allowed);
    const canAccessWorkDashboard = canReadAnalytics && permittedDomains.length > 0;

    return {
        userId,
        username: userRow.username || user.username || "",
        userName: userRow.name || user.name || "",
        userEmail: userRow.email || user.email || "",
        deviceId: user.device_id || null,
        organizationId,
        companyId,
        userDepartmentId: userRow.department_id ? Number(userRow.department_id) : null,
        isAdmin,
        isTeamOrDeptManager,
        canReadAnalytics,
        canManageSchedules,
        perms,
        managedDepartmentIds,
        managedUserIds: Array.from(new Set([userId, ...managedUserIds])),
        managedTicketQueueIds,
        managedDocTeamIds,
        domainAccess,
        permittedDomains,
        canAccessWorkDashboard,
        hasMasterRead
    };
};

/**
 * Determine if a given user is an approved recipient for a scheduled report on a dashboard.
 */
const isUserPermittedForDashboard = async (userId, organizationId, companyId, dashboardKey) => {
    const [rows] = await db.execute(
        `SELECT id, role, organization_id, company_id, active
         FROM users
         WHERE id = ? AND organization_id = ? AND active = 1
         LIMIT 1`,
        [userId, organizationId]
    );
    if (!rows.length) return { permitted: false, reason: "User not found or inactive." };
    const u = rows[0];
    if (u.company_id && Number(u.company_id) !== Number(companyId)) {
        // Also check user_companies junction if multi-company
        const [uc] = await db.execute(
            `SELECT 1 FROM user_companies WHERE user_id = ? AND company_id = ? LIMIT 1`,
            [userId, companyId]
        ).catch(() => [[]]);
        if (!uc.length && !isSystemAdminRole(u.role)) {
            return { permitted: false, reason: "User does not belong to target company." };
        }
    }

    const ctx = await resolveAnalyticsContext({
        id: u.id,
        role: u.role,
        organization_id: organizationId,
        company_id: companyId
    });

    if (dashboardKey === "work") {
        return {
            permitted: ctx.canAccessWorkDashboard,
            ctx,
            reason: ctx.canAccessWorkDashboard ? null : "Missing analytics_reports or module read permission."
        };
    }

    const access = ctx.domainAccess[dashboardKey];
    return {
        permitted: Boolean(access?.allowed),
        ctx,
        reason: access?.allowed ? null : `Missing read permission for ${dashboardKey}.`
    };
};

module.exports = {
    ALL_DOMAINS,
    DOMAIN_PERMISSIONS_MAP,
    isSystemAdminRole,
    resolveAnalyticsContext,
    isUserPermittedForDashboard
};
