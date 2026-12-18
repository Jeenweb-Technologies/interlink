import { getProjects } from "../../api/projectApi";
import { getNotes } from "../../api/noteApi";

/**
 * Declarative configuration for:
 *  1) Permanent Docked Sub-Sidebars (Reports, Documents, Performance, Expenses, Mail, Tickets, Workflows, Knowledge, Admin)
 *  2) Temporary Hover Flyouts (Projects, Tasks, Calendar, Meetings, Notes, Attendance, Timesheets, Engagement utilities)
 */

const matchesPath = (pathname, search = "", item) => {
    if (item.exact) {
        if (item.queryMatch) {
            return pathname === item.path && item.queryMatch(search);
        }
        return pathname === item.path;
    }
    const candidates = item.matchPaths || [item.path];
    return candidates.some((p) => {
        const clean = p.split("?")[0];
        const pathMatches = clean.endsWith("/")
            ? pathname.startsWith(clean)
            : pathname === clean || pathname.startsWith(`${clean}/`);
        if (!pathMatches) return false;
        return item.queryMatch ? item.queryMatch(search) : true;
    });
};

export const isSubNavItemActive = (pathname, search, item) =>
    matchesPath(pathname, search, item);

export function buildPermanentSubSidebars({
    isAdmin,
    isDeveloper,
    hasModule,
    hasPermission,
    pendingApprovalsCount = 0,
}) {
    if (isDeveloper) return [];

    const canReadUsers = isAdmin || hasPermission("user_master", "read") || hasPermission("device_approval", "read");
    const canReadOrgMaster = isAdmin || hasPermission("organization_master", "read");
    const canReadCompany = isAdmin || hasPermission("company_master", "read");
    const canReadDepartment = isAdmin || hasPermission("department_master", "read");
    const canReadChatSettings = hasModule("chat") && (isAdmin || hasPermission("chat_settings_master", "read"));
    const canReadRoles = isAdmin || hasPermission("user_type", "read");
    const canViewReport = isAdmin || hasPermission("activity_report", "read") || hasPermission("closed_inquiry_report", "read");

    const canReadAnalytics = hasModule("analytics") && (isAdmin || hasPermission("analytics_reports", "read"));
    const canReadScheduledReports = hasModule("analytics") && (isAdmin || hasPermission("scheduled_reports", "read"));

    const canReadProjects = hasModule("projects") && (isAdmin || hasPermission("projects", "read"));
    const canReadTasks = hasModule("tasks") && (isAdmin || hasPermission("tasks", "read"));
    const canReadTickets = hasModule("tickets") && (isAdmin || hasPermission("tickets", "read"));
    const canWriteTickets = hasModule("tickets") && (isAdmin || hasPermission("tickets", "write"));
    const canUpdateTickets = hasModule("tickets") && (isAdmin || hasPermission("tickets", "update"));

    const canReadKb = hasModule("knowledge_base") && (isAdmin || hasPermission("knowledge_base", "read"));
    const canWriteKb = hasModule("knowledge_base") && (isAdmin || hasPermission("knowledge_base", "write"));
    const canUpdateKb = hasModule("knowledge_base") && (isAdmin || hasPermission("knowledge_base", "update"));

    const canReadDocuments = hasModule("documents") && (isAdmin || hasPermission("documents", "read"));
    const canReadDocAudit = hasModule("documents") && (isAdmin || hasPermission("document_audit", "read"));
    const canReadDocRetention = hasModule("documents") && (isAdmin || hasPermission("document_retention", "read"));
    const canReadDocPolicies = hasModule("documents") && (isAdmin || hasPermission("document_policies", "read"));

    const canReadMail = hasModule("mail") && (isAdmin || hasPermission("mail", "read"));
    const canWriteMail = hasModule("mail") && (isAdmin || hasPermission("mail", "write"));
    const canReadMailConnections = hasModule("mail") && (isAdmin || hasPermission("mail_connections", "read"));
    const canReadMailDirectory = hasModule("mail") && (isAdmin || hasPermission("mail_directory", "read"));

    const canReadAttendance = hasModule("attendance") && (isAdmin || hasPermission("attendance", "read"));
    const canReadTimesheets = hasModule("timesheets") && (isAdmin || hasPermission("timesheets", "read"));

    const canReadPerformance = hasModule("performance") && (isAdmin || hasPermission("performance", "read"));
    const canReadPerfReviews = hasModule("performance") && (isAdmin || hasPermission("performance_reviews", "read"));
    const canReadPerfAdmin = hasModule("performance") && (isAdmin || hasPermission("performance_admin", "read"));
    const canReadPerfReports = hasModule("performance") && (isAdmin || hasPermission("performance_reports", "read"));

    const canReadExpenses = hasModule("expenses") && (isAdmin || hasPermission("expenses", "read"));
    const canWriteExpenses = hasModule("expenses") && (isAdmin || hasPermission("expenses", "write"));
    const canReadExpenseApprovals = hasModule("expenses") && (isAdmin || hasPermission("expense_approvals", "read"));
    const canReadExpenseFinance = hasModule("expenses") && (isAdmin || hasPermission("expense_finance", "read"));
    const canReadExpenseSettings = hasModule("expenses") && (isAdmin || hasPermission("expense_settings", "read"));
    const canReadExpenseReports = hasModule("expenses") && (isAdmin || hasPermission("expense_reports", "read") || canReadExpenseFinance);

    const canReadWorkflows = hasModule("workflows") && (isAdmin || hasPermission("workflows", "read"));

    const canAccessWorkReport =
        canReadAnalytics &&
        (canReadProjects ||
            canReadTasks ||
            canReadTickets ||
            canReadDocuments ||
            canReadDocAudit ||
            canReadAttendance ||
            canReadTimesheets ||
            canReadExpenses ||
            canReadExpenseApprovals ||
            canReadExpenseFinance ||
            canReadExpenseReports ||
            canReadPerformance ||
            canReadPerfReviews ||
            canReadPerfAdmin ||
            canReadPerfReports);

    const filterSections = (sections) =>
        sections
            .map((sec) => ({
                ...sec,
                items: (sec.items || []).filter((item) => item.visible !== false),
            }))
            .filter((sec) => sec.items.length > 0);

    return [
        // 1. Reports & Analytics (ProofHub Reports pattern)
        {
            id: "reports",
            title: "Reports",
            icon: "fa-solid fa-chart-column",
            searchable: true,
            headerAction: canReadScheduledReports
                ? {
                      title: "New Scheduled Report",
                      path: "/reports/schedules",
                      icon: "fa-solid fa-plus",
                  }
                : null,
            match: (pathname) =>
                pathname.startsWith("/reports") ||
                pathname.startsWith("/analytics") ||
                pathname === "/admin/report",
            sections: filterSections([
                {
                    id: "rep-work-group",
                    label: "Work report",
                    icon: "fa-solid fa-chart-simple",
                    defaultOpen: true,
                    items: [
                        {
                            id: "rep-work",
                            label: "Work report",
                            path: "/reports/work",
                            matchPaths: ["/reports/work", "/analytics"],
                            exact: false,
                            badgeText: "DEFAULT",
                            visible: canAccessWorkReport,
                        },
                        {
                            id: "rep-projects",
                            label: "Project report",
                            path: "/reports/projects",
                            badgeText: "DEFAULT",
                            visible: canReadAnalytics && canReadProjects,
                        },
                        {
                            id: "rep-tasks",
                            label: "Task report",
                            path: "/reports/tasks",
                            visible: canReadAnalytics && canReadTasks,
                        },
                    ],
                },
                {
                    id: "rep-ops-group",
                    label: "Operations & People",
                    icon: "fa-solid fa-users-gear",
                    defaultOpen: true,
                    items: [
                        {
                            id: "rep-tickets",
                            label: "Ticket report",
                            path: "/reports/tickets",
                            visible: canReadAnalytics && canReadTickets,
                        },
                        {
                            id: "rep-time",
                            label: "Time report",
                            path: "/reports/time",
                            visible: canReadAnalytics && (canReadAttendance || canReadTimesheets),
                        },
                        {
                            id: "rep-perf",
                            label: "Performance report",
                            path: "/reports/performance",
                            visible:
                                canReadAnalytics &&
                                (canReadPerformance || canReadPerfReviews || canReadPerfAdmin || canReadPerfReports),
                        },
                    ],
                },
                {
                    id: "rep-gov-group",
                    label: "Governance & Finance",
                    icon: "fa-solid fa-shield-halved",
                    defaultOpen: true,
                    items: [
                        {
                            id: "rep-docs",
                            label: "Document report",
                            path: "/reports/documents",
                            visible: canReadAnalytics && (canReadDocuments || canReadDocAudit),
                        },
                        {
                            id: "rep-expenses",
                            label: "Expense report",
                            path: "/reports/expenses",
                            visible:
                                canReadAnalytics &&
                                (canReadExpenses || canReadExpenseApprovals || canReadExpenseFinance || canReadExpenseReports),
                        },
                        {
                            id: "rep-activity",
                            label: "Activity report",
                            path: "/admin/report",
                            visible: canViewReport,
                        },
                    ],
                },
                {
                    id: "rep-sched-group",
                    label: "Automation",
                    icon: "fa-solid fa-calendar-check",
                    defaultOpen: true,
                    items: [
                        {
                            id: "rep-schedules",
                            label: "Scheduled reports",
                            path: "/reports/schedules",
                            matchPaths: ["/reports/schedules", "/analytics/schedules"],
                            visible: canReadScheduledReports,
                        },
                    ],
                },
            ]),
        },

        // 2. Document Center & Governance
        {
            id: "documents",
            title: "Documents",
            icon: "fa-solid fa-folder-tree",
            searchable: true,
            match: (pathname) =>
                pathname.startsWith("/documents") &&
                !pathname.startsWith("/documents/shared/") &&
                !pathname.endsWith("/view"),
            sections: filterSections([
                {
                    id: "doc-vault-fallback",
                    label: "Document Vault",
                    icon: "fa-solid fa-hard-drive",
                    defaultOpen: true,
                    items: [
                        {
                            id: "doc-center",
                            label: "All Spaces & Files",
                            path: "/documents",
                            exact: true,
                            icon: "fa-solid fa-folder-open",
                            visible: canReadDocuments,
                        },
                        {
                            id: "doc-shared",
                            label: "Shared with Me",
                            path: "/documents?view=shared",
                            exact: true,
                            queryMatch: (s) => s.includes("view=shared"),
                            icon: "fa-solid fa-share-nodes",
                            visible: canReadDocuments,
                        },
                        {
                            id: "doc-archived",
                            label: "Archived",
                            path: "/documents?view=archived",
                            exact: true,
                            queryMatch: (s) => s.includes("view=archived"),
                            icon: "fa-solid fa-box-archive",
                            visible: canReadDocuments,
                        },
                        {
                            id: "doc-trash",
                            label: "Trash & Recovery",
                            path: "/documents?view=trash",
                            exact: true,
                            queryMatch: (s) => s.includes("view=trash"),
                            icon: "fa-solid fa-trash-can",
                            visible: canReadDocuments,
                        },
                    ],
                },
                {
                    id: "doc-workflows",
                    label: "Workflows & Access",
                    icon: "fa-solid fa-key",
                    defaultOpen: true,
                    items: [
                        {
                            id: "doc-access-req",
                            label: "Access Requests",
                            path: "/documents/access-requests",
                            icon: "fa-solid fa-key",
                            visible: canReadDocuments,
                        },
                        {
                            id: "doc-approvals",
                            label: "Approval Center",
                            path: "/documents/approvals",
                            icon: "fa-solid fa-clipboard-check",
                            visible: canReadDocuments,
                        },
                    ],
                },
                {
                    id: "doc-gov",
                    label: "Governance & Security",
                    icon: "fa-solid fa-shield-halved",
                    defaultOpen: true,
                    items: [
                        {
                            id: "doc-audit",
                            label: "Audit Center",
                            path: "/documents/audit",
                            icon: "fa-solid fa-clock-rotate-left",
                            visible: canReadDocAudit,
                        },
                        {
                            id: "doc-dlp",
                            label: "DLP & Security Alerts",
                            path: "/documents/security/dlp",
                            icon: "fa-solid fa-shield-halved",
                            visible: canReadDocAudit,
                        },
                        {
                            id: "doc-retention",
                            label: "Retention & Legal Hold",
                            path: "/documents/governance/retention",
                            icon: "fa-solid fa-scale-balanced",
                            visible: canReadDocRetention,
                        },
                        {
                            id: "doc-reports",
                            label: "Document Reports",
                            path: "/documents/reports",
                            icon: "fa-solid fa-chart-column",
                            visible: canReadDocAudit,
                        },
                    ],
                },
                {
                    id: "doc-policies",
                    label: "Policies & Settings",
                    icon: "fa-solid fa-sliders",
                    defaultOpen: true,
                    items: [
                        {
                            id: "doc-class",
                            label: "Classification Policies",
                            path: "/documents/settings/classifications",
                            icon: "fa-solid fa-shield-check",
                            visible: canReadDocPolicies,
                        },
                        {
                            id: "doc-watermark",
                            label: "Watermark Settings",
                            path: "/documents/settings/watermark",
                            icon: "fa-solid fa-stamp",
                            visible: canReadDocPolicies,
                        },
                    ],
                },
            ]),
        },

        // 3. Performance Management
        {
            id: "performance",
            title: "Performance",
            icon: "fa-solid fa-chart-line",
            searchable: false,
            match: (pathname) => pathname.startsWith("/performance"),
            sections: filterSections([
                {
                    id: "perf-my",
                    label: "My Performance",
                    defaultOpen: true,
                    items: [
                        { id: "perf-home", label: "Overview", path: "/performance", exact: true, icon: "fa-solid fa-gauge-high", visible: canReadPerformance },
                        { id: "perf-goals", label: "Goals & OKRs", path: "/performance/goals", icon: "fa-solid fa-bullseye", visible: canReadPerformance },
                        { id: "perf-kpis", label: "KPI Library", path: "/performance/kpis", icon: "fa-solid fa-list-check", visible: canReadPerformance },
                        { id: "perf-self", label: "Self-Assessment", path: "/performance/self-assessment", icon: "fa-solid fa-user-check", visible: canReadPerformance },
                        { id: "perf-fb", label: "Peer Feedback", path: "/performance/feedback", icon: "fa-solid fa-comments", visible: canReadPerformance },
                    ],
                },
                {
                    id: "perf-growth",
                    label: "Career & Growth",
                    defaultOpen: true,
                    items: [
                        { id: "perf-skills", label: "Skills Profile", path: "/performance/skills", icon: "fa-solid fa-award", visible: canReadPerformance },
                        { id: "perf-idp", label: "Development Plan", path: "/performance/development-plan", icon: "fa-solid fa-graduation-cap", visible: canReadPerformance },
                    ],
                },
                {
                    id: "perf-admin-grp",
                    label: "Leadership & HR",
                    defaultOpen: true,
                    items: [
                        { id: "perf-mgr", label: "Manager Review", path: "/performance/manager-review", icon: "fa-solid fa-clipboard-check", visible: canReadPerfReviews },
                        { id: "perf-cycles", label: "Review Cycle Setup", path: "/performance/cycles", icon: "fa-solid fa-calendar-check", visible: canReadPerfAdmin },
                        { id: "perf-reports", label: "Performance Reports", path: "/performance/reports", icon: "fa-solid fa-chart-column", visible: canReadPerfReports },
                    ],
                },
            ]),
        },

        // 4. Expenses & Allowances
        {
            id: "expenses",
            title: "Expenses",
            icon: "fa-solid fa-receipt",
            searchable: false,
            headerAction: canWriteExpenses
                ? { title: "New Expense Claim", path: "/expenses/new", icon: "fa-solid fa-plus" }
                : null,
            match: (pathname) => pathname.startsWith("/expenses"),
            sections: filterSections([
                {
                    id: "exp-claims",
                    label: "Claims & Payouts",
                    defaultOpen: true,
                    items: [
                        { id: "exp-mine", label: "My Expenses", path: "/expenses", exact: true, icon: "fa-solid fa-wallet", visible: canReadExpenses },
                        { id: "exp-new", label: "New Expense Claim", path: "/expenses/new", icon: "fa-solid fa-plus-circle", visible: canWriteExpenses },
                        { id: "exp-reimb", label: "Reimbursements", path: "/expenses/reimbursements", icon: "fa-solid fa-money-check-dollar", visible: canReadExpenses },
                    ],
                },
                {
                    id: "exp-review",
                    label: "Review & Finance",
                    defaultOpen: true,
                    items: [
                        { id: "exp-app", label: "Approval Queue", path: "/expenses/approvals", icon: "fa-solid fa-stamp", visible: canReadExpenseApprovals },
                        { id: "exp-fin", label: "Finance Review", path: "/expenses/finance", icon: "fa-solid fa-scale-balanced", visible: canReadExpenseFinance },
                    ],
                },
                {
                    id: "exp-cfg",
                    label: "Config & Insights",
                    defaultOpen: true,
                    items: [
                        { id: "exp-set", label: "Allowance Settings", path: "/expenses/settings", icon: "fa-solid fa-sliders", visible: canReadExpenseSettings },
                        { id: "exp-rep", label: "Expense Reports", path: "/expenses/reports", icon: "fa-solid fa-chart-pie", visible: canReadExpenseReports },
                    ],
                },
            ]),
        },

        // 5. Business Email
        {
            id: "mail",
            title: "Business Email",
            icon: "fa-solid fa-envelope",
            searchable: false,
            headerAction: canWriteMail
                ? { title: "Compose Email", path: "/mail/compose", icon: "fa-solid fa-pen-to-square" }
                : null,
            match: (pathname) => pathname.startsWith("/mail"),
            sections: filterSections([
                {
                    id: "mail-primary",
                    label: "Mailbox",
                    defaultOpen: true,
                    items: [
                        { id: "mail-inbox", label: "Unified Mailbox", path: "/mail", exact: true, icon: "fa-solid fa-inbox", visible: canReadMail },
                        { id: "mail-compose", label: "Compose", path: "/mail/compose", icon: "fa-solid fa-pen-to-square", visible: canWriteMail },
                    ],
                },
                {
                    id: "mail-setup",
                    label: "Governance & Setup",
                    defaultOpen: true,
                    items: [
                        { id: "mail-conn", label: "Connections", path: "/mail/connections", icon: "fa-solid fa-plug", visible: canReadMailConnections },
                        { id: "mail-rules", label: "Automation Rules", path: "/mail/rules", icon: "fa-solid fa-code-branch", visible: canReadMail },
                        { id: "mail-ar", label: "Auto-Reply", path: "/mail/auto-reply", icon: "fa-solid fa-clock", visible: canReadMailConnections },
                        { id: "mail-dir", label: "Mail Directory", path: "/mail/directory", icon: "fa-solid fa-address-book", visible: canReadMailDirectory },
                        { id: "mail-act", label: "Activity & Sync Health", path: "/mail/activity", icon: "fa-solid fa-heart-pulse", visible: canReadMail },
                    ],
                },
            ]),
        },

        // 6. Support Tickets
        {
            id: "tickets",
            title: "Support Tickets",
            icon: "fa-solid fa-ticket",
            searchable: false,
            headerAction: canWriteTickets
                ? { title: "Raise Support Ticket", path: "/tickets/new", icon: "fa-solid fa-plus" }
                : null,
            match: (pathname) => pathname.startsWith("/tickets"),
            sections: filterSections([
                {
                    id: "tkt-views",
                    label: "Ticket Views",
                    defaultOpen: true,
                    items: [
                        { id: "tkt-all", label: "All Accessible", path: "/tickets", exact: true, queryMatch: (s) => !s.includes("scope="), icon: "fa-solid fa-layer-group", visible: canReadTickets },
                        { id: "tkt-mine", label: "My Requests", path: "/tickets?scope=my_requests", exact: true, queryMatch: (s) => s.includes("scope=my_requests"), icon: "fa-solid fa-user", visible: canReadTickets },
                        { id: "tkt-assigned", label: "Assigned to Me", path: "/tickets?scope=assigned_to_me", exact: true, queryMatch: (s) => s.includes("scope=assigned_to_me"), icon: "fa-solid fa-user-check", visible: canReadTickets },
                        { id: "tkt-unassigned", label: "Unassigned Triage", path: "/tickets?scope=unassigned", exact: true, queryMatch: (s) => s.includes("scope=unassigned"), icon: "fa-solid fa-inbox", visible: canReadTickets },
                        { id: "tkt-escalated", label: "Escalated", path: "/tickets?scope=escalated", exact: true, queryMatch: (s) => s.includes("scope=escalated"), icon: "fa-solid fa-fire", visible: canReadTickets },
                        { id: "tkt-sla", label: "SLA Breached", path: "/tickets?scope=sla_breached", exact: true, queryMatch: (s) => s.includes("scope=sla_breached"), icon: "fa-solid fa-triangle-exclamation", visible: canReadTickets },
                    ],
                },
                {
                    id: "tkt-tools",
                    label: "Helpdesk Tools",
                    defaultOpen: true,
                    items: [
                        { id: "tkt-new", label: "Raise Ticket", path: "/tickets/new", icon: "fa-solid fa-plus-circle", visible: canWriteTickets },
                        { id: "tkt-reports", label: "Ticket Reports", path: "/tickets/reports", icon: "fa-solid fa-chart-line", visible: canReadTickets },
                        { id: "tkt-settings", label: "SLA & Routing Settings", path: "/tickets/settings", icon: "fa-solid fa-sliders", visible: canUpdateTickets },
                    ],
                },
            ]),
        },

        // 7. Workflows & Approvals
        {
            id: "workflows",
            title: "Approvals",
            icon: "fa-solid fa-clipboard-check",
            searchable: false,
            match: (pathname) => pathname.startsWith("/workflows"),
            sections: filterSections([
                {
                    id: "wf-inbox-grp",
                    label: "Approvals Inbox",
                    defaultOpen: true,
                    items: [
                        {
                            id: "wf-pending",
                            label: "Waiting on Me",
                            path: "/workflows/inbox?tab=pending_my_action",
                            matchPaths: ["/workflows/inbox"],
                            queryMatch: (s) => !s.includes("tab=") || s.includes("tab=pending_my_action"),
                            icon: "fa-solid fa-hourglass-half",
                            count: pendingApprovalsCount,
                            visible: canReadWorkflows,
                        },
                        {
                            id: "wf-delegated",
                            label: "Covering for Others",
                            path: "/workflows/inbox?tab=delegated_to_me",
                            matchPaths: ["/workflows/inbox"],
                            queryMatch: (s) => s.includes("tab=delegated_to_me"),
                            icon: "fa-solid fa-user-check",
                            visible: canReadWorkflows,
                        },
                        {
                            id: "wf-escalated",
                            label: "Overdue",
                            path: "/workflows/inbox?tab=escalated",
                            matchPaths: ["/workflows/inbox"],
                            queryMatch: (s) => s.includes("tab=escalated"),
                            icon: "fa-solid fa-triangle-exclamation",
                            visible: canReadWorkflows,
                        },
                        {
                            id: "wf-mine",
                            label: "My Requests",
                            path: "/workflows/inbox?tab=my_requests",
                            matchPaths: ["/workflows/inbox"],
                            queryMatch: (s) => s.includes("tab=my_requests"),
                            icon: "fa-solid fa-paper-plane",
                            visible: canReadWorkflows,
                        },
                    ],
                },
                {
                    id: "wf-cont-grp",
                    label: "Continuity",
                    defaultOpen: true,
                    items: [
                        {
                            id: "wf-del",
                            label: "Out-of-Office Backup",
                            path: "/workflows/delegations",
                            icon: "fa-solid fa-calendar-xmark",
                            visible: canReadWorkflows,
                        },
                    ],
                },
                {
                    id: "wf-admin-grp",
                    label: "Administration",
                    defaultOpen: true,
                    items: [
                        { id: "wf-tpl", label: "Templates", path: "/workflows/templates", icon: "fa-solid fa-copy", visible: isAdmin && canReadWorkflows },
                        { id: "wf-des", label: "Rule Builder", path: "/workflows/designer", icon: "fa-solid fa-code-branch", visible: isAdmin && canReadWorkflows },
                        { id: "wf-rep", label: "History & Reports", path: "/workflows/reports", icon: "fa-solid fa-chart-column", visible: isAdmin && canReadWorkflows },
                    ],
                },
            ]),
        },

        // 8. Knowledge Base
        {
            id: "knowledge",
            title: "Knowledge Base",
            icon: "fa-solid fa-book-open",
            searchable: true,
            headerAction: canWriteKb
                ? { title: "Write New Article", path: "/knowledge/editor", icon: "fa-solid fa-plus" }
                : null,
            match: (pathname) => pathname.startsWith("/knowledge"),
            sections: filterSections([
                {
                    id: "kb-explore",
                    label: "Explore",
                    defaultOpen: true,
                    items: [
                        { id: "kb-home", label: "Knowledge Home", path: "/knowledge", exact: true, icon: "fa-solid fa-house", visible: canReadKb },
                        { id: "kb-browse", label: "Browse All Articles", path: "/knowledge/browse", matchPaths: ["/knowledge/browse", "/knowledge/categories"], icon: "fa-solid fa-compass", visible: canReadKb },
                    ],
                },
                {
                    id: "kb-author",
                    label: "Authoring & QA",
                    defaultOpen: true,
                    items: [
                        { id: "kb-editor", label: "Write Article", path: "/knowledge/editor", icon: "fa-solid fa-pen-nib", visible: canWriteKb },
                        { id: "kb-reviews", label: "Review Queue", path: "/knowledge/reviews", icon: "fa-solid fa-clipboard-check", visible: canUpdateKb },
                    ],
                },
            ]),
        },

        // 9. Masters & Administration
        {
            id: "admin",
            title: "Masters & Admin",
            icon: "fa-solid fa-users-gear",
            searchable: false,
            match: (pathname) =>
                pathname.startsWith("/admin/") &&
                pathname !== "/admin/developer" &&
                pathname !== "/admin/report",
            sections: filterSections([
                {
                    id: "adm-org",
                    label: "Organization",
                    defaultOpen: true,
                    items: [
                        { id: "adm-org-master", label: "Organization Master", path: "/admin/organization", icon: "fa-solid fa-palette", visible: canReadOrgMaster },
                        { id: "adm-comp", label: "Company Master", path: "/admin/companies", icon: "fa-solid fa-building", visible: canReadCompany },
                        { id: "adm-dept", label: "Department Master", path: "/admin/departments", icon: "fa-solid fa-sitemap", visible: canReadDepartment },
                    ],
                },
                {
                    id: "adm-users",
                    label: "Identity & Access",
                    defaultOpen: true,
                    items: [
                        { id: "adm-user-list", label: "User Master", path: "/admin/dashboard", icon: "fa-solid fa-users-gear", visible: canReadUsers },
                        { id: "adm-user-new", label: "Create New User", path: "/admin/users/create", icon: "fa-solid fa-user-plus", visible: isAdmin || hasPermission("user_master", "write") },
                        { id: "adm-roles", label: "User Types Master", path: "/admin/user-types", exact: true, icon: "fa-solid fa-user-shield", visible: canReadRoles },
                        { id: "adm-role-new", label: "Create User Type", path: "/admin/user-types/create", icon: "fa-solid fa-shield-plus", visible: isAdmin || hasPermission("user_type", "write") },
                    ],
                },
                {
                    id: "adm-gov",
                    label: "Communication",
                    defaultOpen: true,
                    items: [
                        { id: "adm-chat", label: "Chat Settings", path: "/admin/chat-settings", icon: "fa-solid fa-sliders", visible: canReadChatSettings },
                    ],
                },
            ]),
        },
    ].filter((mod) => mod.sections.length > 0);
}

