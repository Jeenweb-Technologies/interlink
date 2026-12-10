/**
 * Validates and scope-clamps analytics filters:
 * date, department, team, employee, project, status, label, priority.
 */

const VALID_PRIORITIES = new Set(["low", "medium", "high", "urgent"]);

const DOMAIN_SUPPORTED_FILTERS = Object.freeze({
    work: ["date_from", "date_to", "department_id", "team_id", "employee_id", "project_id", "status", "label_id", "priority"],
    projects: ["date_from", "date_to", "department_id", "team_id", "employee_id", "project_id", "status", "priority"],
    tasks: ["date_from", "date_to", "department_id", "team_id", "employee_id", "project_id", "status", "label_id", "priority"],
    tickets: ["date_from", "date_to", "department_id", "team_id", "employee_id", "project_id", "status", "label_id", "priority"],
    documents: ["date_from", "date_to", "department_id", "team_id", "employee_id", "project_id", "status", "label_id", "priority"],
    time: ["date_from", "date_to", "department_id", "team_id", "employee_id", "project_id", "status"],
    expenses: ["date_from", "date_to", "department_id", "team_id", "employee_id", "project_id", "status"],
    performance: ["date_from", "date_to", "department_id", "team_id", "employee_id", "status"]
});

const isValidDateStr = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.trim());

const toPositiveInt = (v) => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * Resolve which filter keys the caller is permitted to use on a given dashboard.
 */
const getPermittedFilterKeys = (ctx, dashboardKey) => {
    const supported = DOMAIN_SUPPORTED_FILTERS[dashboardKey] || [];
    const scope = dashboardKey === "work"
        ? (ctx.isAdmin ? "ORG" : ctx.isTeamOrDeptManager ? "TEAM_DEPT" : "SELF")
        : (ctx.domainAccess[dashboardKey]?.scope || "SELF");

    if (scope === "SELF" || (dashboardKey === "tickets" && scope === "TEAM_DEPT" && !ctx.isTeamOrDeptManager)) {
        // Self-scoped users (and non-manager queue agents) cannot filter across departments, teams, or other employees
        return supported.filter((k) => !["department_id", "team_id", "employee_id"].includes(k));
    }
    return supported;
};

/**
 * Parse, validate, and clamp incoming filter values according to viewer permissions.
 * Throws { statusCode: 403 } if a user explicitly tries to query an unauthorized employee/department.
 */
const sanitizeAndClampFilters = (ctx, dashboardKey, raw = {}) => {
    const supported = DOMAIN_SUPPORTED_FILTERS[dashboardKey] || [];
    const scope = dashboardKey === "work"
        ? (ctx.isAdmin ? "ORG" : ctx.isTeamOrDeptManager ? "TEAM_DEPT" : "SELF")
        : (ctx.domainAccess[dashboardKey]?.scope || "SELF");

    const filters = {
        date_from: isValidDateStr(raw.date_from) ? raw.date_from.trim() : null,
        date_to: isValidDateStr(raw.date_to) ? raw.date_to.trim() : null,
        department_id: supported.includes("department_id") ? toPositiveInt(raw.department_id) : null,
        team_id: supported.includes("team_id") ? toPositiveInt(raw.team_id) : null,
        employee_id: supported.includes("employee_id") ? toPositiveInt(raw.employee_id) : null,
        project_id: supported.includes("project_id") ? toPositiveInt(raw.project_id) : null,
        status: supported.includes("status") && raw.status ? String(raw.status).trim().slice(0, 50) : null,
        label_id: supported.includes("label_id") ? toPositiveInt(raw.label_id) : null,
        priority: supported.includes("priority") && raw.priority && VALID_PRIORITIES.has(String(raw.priority).toLowerCase())
            ? String(raw.priority).toLowerCase()
            : null
    };

    if (scope === "SELF") {
        if (filters.employee_id && filters.employee_id !== ctx.userId) {
            const err = new Error("Forbidden: you are only permitted to view your own records.");
            err.statusCode = 403;
            throw err;
        }
        if (filters.department_id || filters.team_id) {
            const err = new Error("Forbidden: department and team filters are not permitted for your role.");
            err.statusCode = 403;
            throw err;
        }
        filters.employee_id = null;
        filters.department_id = null;
        filters.team_id = null;
    } else if (scope === "TEAM_DEPT") {
        if (filters.employee_id && !(ctx.managedUserIds || [ctx.userId]).includes(filters.employee_id)) {
            const err = new Error("Forbidden: selected employee is outside your permitted team or department scope.");
            err.statusCode = 403;
            throw err;
        }
        if (filters.department_id && !(ctx.managedDepartmentIds || []).includes(filters.department_id)) {
            const err = new Error("Forbidden: selected department is outside your permitted scope.");
            err.statusCode = 403;
            throw err;
        }
        if (filters.team_id) {
            const allowedTeams = dashboardKey === "documents"
                ? (ctx.managedDocTeamIds || [])
                : (ctx.managedUserIds || [ctx.userId]);
            if (!allowedTeams.includes(filters.team_id)) {
                const err = new Error("Forbidden: selected team is outside your permitted scope.");
                err.statusCode = 403;
                throw err;
            }
        }
    }

    return {
        filters,
        permittedFilters: getPermittedFilterKeys(ctx, dashboardKey),
        supportedFilters: supported,
        effectiveScope: scope
    };
};

module.exports = {
    DOMAIN_SUPPORTED_FILTERS,
    getPermittedFilterKeys,
    sanitizeAndClampFilters
};