export function matchPermanentSubSidebar({
    pathname,
    isAdmin,
    isDeveloper,
    hasModule,
    hasPermission,
    pendingApprovalsCount = 0,
}) {
    const modules = buildPermanentSubSidebars({
        isAdmin,
        isDeveloper,
        hasModule,
        hasPermission,
        pendingApprovalsCount,
    });
    return modules.find((m) => m.match(pathname)) || null;
}

// ─── Temporary Hover Flyouts Registry (Projects, Tasks, Calendar, Meetings, Notes, etc.) ───

const flyoutCache = new Map();
const CACHE_TTL_MS = 60000;

export function invalidateFlyoutCache(key) {
    if (key) flyoutCache.delete(key);
    else flyoutCache.clear();
}

if (typeof window !== "undefined") {
    window.addEventListener("projects_updated", () => flyoutCache.delete("projects"));
    window.addEventListener("notes_updated", () => flyoutCache.delete("notes"));
    window.addEventListener("auth-change", () => flyoutCache.clear());
}

async function fetchCached(key, loader) {
    const entry = flyoutCache.get(key);
    if (entry && Date.now() - entry.ts < CACHE_TTL_MS) {
        return entry.data;
    }
    const data = await loader();
    flyoutCache.set(key, { data, ts: Date.now() });
    return data;
}

export function buildHoverFlyoutConfig({
    isAdmin,
    isDeveloper,
    hasModule,
    hasPermission,
    unackAnnouncementsCount = 0,
    pendingPollsCount = 0,
}) {
    if (isDeveloper) return {};

    const canWriteProject = hasModule("projects") && (isAdmin || hasPermission("projects", "write"));
    const canReadProjects = hasModule("projects") && (isAdmin || hasPermission("projects", "read"));
    const canWriteTask = hasModule("tasks") && (isAdmin || hasPermission("tasks", "write"));
    const canWriteNote = hasModule("notes") && (isAdmin || hasPermission("notes", "write"));
    const canWriteMeeting = hasModule("meetings") && (isAdmin || hasPermission("meetings", "write"));

    return {
        projects: {
            id: "projects",
            title: "Projects",
            presets: [
                { id: "proj-assigned", label: "Assigned to me", path: "/projects?scope=assigned", icon: "fa-solid fa-folder" },
                { id: "proj-managed", label: "Managed by me", path: "/projects?scope=managed", icon: "fa-solid fa-folder-open" },
                { id: "proj-all", label: "All projects", path: "/projects", icon: "fa-solid fa-diagram-project" },
                { id: "proj-archived", label: "Completed & Archived", path: "/projects?scope=archived", icon: "fa-solid fa-box-archive" },
            ],
            searchable: true,
            sortable: true,
            searchPlaceholder: "Search projects",
            sectionLabel: "Projects",
            emptyText: "No active projects found",
            footerAction: canWriteProject
                ? { label: "Create New Project", path: "/projects?openCreate=true", icon: "fa-solid fa-plus" }
                : null,
            loadItems: async () =>
                fetchCached("projects", async () => {
                    const res = await getProjects();
                    const list = res.data?.data || res.data?.projects || [];
                    return list.map((p) => ({
                        id: p.id,
                        label: p.name,
                        sublabel: p.code || p.status,
                        path: `/projects/${p.id}`,
                        priority: p.priority || "medium",
                        updatedAt: p.updated_at || p.created_at || "",
                        starred: p.priority === "urgent" || p.priority === "high",
                    }));
                }),
        },

        tasks: {
            id: "tasks",
            title: "Tasks",
            presets: [
                { id: "task-list", label: "List View", path: "/tasks?view=list", icon: "fa-solid fa-list-ul" },
                { id: "task-kanban", label: "Kanban Board", path: "/tasks?view=kanban", icon: "fa-solid fa-table-columns" },
                { id: "task-gantt", label: "Gantt Timeline", path: "/tasks?view=gantt", icon: "fa-solid fa-bars-staggered" },
                { id: "task-cal", label: "Calendar View", path: "/tasks?view=calendar", icon: "fa-solid fa-calendar-days" },
                { id: "task-dash", label: "Task Dashboard", path: "/tasks?view=dashboard", icon: "fa-solid fa-chart-pie" },
            ],
            quickFilters: [
                { id: "task-overdue", label: "Overdue tasks", path: "/tasks?due=overdue", icon: "fa-solid fa-triangle-exclamation text-rose-500" },
                { id: "task-today", label: "Due today", path: "/tasks?due=today", icon: "fa-solid fa-clock text-amber-500" },
            ],
            searchable: canReadProjects,
            sortable: false,
            searchPlaceholder: "Filter by project...",
            sectionLabel: "By Project",
            emptyText: "No projects available",
            footerAction: canWriteTask
                ? { label: "Create New Task", path: "/tasks?openCreate=true", icon: "fa-solid fa-plus" }
                : null,
            loadItems: canReadProjects
                ? async () =>
                      fetchCached("projects", async () => {
                          const res = await getProjects();
                          const list = res.data?.data || res.data?.projects || [];
                          return list.map((p) => ({
                              id: p.id,
                              label: p.name,
                              sublabel: p.code || "",
                              path: `/tasks?projectId=${p.id}`,
                          }));
                      }).then((items) =>
                          items.map((it) => ({ ...it, path: `/tasks?projectId=${it.id}` }))
                      )
                : null,
        },

        calendar: {
            id: "calendar",
            title: "Calendar",
            presets: [
                { id: "cal-month", label: "Month View", path: "/calendar?view=month", icon: "fa-solid fa-calendar-days" },
                { id: "cal-week", label: "Week View", path: "/calendar?view=week", icon: "fa-solid fa-calendar-week" },
                { id: "cal-day", label: "Day View", path: "/calendar?view=day", icon: "fa-solid fa-calendar-day" },
                { id: "cal-agenda", label: "Agenda Feed", path: "/calendar?view=agenda", icon: "fa-solid fa-list-ul" },
            ],
            footerAction: { label: "Schedule Event", path: "/calendar?openCreate=true", icon: "fa-solid fa-plus" },
        },

        meetings: {
            id: "meetings",
            title: "Meetings",
            presets: [
                { id: "meet-all", label: "All Meetings", path: "/meetings?tab=all", icon: "fa-solid fa-video" },
                { id: "meet-live", label: "Live Now", path: "/meetings?tab=live", icon: "fa-solid fa-tower-broadcast text-emerald-500" },
                { id: "meet-sched", label: "Upcoming Scheduled", path: "/meetings?tab=scheduled", icon: "fa-solid fa-calendar-check" },
                { id: "meet-ended", label: "Past Summaries", path: "/meetings?tab=ended", icon: "fa-solid fa-clock-rotate-left" },
            ],
            footerAction: canWriteMeeting
                ? { label: "Start Instant Meeting", path: "/meetings?action=instant", icon: "fa-solid fa-bolt" }
                : null,
        },

        notes: {
            id: "notes",
            title: "Notes",
            presets: [
                { id: "note-mine", label: "My Notes", path: "/notes?scope=my_notes", icon: "fa-solid fa-note-sticky" },
                { id: "note-shared", label: "Shared with Me", path: "/notes?scope=shared_with_me", icon: "fa-solid fa-share-nodes" },
                { id: "note-arch", label: "Archived", path: "/notes?scope=archived", icon: "fa-solid fa-box-archive" },
            ],
            searchable: true,
            searchPlaceholder: "Search pinned notes...",
            sectionLabel: "Pinned Notes",
            emptyText: "No pinned notes yet",
            footerAction: canWriteNote
                ? { label: "Create New Note", path: "/notes?openCreate=true", icon: "fa-solid fa-plus" }
                : null,
            loadItems: async () =>
                fetchCached("notes", async () => {
                    const res = await getNotes({ scope: "my_notes" });
                    const list = res.data?.notes || [];
                    return list
                        .filter((n) => n.is_pinned)
                        .map((n) => ({
                            id: n.id,
                            label: n.title || "Untitled Note",
                            path: `/notes?noteId=${n.id}`,
                            starred: true,
                        }));
                }),
        },

        attendance: {
            id: "attendance",
            title: "Attendance",
            presets: [
                { id: "att-today", label: "Today & Clock-In", path: "/attendance?tab=today", icon: "fa-solid fa-user-clock" },
                { id: "att-cal", label: "History & Leaves", path: "/attendance?tab=calendar", icon: "fa-solid fa-calendar-days" },
                ...(isAdmin || hasPermission("attendance", "update")
                    ? [{ id: "att-admin", label: "Shift & Admin Panel", path: "/attendance?tab=admin", icon: "fa-solid fa-sliders" }]
                    : []),
            ],
        },

        timesheets: {
            id: "timesheets",
            title: "Timesheets",
            presets: [
                { id: "ts-weekly", label: "Weekly Log", path: "/timesheets?tab=weekly", icon: "fa-solid fa-business-time" },
                { id: "ts-app", label: "Approval Queue", path: "/timesheets?tab=approvals", icon: "fa-solid fa-clipboard-check" },
                { id: "ts-rep", label: "Time Reports", path: "/timesheets?tab=reports", icon: "fa-solid fa-chart-column" },
            ],
        },

        announcements: {
            id: "announcements",
            title: "Announcements",
            presets: [
                { id: "ann-all", label: "All Notices", path: "/announcements?tab=all", icon: "fa-solid fa-bullhorn" },
                { id: "ann-unack", label: "Unacknowledged", path: "/announcements?tab=unacknowledged", icon: "fa-solid fa-circle-exclamation text-amber-500", badge: unackAnnouncementsCount },
                { id: "ann-pin", label: "Pinned", path: "/announcements?tab=pinned", icon: "fa-solid fa-thumbtack" },
                { id: "ann-arch", label: "Archive", path: "/announcements?tab=archive", icon: "fa-solid fa-box-archive" },
            ],
        },

        polls: {
            id: "polls",
            title: "Polls & Surveys",
            presets: [
                { id: "poll-all", label: "All Polls & Surveys", path: "/polls?scope=all", icon: "fa-solid fa-square-poll-vertical" },
                { id: "poll-pending", label: "Pending My Vote", path: "/polls?scope=pending", icon: "fa-solid fa-clock text-teal-600", badge: pendingPollsCount },
                { id: "poll-mine", label: "Created by Me", path: "/polls?scope=my_created", icon: "fa-solid fa-user" },
                { id: "poll-closed", label: "Closed", path: "/polls?scope=closed", icon: "fa-solid fa-lock" },
            ],
        },

        reminders: {
            id: "reminders",
            title: "Reminders",
            presets: [
                { id: "rem-all", label: "All Reminders", path: "/reminders?tab=all", icon: "fa-solid fa-bell" },
                { id: "rem-over", label: "Overdue", path: "/reminders?tab=overdue", icon: "fa-solid fa-triangle-exclamation text-rose-500" },
                { id: "rem-today", label: "Due Today", path: "/reminders?tab=today", icon: "fa-solid fa-calendar-day" },
                { id: "rem-up", label: "Upcoming", path: "/reminders?tab=upcoming", icon: "fa-solid fa-calendar-plus" },
                { id: "rem-snz", label: "Snoozed", path: "/reminders?tab=snoozed", icon: "fa-solid fa-clock" },
            ],
        },
    };
}
