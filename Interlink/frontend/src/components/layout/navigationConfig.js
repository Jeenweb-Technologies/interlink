/**
 * Centralized navigation, search pages, quick actions, and launcher configuration
 * for the dual-rail Interlink shell (LeftRail, RightRail, AppsLauncherModal, SearchModal, TopBar).
 */

export const DEFAULT_LEFT_RAIL_IDS = ["home", "projects", "chat", "mail", "tickets"];
export const DEFAULT_DEV_LEFT_RAIL_IDS = ["dev-console", "dev-new-org"];

export function buildNavigationModel({
    isAdmin,
    isDeveloper,
    hasModule,
    hasPermission,
    unreadChatCount = 0,
    pendingApprovalsCount = 0,
    unackAnnouncementsCount = 0,
    pendingPollsCount = 0,
    sidebarPreferences = null,
}) {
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
    const canReadNotes = hasModule("notes") && (isAdmin || hasPermission("notes", "read"));
    const canReadKb = hasModule("knowledge_base") && (isAdmin || hasPermission("knowledge_base", "read"));
    const canReadDocuments = hasModule("documents") && (isAdmin || hasPermission("documents", "read"));
    const canReadDocAudit = hasModule("documents") && (isAdmin || hasPermission("document_audit", "read"));
    const canReadChat = hasModule("chat") && (isAdmin || hasPermission("chat", "read"));
    const canReadMail = hasModule("mail") && (isAdmin || hasPermission("mail", "read"));
    const canReadMeetings = hasModule("meetings") && (isAdmin || hasPermission("meetings", "read"));
    const canReadAttendance = hasModule("attendance") && (isAdmin || hasPermission("attendance", "read"));
    const canReadTimesheets = hasModule("timesheets") && (isAdmin || hasPermission("timesheets", "read"));
    const canReadPerformance = hasModule("performance") && (isAdmin || hasPermission("performance", "read"));
    const canReadPerfReviews = hasModule("performance") && (isAdmin || hasPermission("performance_reviews", "read"));
    const canReadPerfAdmin = hasModule("performance") && (isAdmin || hasPermission("performance_admin", "read"));
    const canReadPerfReports = hasModule("performance") && (isAdmin || hasPermission("performance_reports", "read"));
    const canReadExpenses = hasModule("expenses") && (isAdmin || hasPermission("expenses", "read"));
    const canReadExpenseApprovals = hasModule("expenses") && (isAdmin || hasPermission("expense_approvals", "read"));
    const canReadExpenseFinance = hasModule("expenses") && (isAdmin || hasPermission("expense_finance", "read"));
    const canReadExpenseSettings = hasModule("expenses") && (isAdmin || hasPermission("expense_settings", "read"));
    const canReadExpenseReports = hasModule("expenses") && (isAdmin || hasPermission("expense_reports", "read") || canReadExpenseFinance);
    const canReadCalendar = hasModule("calendar") && (isAdmin || hasPermission("calendar", "read"));
    const canReadReminders = hasModule("reminders") && (isAdmin || hasPermission("reminders", "read"));
    const canReadAnnouncements = hasModule("announcements") && (isAdmin || hasPermission("announcements", "read"));
    const canReadPolls = hasModule("polls") && (isAdmin || hasPermission("polls", "read"));
    const canReadWorkflows = hasModule("workflows") && (isAdmin || hasPermission("workflows", "read"));

    // ─── Core & Module Catalog (Customizable for Left Rail & Apps Launcher) ───
    const coreLeftRailCandidates = isDeveloper
        ? [
            {
                id: "dev-console",
                label: "Console",
                name: "Developer Console",
                fullTitle: "Developer Console",
                subtitle: "Tenant & platform governance",
                path: "/developer",
                icon: "fa-solid fa-laptop-code",
                accent: "text-purple-600 bg-purple-50",
                matchPaths: ["/developer", "/admin/developer"],
                match: (pathname, search) =>
                    (pathname === "/developer" || pathname === "/admin/developer") &&
                    !search.includes("createOrg=true"),
                visible: true,
            },
            {
                id: "dev-new-org",
                label: "New Org",
                name: "Create Client Org",
                fullTitle: "Create Client Organization",
                subtitle: "Provision tenant workspace",
                path: "/developer?createOrg=true",
                icon: "fa-solid fa-building-circle-plus",
                accent: "text-emerald-600 bg-emerald-50",
                matchPaths: ["/developer"],
                match: (_pathname, search) => search.includes("createOrg=true"),
                visible: true,
            },
        ]
        : [
            {
                id: "home",
                label: "Home",
                name: "Dashboard",
                fullTitle: "User Dashboard",
                subtitle: "Overview, search & my work",
                path: "/user/home",
                icon: "fa-solid fa-house",
                accent: "text-blue-600 bg-blue-50",
                matchPaths: ["/user/home"],
                match: (pathname) => pathname === "/user/home",
                visible: true,
            },
            {
                id: "projects",
                label: "Projects",
                name: "Projects",
                fullTitle: "Projects & Portfolio",
                subtitle: "Initiatives, milestones & Gantt",
                path: "/projects",
                icon: "fa-solid fa-diagram-project",
                accent: "text-indigo-600 bg-indigo-50",
                matchPaths: ["/projects"],
                match: (pathname) => pathname.startsWith("/projects"),
                visible: canReadProjects,
            },
            {
                id: "chat",
                label: "Chat",
                name: "Chat",
                fullTitle: "Chat & Communication",
                subtitle: "Direct & group channels",
                path: "/chat",
                icon: "fa-solid fa-comments",
                accent: "text-cyan-600 bg-cyan-50",
                matchPaths: ["/chat"],
                match: (pathname) => pathname.startsWith("/chat"),
                badge: unreadChatCount,
                visible: canReadChat,
            },
            {
                id: "mail",
                label: "Mail",
                name: "Business Email",
                fullTitle: "Business Email",
                subtitle: "Unified inbox & rules",
                path: "/mail",
                icon: "fa-solid fa-envelope",
                accent: "text-blue-600 bg-blue-50",
                matchPaths: ["/mail"],
                match: (pathname) => pathname.startsWith("/mail"),
                visible: canReadMail,
            },
            {
                id: "tickets",
                label: "Tickets",
                name: "Support Tickets",
                fullTitle: "Support Tickets",
                subtitle: "Helpdesk queues & SLAs",
                path: "/tickets",
                icon: "fa-solid fa-ticket",
                accent: "text-sky-600 bg-sky-50",
                matchPaths: ["/tickets"],
                match: (pathname) => pathname.startsWith("/tickets"),
                visible: canReadTickets,
            },
            {
                id: "tasks",
                label: "Tasks",
                name: "Tasks",
                fullTitle: "Task Management",
                subtitle: "Boards, list & timelines",
                path: "/tasks",
                icon: "fa-solid fa-list-check",
                accent: "text-emerald-600 bg-emerald-50",
                matchPaths: ["/tasks"],
                match: (pathname) => pathname.startsWith("/tasks"),
                visible: canReadTasks,
            },
        ].filter((item) => item.visible !== false);

    // ─── Secondary Modules inside the 3x3 Apps Launcher ─────────────────────────
    const secondaryModulesBase = isDeveloper
        ? []
        : [
            {
                id: "meetings",
                label: "Meetings",
                name: "Meetings",
                fullTitle: "Meetings & Video Chat",
                subtitle: "Video & whiteboard",
                path: "/meetings",
                icon: "fa-solid fa-video",
                accent: "text-teal-600 bg-teal-50",
                matchPaths: ["/meetings"],
                match: (pathname) => pathname.startsWith("/meetings"),
                visible: canReadMeetings,
            },
            {
                id: "notes",
                label: "Notes",
                name: "Notes",
                fullTitle: "Notes & Scratchpad",
                subtitle: "Personal & shared notes",
                path: "/notes",
                icon: "fa-solid fa-note-sticky",
                accent: "text-amber-600 bg-amber-50",
                matchPaths: ["/notes"],
                match: (pathname) => pathname.startsWith("/notes"),
                visible: canReadNotes,
            },
            {
                id: "knowledge",
                label: "Knowledge",
                name: "Knowledge Base",
                fullTitle: "Knowledge Base",
                subtitle: "Articles & guides",
                path: "/knowledge",
                icon: "fa-solid fa-book-open",
                accent: "text-sky-600 bg-sky-50",
                matchPaths: ["/knowledge"],
                match: (pathname) => pathname.startsWith("/knowledge"),
                visible: canReadKb,
            },
            {
                id: "documents",
                label: "Docs",
                name: "Documents",
                fullTitle: "Document Center",
                subtitle: "Enterprise vault",
                path: "/documents",
                icon: "fa-solid fa-folder-tree",
                accent: "text-blue-600 bg-blue-50",
                matchPaths: ["/documents"],
                match: (pathname) => pathname.startsWith("/documents"),
                visible: canReadDocuments,
            },
            {
                id: "calendar",
                label: "Calendar",
                name: "Calendar",
                fullTitle: "Calendar & Schedule",
                subtitle: "Schedule & events",
                path: "/calendar",
                icon: "fa-solid fa-calendar-days",
                accent: "text-indigo-600 bg-indigo-50",
                matchPaths: ["/calendar"],
                match: (pathname) => pathname.startsWith("/calendar"),
                visible: canReadCalendar,
            },
            {
                id: "reminders",
                label: "Reminders",
                name: "Reminders",
                fullTitle: "Reminder Center",
                subtitle: "Alerts & follow-ups",
                path: "/reminders",
                icon: "fa-solid fa-bell",
                accent: "text-rose-600 bg-rose-50",
                matchPaths: ["/reminders"],
                match: (pathname) => pathname.startsWith("/reminders"),
                visible: canReadReminders,
            },
            {
                id: "announcements",
                label: "Notices",
                name: "Announcements",
                fullTitle: "Announcements",
                subtitle: "Company updates",
                path: "/announcements",
                icon: "fa-solid fa-bullhorn",
                accent: "text-amber-600 bg-amber-50",
                matchPaths: ["/announcements"],
                match: (pathname) => pathname.startsWith("/announcements"),
                badge: unackAnnouncementsCount,
                visible: canReadAnnouncements,
            },
            {
                id: "polls",
                label: "Polls",
                name: "Polls & Surveys",
                fullTitle: "Polls & Surveys",
                subtitle: "Feedback & voting",
                path: "/polls",
                icon: "fa-solid fa-square-poll-vertical",
                accent: "text-teal-600 bg-teal-50",
                matchPaths: ["/polls"],
                match: (pathname) => pathname.startsWith("/polls"),
                badge: pendingPollsCount,
                visible: canReadPolls,
            },
            {
                id: "attendance",
                label: "Attend.",
                name: "Attendance",
                fullTitle: "Attendance & Shifts",
                subtitle: "Shifts & check-ins",
                path: "/attendance",
                icon: "fa-solid fa-user-clock",
                accent: "text-blue-600 bg-blue-50",
                matchPaths: ["/attendance"],
                match: (pathname) => pathname.startsWith("/attendance"),
                visible: canReadAttendance,
            },
            {
                id: "timesheets",
                label: "Time",
                name: "Timesheets",
                fullTitle: "Timesheets",
                subtitle: "Weekly time logs",
                path: "/timesheets",
                icon: "fa-solid fa-business-time",
                accent: "text-indigo-600 bg-indigo-50",
                matchPaths: ["/timesheets"],
                match: (pathname) => pathname.startsWith("/timesheets"),
                visible: canReadTimesheets,
            },
            {
                id: "performance",
                label: "Perf.",
                name: "Performance",
                fullTitle: "Performance",
                subtitle: "Goals, OKRs & reviews",
                path: canReadPerformance
                    ? "/performance"
                    : canReadPerfReviews
                        ? "/performance/manager-review"
                        : canReadPerfAdmin
                            ? "/performance/cycles"
                            : "/performance/reports",
                icon: "fa-solid fa-chart-line",
                accent: "text-sky-600 bg-sky-50",
                matchPaths: ["/performance"],
                match: (pathname) => pathname.startsWith("/performance"),
                visible: canReadPerformance || canReadPerfReviews || canReadPerfAdmin || canReadPerfReports,
            },
            {
                id: "expenses",
                label: "Expenses",
                name: "Expenses",
                fullTitle: "Expenses & Allowances",
                subtitle: "Claims & allowances",
                path: canReadExpenses
                    ? "/expenses"
                    : canReadExpenseApprovals
                        ? "/expenses/approvals"
                        : canReadExpenseFinance
                            ? "/expenses/finance"
                            : "/expenses/reports",
                icon: "fa-solid fa-receipt",
                accent: "text-emerald-600 bg-emerald-50",
                matchPaths: ["/expenses"],
                match: (pathname) => pathname.startsWith("/expenses"),
                visible: canReadExpenses || canReadExpenseApprovals || canReadExpenseFinance || canReadExpenseSettings || canReadExpenseReports,
            },
            {
                id: "approvals",
                label: "Approvals",
                name: "Approvals",
                fullTitle: "Approvals Inbox",
                subtitle: "Workflow inbox",
                path: "/workflows/inbox",
                icon: "fa-solid fa-clipboard-check",
                accent: "text-blue-600 bg-blue-50",
                matchPaths: ["/workflows"],
                match: (pathname) => pathname.startsWith("/workflows"),
                badge: pendingApprovalsCount,
                visible: canReadWorkflows,
            },
        ].filter((item) => item.visible);

    // ─── Masters (inside 3x3 Apps Launcher) ────────────────────────────────────
    const masterItems = isDeveloper
        ? []
        : [
            {
                id: "master-users",
                name: "User Master",
                subtitle: "Directory & approvals",
                path: "/admin/dashboard",
                matchPaths: ["/admin/dashboard", "/admin/users/"],
                icon: "fa-solid fa-users-gear",
                accent: "text-purple-600 bg-purple-50",
                visible: canReadUsers,
            },
            {
                id: "master-organization",
                name: "Organization Master",
                subtitle: "Logo, name & theme",
                path: "/admin/organization",
                matchPaths: ["/admin/organization"],
                icon: "fa-solid fa-palette",
                accent: "text-sky-600 bg-sky-50",
                visible: canReadOrgMaster,
            },
            {
                id: "master-company",
                name: "Company Master",
                subtitle: "Org entities",
                path: "/admin/companies",
                matchPaths: ["/admin/companies"],
                icon: "fa-solid fa-building",
                accent: "text-blue-600 bg-blue-50",
                visible: canReadCompany,
            },
            {
                id: "master-dept",
                name: "Department Master",
                subtitle: "Teams & org units",
                path: "/admin/departments",
                matchPaths: ["/admin/departments"],
                icon: "fa-solid fa-sitemap",
                accent: "text-indigo-600 bg-indigo-50",
                visible: canReadDepartment,
            },
            {
                id: "master-chat",
                name: "Chat Settings",
                subtitle: "Messaging governance",
                path: "/admin/chat-settings",
                matchPaths: ["/admin/chat-settings"],
                icon: "fa-solid fa-sliders",
                accent: "text-cyan-600 bg-cyan-50",
                visible: canReadChatSettings,
            },
            {
                id: "master-roles",
                name: "User Types Master",
                subtitle: "Roles & permissions",
                path: "/admin/user-types",
                matchPaths: ["/admin/user-types", "/admin/user-types/create"],
                icon: "fa-solid fa-user-shield",
                accent: "text-amber-600 bg-amber-50",
                visible: canReadRoles,
            },
            {
                id: "master-approval-rules",
                name: "Approval Rules",
                subtitle: "Workflow designer",
                path: "/workflows/designer",
                matchPaths: ["/workflows/designer", "/workflows/templates", "/workflows/reports"],
                icon: "fa-solid fa-code-branch",
                accent: "text-sky-600 bg-sky-50",
                visible: isAdmin && canReadWorkflows,
            },
        ].filter((item) => item.visible);

    // ─── Reports & Analytics (inside 3x3 Apps Launcher) ────────────────────────
    const canAccessWorkReport = canReadAnalytics && (
        canReadProjects || canReadTasks || canReadTickets || canReadDocuments || canReadDocAudit ||
        canReadAttendance || canReadTimesheets || canReadExpenses || canReadExpenseApprovals ||
        canReadExpenseFinance || canReadExpenseReports || canReadPerformance || canReadPerfReviews ||
        canReadPerfAdmin || canReadPerfReports
    );

    const reportItems = isDeveloper
        ? []
        : [
            {
                id: "rep-work",
                name: "Work Report",
                subtitle: "Cross-suite summary",
                path: "/reports/work",
                matchPaths: ["/reports/work", "/analytics"],
                icon: "fa-solid fa-briefcase",
                accent: "text-blue-600 bg-blue-50",
                visible: canAccessWorkReport,
            },
            {
                id: "rep-proj",
                name: "Project Report",
                subtitle: "Portfolio health",
                path: "/reports/projects",
                matchPaths: ["/reports/projects"],
                icon: "fa-solid fa-diagram-project",
                accent: "text-indigo-600 bg-indigo-50",
                visible: canReadAnalytics && canReadProjects,
            },
            {
                id: "rep-tasks",
                name: "Task Report",
                subtitle: "Velocity & overdue",
                path: "/reports/tasks",
                matchPaths: ["/reports/tasks"],
                icon: "fa-solid fa-list-check",
                accent: "text-emerald-600 bg-emerald-50",
                visible: canReadAnalytics && canReadTasks,
            },
            {
                id: "rep-tickets",
                name: "Ticket Report",
                subtitle: "SLA & resolution",
                path: "/reports/tickets",
                matchPaths: ["/reports/tickets"],
                icon: "fa-solid fa-ticket",
                accent: "text-blue-600 bg-blue-50",
                visible: canReadAnalytics && canReadTickets,
            },
            {
                id: "rep-docs",
                name: "Document Report",
                subtitle: "Vault & audit",
                path: "/reports/documents",
                matchPaths: ["/reports/documents"],
                icon: "fa-solid fa-folder-open",
                accent: "text-sky-600 bg-sky-50",
                visible: canReadAnalytics && (canReadDocuments || canReadDocAudit),
            },
            {
                id: "rep-time",
                name: "Time Report",
                subtitle: "Attendance & hours",
                path: "/reports/time",
                matchPaths: ["/reports/time"],
                icon: "fa-solid fa-clock",
                accent: "text-indigo-600 bg-indigo-50",
                visible: canReadAnalytics && (canReadAttendance || canReadTimesheets),
            },
            {
                id: "rep-exp",
                name: "Expense Report",
                subtitle: "Spend & payouts",
                path: "/reports/expenses",
                matchPaths: ["/reports/expenses"],
                icon: "fa-solid fa-receipt",
                accent: "text-emerald-600 bg-emerald-50",
                visible: canReadAnalytics && (canReadExpenses || canReadExpenseApprovals || canReadExpenseFinance || canReadExpenseReports),
            },
            {
                id: "rep-perf",
                name: "Performance Report",
                subtitle: "OKRs & reviews",
                path: "/reports/performance",
                matchPaths: ["/reports/performance"],
                icon: "fa-solid fa-chart-line",
                accent: "text-purple-600 bg-purple-50",
                visible: canReadAnalytics && (canReadPerformance || canReadPerfReviews || canReadPerfAdmin || canReadPerfReports),
            },
            {
                id: "rep-sched",
                name: "Scheduled Reports",
                subtitle: "Automated digests",
                path: "/reports/schedules",
                matchPaths: ["/reports/schedules", "/analytics/schedules"],
                icon: "fa-solid fa-calendar-check",
                accent: "text-teal-600 bg-teal-50",
                visible: canReadScheduledReports,
            },
            {
                id: "rep-activity",
                name: "Activity Report",
                subtitle: "User audit logs",
                path: "/admin/report",
                matchPaths: ["/admin/report"],
                icon: "fa-solid fa-clock-rotate-left",
                accent: "text-rose-600 bg-rose-50",
                visible: canViewReport,
            },
        ].filter((item) => item.visible);

    // ─── Right Rail Utility Icons (Tasks moved here + Notes, Announcements, Calendar, Reminders)
    const rightRailUtilities = isDeveloper
        ? []
        : [
            {
                id: "rr-tasks",
                moduleId: "tasks",
                title: "Task Management",
                path: "/tasks",
                icon: "fa-solid fa-list-check",
                activeColor: "text-emerald-300 bg-emerald-500/20 border-emerald-400/40",
                match: (pathname) => pathname.startsWith("/tasks"),
                visible: canReadTasks,
            },
            {
                id: "rr-notes",
                moduleId: "notes",
                title: "Notes & Scratchpad",
                path: "/notes",
                icon: "fa-solid fa-note-sticky",
                activeColor: "text-amber-300 bg-amber-500/20 border-amber-400/40",
                match: (pathname) => pathname.startsWith("/notes"),
                visible: canReadNotes,
            },
            {
                id: "rr-announcements",
                moduleId: "announcements",
                title: "Announcements",
                path: "/announcements",
                icon: "fa-solid fa-bullhorn",
                activeColor: "text-amber-300 bg-amber-500/20 border-amber-400/40",
                match: (pathname) => pathname.startsWith("/announcements"),
                badge: unackAnnouncementsCount,
                visible: canReadAnnouncements,
            },
            {
                id: "rr-calendar",
                moduleId: "calendar",
                title: "Calendar & Schedule",
                path: "/calendar",
                icon: "fa-solid fa-calendar-days",
                activeColor: "text-indigo-300 bg-indigo-500/20 border-indigo-400/40",
                match: (pathname) => pathname.startsWith("/calendar"),
                visible: canReadCalendar,
            },
            {
                id: "rr-reminders",
                moduleId: "reminders",
                title: "Reminder Center",
                path: "/reminders",
                icon: "fa-solid fa-clock",
                activeColor: "text-rose-300 bg-rose-500/20 border-rose-400/40",
                match: (pathname) => pathname.startsWith("/reminders"),
                visible: canReadReminders,
            },
        ].filter((item) => item.visible);

    // ─── Searchable Pages (for SearchModal) ─────────────────────────────────────
    const searchPages = isDeveloper
        ? [
            { id: "p-dev-console", title: "Developer Console", category: "Platform", path: "/developer", icon: "fa-solid fa-laptop-code text-purple-500", visible: true },
            { id: "p-dev-create-org", title: "Create Client Organization", category: "Platform", path: "/developer?createOrg=true", icon: "fa-solid fa-building-circle-plus text-emerald-500", visible: true },
            { id: "p-prof", title: "Account Profile", category: "Settings", path: "/profile", icon: "fa-regular fa-user text-slate-500", visible: true },
        ]
        : [
            { id: "p-dash", title: "User Dashboard", category: "Navigation", path: "/user/home", icon: "fa-solid fa-gauge-high text-blue-500", visible: true },
            { id: "p-proj", title: "Projects & Portfolio", category: "Navigation", path: "/projects", icon: "fa-solid fa-diagram-project text-indigo-500", visible: canReadProjects },
            { id: "p-task", title: "Task Management", category: "Navigation", path: "/tasks", icon: "fa-solid fa-list-check text-emerald-500", visible: canReadTasks },
            { id: "p-tickets", title: "Support Tickets & Queues", category: "Navigation", path: "/tickets", icon: "fa-solid fa-ticket text-blue-600", visible: canReadTickets },
            { id: "p-tickets-rep", title: "Ticket Reports", category: "Analytics", path: "/tickets/reports", icon: "fa-solid fa-chart-line text-indigo-600", visible: canReadTickets },
            { id: "p-tickets-set", title: "Ticket SLA & Routing Settings", category: "Masters", path: "/tickets/settings", icon: "fa-solid fa-sliders text-slate-600", visible: hasModule("tickets") && (isAdmin || hasPermission("tickets", "update")) },
            { id: "p-notes", title: "Notes & Scratchpad", category: "Navigation", path: "/notes", icon: "fa-solid fa-note-sticky text-amber-500", visible: canReadNotes },
            { id: "p-kb", title: "Knowledge Base", category: "Navigation", path: "/knowledge", icon: "fa-solid fa-book-open text-sky-600", visible: canReadKb },
            { id: "p-docs", title: "Document Center", category: "Navigation", path: "/documents", icon: "fa-solid fa-folder-tree text-blue-600", visible: canReadDocuments },
            { id: "p-docs-req", title: "Document Access Requests", category: "Navigation", path: "/documents/access-requests", icon: "fa-solid fa-key text-sky-600", visible: canReadDocuments },
            { id: "p-docs-app", title: "Document Approvals", category: "Navigation", path: "/documents/approvals", icon: "fa-solid fa-clipboard-check text-emerald-600", visible: canReadDocuments },
            { id: "p-docs-ret", title: "Retention & Legal Hold", category: "Navigation", path: "/documents/governance/retention", icon: "fa-solid fa-scale-balanced text-amber-600", visible: hasModule("documents") && (isAdmin || hasPermission("document_retention", "read")) },
            { id: "p-docs-audit", title: "Document Audit Center", category: "Analytics", path: "/documents/audit", icon: "fa-solid fa-clock-rotate-left text-indigo-600", visible: canReadDocAudit },
            { id: "p-docs-dlp", title: "DLP & Security Alerts", category: "Analytics", path: "/documents/security/dlp", icon: "fa-solid fa-shield-halved text-rose-600", visible: canReadDocAudit },
            { id: "p-docs-rep", title: "Document Reports", category: "Analytics", path: "/documents/reports", icon: "fa-solid fa-chart-column text-blue-600", visible: canReadDocAudit },
            { id: "p-chat", title: "Chat & Communication", category: "Navigation", path: "/chat", icon: "fa-solid fa-comments text-cyan-500", visible: canReadChat },
            { id: "p-mail", title: "Business Email (Unified Mailbox)", category: "Navigation", path: "/mail", icon: "fa-solid fa-envelope text-blue-500", visible: canReadMail },
            { id: "p-mail-compose", title: "Compose Email", category: "Navigation", path: "/mail/compose", icon: "fa-solid fa-pen-to-square text-sky-500", visible: hasModule("mail") && (isAdmin || hasPermission("mail", "write")) },
            { id: "p-mail-conn", title: "Mailbox Connections", category: "Navigation", path: "/mail/connections", icon: "fa-solid fa-plug text-emerald-500", visible: hasModule("mail") && (isAdmin || hasPermission("mail_connections", "read")) },
            { id: "p-mail-rules", title: "Email CC/BCC & Automation Rules", category: "Navigation", path: "/mail/rules", icon: "fa-solid fa-code-branch text-indigo-500", visible: canReadMail },
            { id: "p-mail-ar", title: "Auto-Reply Settings", category: "Navigation", path: "/mail/auto-reply", icon: "fa-solid fa-clock text-amber-500", visible: hasModule("mail") && (isAdmin || hasPermission("mail_connections", "read")) },
            { id: "p-mail-dir", title: "Company Mail Directory", category: "Navigation", path: "/mail/directory", icon: "fa-solid fa-address-book text-teal-500", visible: hasModule("mail") && (isAdmin || hasPermission("mail_directory", "read")) },
            { id: "p-mail-act", title: "Mailbox Activity & Sync Health", category: "Analytics", path: "/mail/activity", icon: "fa-solid fa-heart-pulse text-rose-500", visible: canReadMail },
            { id: "p-att", title: "Attendance & Shifts", category: "Navigation", path: "/attendance", icon: "fa-solid fa-user-clock text-blue-500", visible: canReadAttendance },
            { id: "p-time", title: "Timesheets", category: "Navigation", path: "/timesheets", icon: "fa-solid fa-business-time text-indigo-500", visible: canReadTimesheets },
            { id: "p-perf", title: "Performance Dashboard", category: "Performance", path: "/performance", icon: "fa-solid fa-chart-line text-blue-600", visible: canReadPerformance },
            { id: "p-perf-goals", title: "Goals & OKRs", category: "Performance", path: "/performance/goals", icon: "fa-solid fa-bullseye text-emerald-600", visible: canReadPerformance },
            { id: "p-perf-kpis", title: "KPI Library", category: "Performance", path: "/performance/kpis", icon: "fa-solid fa-gauge-high text-sky-600", visible: canReadPerformance },
            { id: "p-perf-cycles", title: "Review Cycle Setup", category: "Performance", path: "/performance/cycles", icon: "fa-solid fa-calendar-check text-indigo-600", visible: canReadPerfAdmin },
            { id: "p-perf-self", title: "Self-Assessment", category: "Performance", path: "/performance/self-assessment", icon: "fa-solid fa-user-check text-blue-500", visible: canReadPerformance },
            { id: "p-perf-mgr", title: "Manager Review", category: "Performance", path: "/performance/manager-review", icon: "fa-solid fa-clipboard-check text-purple-600", visible: canReadPerfReviews },
            { id: "p-perf-fb", title: "Peer Feedback", category: "Performance", path: "/performance/feedback", icon: "fa-solid fa-comments text-teal-600", visible: canReadPerformance },
            { id: "p-perf-skills", title: "Skills Profile", category: "Performance", path: "/performance/skills", icon: "fa-solid fa-award text-amber-500", visible: canReadPerformance },
            { id: "p-perf-idp", title: "Development Plan", category: "Performance", path: "/performance/development-plan", icon: "fa-solid fa-graduation-cap text-indigo-500", visible: canReadPerformance },
            { id: "p-perf-rep", title: "Performance Reports", category: "Analytics", path: "/performance/reports", icon: "fa-solid fa-chart-column text-blue-600", visible: canReadPerfReports },
            { id: "p-exp", title: "My Expenses", category: "Finance & Expenses", path: "/expenses", icon: "fa-solid fa-receipt text-blue-600", visible: canReadExpenses },
            { id: "p-exp-new", title: "New Expense Claim", category: "Finance & Expenses", path: "/expenses/new", icon: "fa-solid fa-file-invoice-dollar text-emerald-600", visible: hasModule("expenses") && (isAdmin || hasPermission("expenses", "write")) },
            { id: "p-exp-app", title: "Expense Approval Queue", category: "Finance & Expenses", path: "/expenses/approvals", icon: "fa-solid fa-stamp text-indigo-600", visible: canReadExpenseApprovals },
            { id: "p-exp-fin", title: "Finance Expense Review", category: "Finance & Expenses", path: "/expenses/finance", icon: "fa-solid fa-scale-balanced text-purple-600", visible: canReadExpenseFinance },
            { id: "p-exp-reimb", title: "Reimbursement Status", category: "Finance & Expenses", path: "/expenses/reimbursements", icon: "fa-solid fa-money-check-dollar text-teal-600", visible: canReadExpenses },
            { id: "p-exp-set", title: "Allowance Settings", category: "Finance & Expenses", path: "/expenses/settings", icon: "fa-solid fa-sliders text-slate-600", visible: canReadExpenseSettings },
            { id: "p-exp-rep", title: "Expense Reports", category: "Analytics", path: "/expenses/reports", icon: "fa-solid fa-chart-pie text-blue-600", visible: canReadExpenseReports },
            { id: "p-wf", title: "Approvals Inbox", category: "Navigation", path: "/workflows/inbox", icon: "fa-solid fa-clipboard-check text-blue-600", visible: canReadWorkflows },
            { id: "p-meetings", title: "Meetings & Whiteboard", category: "Navigation", path: "/meetings", icon: "fa-solid fa-video text-teal-500", visible: canReadMeetings },
            { id: "p-cal", title: "Calendar & Schedule", category: "Navigation", path: "/calendar", icon: "fa-solid fa-calendar-days text-indigo-500", visible: hasModule("calendar") },
            { id: "p-rem", title: "Reminder Center", category: "Navigation", path: "/reminders", icon: "fa-solid fa-bell text-rose-500", visible: hasModule("reminders") },
            { id: "p-ann", title: "Announcements", category: "Navigation", path: "/announcements", icon: "fa-solid fa-bullhorn text-amber-500", visible: hasModule("announcements") },
            { id: "p-polls", title: "Polls & Surveys", category: "Navigation", path: "/polls", icon: "fa-solid fa-square-poll-vertical text-teal-500", visible: hasModule("polls") },
            { id: "p-org", title: "Organization Master", category: "Masters", path: "/admin/organization", icon: "fa-solid fa-palette text-sky-500", visible: canReadOrgMaster },
            { id: "p-comp", title: "Company Master", category: "Masters", path: "/admin/companies", icon: "fa-solid fa-building text-blue-500", visible: canReadCompany },
            { id: "p-dept", title: "Department Master", category: "Masters", path: "/admin/departments", icon: "fa-solid fa-sitemap text-indigo-500", visible: canReadDepartment },
            { id: "p-chatsettings", title: "Chat Settings Master", category: "Masters", path: "/admin/chat-settings", icon: "fa-solid fa-sliders text-cyan-500", visible: canReadChatSettings },
            { id: "p-users", title: "User Master Directory", category: "Masters", path: "/admin/dashboard", icon: "fa-solid fa-users-gear text-purple-500", visible: canReadUsers },
            { id: "p-ucreate", title: "Create New User", category: "Masters", path: "/admin/users/create", icon: "fa-solid fa-user-plus text-sky-500", visible: isAdmin || hasPermission("user_master", "write") },
            { id: "p-utypes", title: "User Types Master", category: "Masters", path: "/admin/user-types", icon: "fa-solid fa-user-shield text-amber-500", visible: canReadRoles },
            { id: "p-report", title: "Activity Report", category: "Analytics", path: "/admin/report", icon: "fa-solid fa-clock-rotate-left text-rose-500", visible: canViewReport },
            { id: "p-work-rep", title: "Work & Analytics Reports", category: "Analytics", path: "/reports/work", icon: "fa-solid fa-briefcase text-blue-600", visible: canAccessWorkReport },
            { id: "p-prof", title: "Account Profile", category: "Settings", path: "/profile", icon: "fa-regular fa-user text-slate-500", visible: true },
        ].filter((p) => p.visible);

    // ─── Quick Actions (for + button & SearchModal) ────────────────────────────
    const quickActions = isDeveloper
        ? [
            { id: "qa-dev-org", title: "Create Client Organization", subtitle: "Provision tenant workspace & admin", path: "/developer?createOrg=true", icon: "fa-solid fa-building-circle-plus text-purple-600", visible: true },
        ]
        : [
            { id: "qa-task", title: "Create New Task", subtitle: "Open task drawer", path: "/tasks?openCreate=true", icon: "fa-solid fa-plus-circle text-blue-500", visible: hasModule("tasks") && (isAdmin || hasPermission("tasks", "write")) },
            { id: "qa-expense", title: "Submit Expense Claim", subtitle: "Attach receipts & claim reimbursement", path: "/expenses/new", icon: "fa-solid fa-receipt text-emerald-600", visible: hasModule("expenses") && (isAdmin || hasPermission("expenses", "write")) },
            { id: "qa-ticket", title: "Raise Support Ticket", subtitle: "Open ticket creation form", path: "/tickets/new", icon: "fa-solid fa-ticket text-blue-600", visible: hasModule("tickets") && (isAdmin || hasPermission("tickets", "write")) },
            { id: "qa-proj", title: "Create New Project", subtitle: "Open project creation modal", path: "/projects?openCreate=true", icon: "fa-solid fa-folder-plus text-sky-500", visible: hasModule("projects") && (isAdmin || hasPermission("projects", "write")) },
            { id: "qa-note", title: "Create New Note", subtitle: "Open note editor", path: "/notes", icon: "fa-solid fa-file-circle-plus text-amber-500", visible: hasModule("notes") && (isAdmin || hasPermission("notes", "write")) },
            { id: "qa-event", title: "Schedule Event", subtitle: "Open calendar event editor", path: "/calendar", icon: "fa-solid fa-calendar-plus text-indigo-500", visible: hasModule("calendar") },
            { id: "qa-rem", title: "Set Reminder", subtitle: "Open reminder center", path: "/reminders", icon: "fa-solid fa-bell text-rose-500", visible: hasModule("reminders") },
        ].filter((a) => a.visible);

    // ─── Resolve Left Rail Items & Customizable Catalog ────────────────────────
    const normalizeCatalogItem = (item, groupLabel) => ({
        ...item,
        label: item.label || item.name,
        fullTitle: item.fullTitle || item.name,
        groupLabel,
        match:
            item.match ||
            ((pathname) =>
                (item.matchPaths || [item.path]).some((p) =>
                    p.endsWith("/")
                        ? pathname.startsWith(p)
                        : pathname === p || pathname.startsWith(`${p}/`)
                )),
    });

    const customizableModules = [
        ...coreLeftRailCandidates.map((item) => normalizeCatalogItem(item, isDeveloper ? "Platform" : "Workspace")),
        ...secondaryModulesBase.map((item) => normalizeCatalogItem(item, "Modules")),
        ...masterItems.map((item) => normalizeCatalogItem(item, "Masters")),
        ...reportItems.map((item) => normalizeCatalogItem(item, "Reports")),
    ];

    const catalogById = new Map(customizableModules.map((item) => [item.id, item]));
    const defaultLeftRailIds = (isDeveloper ? DEFAULT_DEV_LEFT_RAIL_IDS : DEFAULT_LEFT_RAIL_IDS).filter((id) =>
        catalogById.has(id)
    );

    const hasSavedLeftRail = Array.isArray(sidebarPreferences?.leftRailModules);
    const activeLeftRailIds = hasSavedLeftRail
        ? sidebarPreferences.leftRailModules.filter((id) => catalogById.has(id))
        : defaultLeftRailIds;

    const primaryModules = activeLeftRailIds.map((id) => catalogById.get(id)).filter(Boolean);
    const activeLeftRailSet = new Set(activeLeftRailIds);

    // Ensure any core/secondary module not currently in LeftRail stays reachable in Apps Grid
    const secondaryModules = isDeveloper
        ? []
        : [
            ...coreLeftRailCandidates.filter((item) => !activeLeftRailSet.has(item.id)),
            ...secondaryModulesBase,
        ];

    const hasAppsMenu =
        secondaryModules.length > 0 ||
        masterItems.length > 0 ||
        reportItems.length > 0 ||
        customizableModules.length > 0;

    return {
        primaryModules,
        secondaryModules,
        masterItems,
        reportItems,
        customizableModules,
        defaultLeftRailIds,
        activeLeftRailIds,
        rightRailUtilities,
        searchPages,
        quickActions,
        hasAppsMenu,
        canReadChat,
    };
}

export function getPageTitle(path) {
    if (path === "/user/home") return { title: "User Dashboard", category: "Overview" };
    if (path.startsWith("/mail/compose")) return { title: "Compose Email", category: "Business Email" };
    if (path.startsWith("/mail/connections")) return { title: "Mailbox Connections", category: "Business Email" };
    if (path.startsWith("/mail/rules")) return { title: "Email Automation Rules", category: "Business Email" };
    if (path.startsWith("/mail/auto-reply")) return { title: "Auto-Reply Settings", category: "Business Email" };
    if (path.startsWith("/mail/directory")) return { title: "Company Mail Directory", category: "Business Email" };
    if (path.startsWith("/mail/activity")) return { title: "Mailbox Activity & Sync Health", category: "Business Email" };
    if (path.startsWith("/mail/messages")) return { title: "Message Detail", category: "Business Email" };
    if (path.startsWith("/mail")) return { title: "Unified Mailbox", category: "Business Email" };
    if (path.startsWith("/chat")) return { title: "Chat & Communication", category: "Collaboration" };
    if (path.startsWith("/meetings/history")) return { title: "Meeting Summary", category: "Collaboration" };
    if (path.startsWith("/meetings")) return { title: "Meetings & Video Chat", category: "Collaboration" };
    if (path.startsWith("/projects")) return { title: "Projects & Portfolio", category: "Governance" };
    if (path.startsWith("/tasks")) return { title: "Task Management", category: "Productivity" };
    if (path.startsWith("/knowledge/editor")) return { title: "Article Editor", category: "Knowledge Base" };
    if (path.startsWith("/knowledge/reviews")) return { title: "Knowledge Review Queue", category: "Knowledge Base" };
    if (path.startsWith("/knowledge/articles")) return { title: "Knowledge Article", category: "Knowledge Base" };
    if (path.startsWith("/knowledge")) return { title: "Knowledge Base", category: "Knowledge Base" };
    if (path.startsWith("/attendance")) return { title: "Attendance & Shifts", category: "Operations & HR" };
    if (path.startsWith("/timesheets")) return { title: "Timesheets", category: "Operations & HR" };
    if (path.startsWith("/reports/schedules") || path.startsWith("/analytics/schedules")) return { title: "Scheduled Reports", category: "Analytics" };
    if (path.startsWith("/reports") || path.startsWith("/analytics")) return { title: "Reporting & Analytics", category: "Analytics" };
    if (path.startsWith("/tickets/new")) return { title: "Create Ticket", category: "Support Desk" };
    if (path.startsWith("/tickets/settings")) return { title: "Ticket Assignment & SLA Settings", category: "Support Desk" };
    if (path.startsWith("/tickets/reports")) return { title: "Ticket Reports", category: "Support Desk" };
    if (path.startsWith("/tickets/")) return { title: "Ticket Detail", category: "Support Desk" };
    if (path.startsWith("/tickets")) return { title: "Ticket Inbox & Queues", category: "Support Desk" };
    if (path.startsWith("/expenses/new") || path.endsWith("/edit")) return { title: "Expense Claim Builder", category: "Expenses & Finance" };
    if (path.startsWith("/expenses/approvals")) return { title: "Expense Approval Queue", category: "Expenses & Finance" };
    if (path.startsWith("/expenses/finance")) return { title: "Finance Expense Review", category: "Expenses & Finance" };
    if (path.startsWith("/expenses/reimbursements")) return { title: "Reimbursement Status", category: "Expenses & Finance" };
    if (path.startsWith("/expenses/settings")) return { title: "Allowance Settings", category: "Expenses & Finance" };
    if (path.startsWith("/expenses/reports")) return { title: "Expense Reports", category: "Expenses & Finance" };
    if (path.startsWith("/expenses/")) return { title: "Claim & Receipt Viewer", category: "Expenses & Finance" };
    if (path.startsWith("/expenses")) return { title: "My Expenses", category: "Expenses & Finance" };
    if (path.startsWith("/workflows/templates")) return { title: "Approval Templates", category: "Approvals" };
    if (path.startsWith("/workflows/designer")) return { title: "Approval Rule Builder", category: "Approvals" };
    if (path.startsWith("/workflows/delegations")) return { title: "Out-of-Office Backup", category: "Approvals" };
    if (path.startsWith("/workflows/reports")) return { title: "Approval History & Reports", category: "Approvals" };
    if (path.startsWith("/workflows/requests")) return { title: "Request Details", category: "Approvals" };
    if (path.startsWith("/workflows")) return { title: "Approvals", category: "Approvals" };
    if (path.startsWith("/announcements")) return { title: "Announcements", category: "Engagement" };
    if (path.startsWith("/polls")) return { title: "Polls & Surveys", category: "Engagement" };
    if (path.startsWith("/calendar")) return { title: "Calendar & Schedule", category: "Engagement" };
    if (path.startsWith("/reminders")) return { title: "Reminder Center", category: "Engagement" };
    if (path.startsWith("/performance/goals")) return { title: "Goals & OKRs", category: "Performance" };
    if (path.startsWith("/performance/kpis")) return { title: "KPI Library", category: "Performance" };
    if (path.startsWith("/performance/cycles")) return { title: "Review Cycle Setup", category: "Performance" };
    if (path.startsWith("/performance/self-assessment")) return { title: "Self-Assessment", category: "Performance" };
    if (path.startsWith("/performance/manager-review")) return { title: "Manager Review", category: "Performance" };
    if (path.startsWith("/performance/feedback")) return { title: "Peer Feedback", category: "Performance" };
    if (path.startsWith("/performance/skills")) return { title: "Skills Profile", category: "Performance" };
    if (path.startsWith("/performance/development-plan")) return { title: "Development Plan", category: "Performance" };
    if (path.startsWith("/performance/reports")) return { title: "Performance Reports", category: "Performance" };
    if (path.startsWith("/performance")) return { title: "Performance Dashboard", category: "Performance" };
    if (path.startsWith("/notes")) return { title: "Notes & Scratchpad", category: "Productivity" };
    if (path.startsWith("/documents/access-requests")) return { title: "Sharing & Access Requests", category: "Documents" };
    if (path.startsWith("/documents/approvals")) return { title: "Document Approvals", category: "Documents" };
    if (path.startsWith("/documents/governance/retention")) return { title: "Retention & Legal Hold", category: "Documents" };
    if (path.startsWith("/documents/settings/classifications")) return { title: "Classification Policies", category: "Documents" };
    if (path.startsWith("/documents/settings/watermark")) return { title: "Watermark Settings", category: "Documents" };
    if (path.startsWith("/documents/audit")) return { title: "Document Audit Center", category: "Documents" };
    if (path.startsWith("/documents/security/dlp")) return { title: "DLP & Security Alerts", category: "Documents" };
    if (path.startsWith("/documents/reports")) return { title: "Document Reports", category: "Documents" };
    if (path.startsWith("/documents")) return { title: "Enterprise Document Center", category: "Documents" };
    if (path === "/admin/dashboard") return { title: "User Master", category: "Masters" };
    if (path === "/admin/organization") return { title: "Organization Master", category: "Masters" };
    if (path === "/admin/companies") return { title: "Company Master", category: "Masters" };
    if (path === "/admin/departments") return { title: "Department Master", category: "Masters" };
    if (path === "/admin/chat-settings") return { title: "Chat Settings Master", category: "Masters" };
    if (path === "/admin/users/create") return { title: "Create User", category: "Masters" };
    if (path.startsWith("/admin/users/") && path.endsWith("/edit")) return { title: "Edit User", category: "Masters" };
    if (path === "/admin/user-types") return { title: "User Types Master", category: "Masters" };
    if (path === "/admin/user-types/create") return { title: "Create User Type", category: "Masters" };
    if (path === "/admin/report") return { title: "Activity Report", category: "Analytics" };
    if (path === "/profile") return { title: "Account Profile", category: "Settings" };
    if (path === "/developer" || path === "/admin/developer") return { title: "Developer Console", category: "Platform" };
    return { title: "Interlink Suite", category: "Portal" };
}

/**
 * Generates hierarchical breadcrumb items for the current route.
 * Each item has { label, path? } where omitting `path` marks the current active crumb.
 */
export function getBreadcrumbs(path = "/", search = "", isDeveloper = false) {
    const homeLabel = isDeveloper ? "Console" : "Home";
    const homePath = isDeveloper ? "/developer" : "/user/home";

    if (path === "/user/home") {
        return [{ label: "Home", path: "/user/home" }, { label: "Dashboard" }];
    }

    if (path === "/developer" || path === "/admin/developer") {
        if (search && search.includes("createOrg=true")) {
            return [
                { label: "Console", path: "/developer" },
                { label: "Create Client Organization" },
            ];
        }
        return [{ label: "Console", path: "/developer" }, { label: "Developer Panel" }];
    }

    if (path === "/profile") {
        return [{ label: homeLabel, path: homePath }, { label: "Account Profile" }];
    }

    // Business Email
    if (path.startsWith("/mail")) {
        const root = { label: "Business Email", path: "/mail" };
        if (path === "/mail") return [{ label: homeLabel, path: homePath }, { label: "Unified Mailbox" }];
        if (path.startsWith("/mail/compose")) return [{ label: homeLabel, path: homePath }, root, { label: "Compose Email" }];
        if (path.startsWith("/mail/connections")) return [{ label: homeLabel, path: homePath }, root, { label: "Mailbox Connections" }];
        if (path.startsWith("/mail/rules")) return [{ label: homeLabel, path: homePath }, root, { label: "Automation Rules" }];
        if (path.startsWith("/mail/auto-reply")) return [{ label: homeLabel, path: homePath }, root, { label: "Auto-Reply Settings" }];
        if (path.startsWith("/mail/directory")) return [{ label: homeLabel, path: homePath }, root, { label: "Company Directory" }];
        if (path.startsWith("/mail/activity")) return [{ label: homeLabel, path: homePath }, root, { label: "Sync Health" }];
        if (path.startsWith("/mail/messages")) return [{ label: homeLabel, path: homePath }, root, { label: "Message Detail" }];
        return [{ label: homeLabel, path: homePath }, { label: "Business Email" }];
    }

    // Chat & Meetings
    if (path.startsWith("/chat")) {
        return [{ label: homeLabel, path: homePath }, { label: "Chat & Communication" }];
    }
    if (path.startsWith("/meetings")) {
        if (path.startsWith("/meetings/history")) {
            return [{ label: homeLabel, path: homePath }, { label: "Meetings", path: "/meetings" }, { label: "Meeting Summary" }];
        }
        return [{ label: homeLabel, path: homePath }, { label: "Meetings & Whiteboard" }];
    }

    // Projects & Tasks
    if (path.startsWith("/projects")) {
        if (path === "/projects") return [{ label: homeLabel, path: homePath }, { label: "Projects & Portfolio" }];
        return [{ label: homeLabel, path: homePath }, { label: "Projects", path: "/projects" }, { label: "Project Workspace" }];
    }
    if (path.startsWith("/tasks")) {
        return [{ label: homeLabel, path: homePath }, { label: "Task Management" }];
    }

    // Tickets
    if (path.startsWith("/tickets")) {
        const root = { label: "Support Tickets", path: "/tickets" };
        if (path === "/tickets") return [{ label: homeLabel, path: homePath }, { label: "Support Tickets" }];
        if (path.startsWith("/tickets/new")) return [{ label: homeLabel, path: homePath }, root, { label: "Create Ticket" }];
        if (path.startsWith("/tickets/settings")) return [{ label: homeLabel, path: homePath }, root, { label: "SLA & Routing Settings" }];
        if (path.startsWith("/tickets/reports")) return [{ label: homeLabel, path: homePath }, root, { label: "Ticket Reports" }];
        return [{ label: homeLabel, path: homePath }, root, { label: "Ticket Detail" }];
    }

    // Knowledge Base
    if (path.startsWith("/knowledge")) {
        const root = { label: "Knowledge Base", path: "/knowledge" };
        if (path === "/knowledge") return [{ label: homeLabel, path: homePath }, { label: "Knowledge Base" }];
        if (path.startsWith("/knowledge/browse") || path.startsWith("/knowledge/categories")) {
            return [{ label: homeLabel, path: homePath }, root, { label: "Browse Articles" }];
        }
        if (path.startsWith("/knowledge/reviews")) return [{ label: homeLabel, path: homePath }, root, { label: "Review Queue" }];
        if (path.startsWith("/knowledge/editor")) return [{ label: homeLabel, path: homePath }, root, { label: "Article Editor" }];
        if (path.startsWith("/knowledge/articles")) return [{ label: homeLabel, path: homePath }, root, { label: "Article" }];
        return [{ label: homeLabel, path: homePath }, { label: "Knowledge Base" }];
    }

    // Documents
    if (path.startsWith("/documents")) {
        const root = { label: "Document Center", path: "/documents" };
        if (path === "/documents") return [{ label: homeLabel, path: homePath }, { label: "Document Center" }];
        if (path.startsWith("/documents/access-requests")) return [{ label: homeLabel, path: homePath }, root, { label: "Access Requests" }];
        if (path.startsWith("/documents/approvals")) return [{ label: homeLabel, path: homePath }, root, { label: "Document Approvals" }];
        if (path.startsWith("/documents/governance/retention")) return [{ label: homeLabel, path: homePath }, root, { label: "Retention & Legal Hold" }];
        if (path.startsWith("/documents/settings/classifications")) return [{ label: homeLabel, path: homePath }, root, { label: "Classification Policies" }];
        if (path.startsWith("/documents/settings/watermark")) return [{ label: homeLabel, path: homePath }, root, { label: "Watermark Settings" }];
        if (path.startsWith("/documents/audit")) return [{ label: homeLabel, path: homePath }, root, { label: "Audit Center" }];
        if (path.startsWith("/documents/security/dlp")) return [{ label: homeLabel, path: homePath }, root, { label: "DLP & Security Alerts" }];
        if (path.startsWith("/documents/reports")) return [{ label: homeLabel, path: homePath }, root, { label: "Document Reports" }];
        if (path.endsWith("/view")) return [{ label: homeLabel, path: homePath }, root, { label: "Secure Viewer" }];
        return [{ label: homeLabel, path: homePath }, root, { label: "Document Detail" }];
    }

    // Expenses
    if (path.startsWith("/expenses")) {
        const root = { label: "Expenses", path: "/expenses" };
        if (path === "/expenses") return [{ label: homeLabel, path: homePath }, { label: "My Expenses" }];
        if (path.startsWith("/expenses/new")) return [{ label: homeLabel, path: homePath }, root, { label: "New Expense Claim" }];
        if (path.endsWith("/edit")) return [{ label: homeLabel, path: homePath }, root, { label: "Edit Expense Claim" }];
        if (path.startsWith("/expenses/approvals")) return [{ label: homeLabel, path: homePath }, root, { label: "Approval Queue" }];
        if (path.startsWith("/expenses/finance")) return [{ label: homeLabel, path: homePath }, root, { label: "Finance Review" }];
        if (path.startsWith("/expenses/reimbursements")) return [{ label: homeLabel, path: homePath }, root, { label: "Reimbursement Status" }];
        if (path.startsWith("/expenses/settings")) return [{ label: homeLabel, path: homePath }, root, { label: "Allowance Settings" }];
        if (path.startsWith("/expenses/reports")) return [{ label: homeLabel, path: homePath }, root, { label: "Expense Reports" }];
        return [{ label: homeLabel, path: homePath }, root, { label: "Claim Detail" }];
    }

    // Performance
    if (path.startsWith("/performance")) {
        const root = { label: "Performance", path: "/performance" };
        if (path === "/performance") return [{ label: homeLabel, path: homePath }, { label: "Performance Dashboard" }];
        if (path.startsWith("/performance/goals")) return [{ label: homeLabel, path: homePath }, root, { label: "Goals & OKRs" }];
        if (path.startsWith("/performance/kpis")) return [{ label: homeLabel, path: homePath }, root, { label: "KPI Library" }];
        if (path.startsWith("/performance/cycles")) return [{ label: homeLabel, path: homePath }, root, { label: "Review Cycle Setup" }];
        if (path.startsWith("/performance/self-assessment")) return [{ label: homeLabel, path: homePath }, root, { label: "Self-Assessment" }];
        if (path.startsWith("/performance/manager-review")) return [{ label: homeLabel, path: homePath }, root, { label: "Manager Review" }];
        if (path.startsWith("/performance/feedback")) return [{ label: homeLabel, path: homePath }, root, { label: "Peer Feedback" }];
        if (path.startsWith("/performance/skills")) return [{ label: homeLabel, path: homePath }, root, { label: "Skills Profile" }];
        if (path.startsWith("/performance/development-plan")) return [{ label: homeLabel, path: homePath }, root, { label: "Development Plan" }];
        if (path.startsWith("/performance/reports")) return [{ label: homeLabel, path: homePath }, root, { label: "Performance Reports" }];
        return [{ label: homeLabel, path: homePath }, { label: "Performance" }];
    }

    // Workflows / Approvals
    if (path.startsWith("/workflows")) {
        const root = { label: "Approvals", path: "/workflows/inbox" };
        if (path.startsWith("/workflows/inbox")) return [{ label: homeLabel, path: homePath }, { label: "Approvals Inbox" }];
        if (path.startsWith("/workflows/templates")) return [{ label: homeLabel, path: homePath }, root, { label: "Approval Templates" }];
        if (path.startsWith("/workflows/designer")) return [{ label: homeLabel, path: homePath }, root, { label: "Rule Builder" }];
        if (path.startsWith("/workflows/delegations")) return [{ label: homeLabel, path: homePath }, root, { label: "Out-of-Office Backup" }];
        if (path.startsWith("/workflows/reports")) return [{ label: homeLabel, path: homePath }, root, { label: "History & Reports" }];
        if (path.startsWith("/workflows/requests")) return [{ label: homeLabel, path: homePath }, root, { label: "Request Details" }];
        return [{ label: homeLabel, path: homePath }, { label: "Approvals" }];
    }

    // Analytics & Reports
    if (path.startsWith("/reports") || path.startsWith("/analytics")) {
        const root = { label: "Reports", path: "/reports/work" };
        if (path === "/reports/work" || path === "/analytics") return [{ label: homeLabel, path: homePath }, { label: "Work Report" }];
        if (path.startsWith("/reports/projects")) return [{ label: homeLabel, path: homePath }, root, { label: "Project Report" }];
        if (path.startsWith("/reports/tasks")) return [{ label: homeLabel, path: homePath }, root, { label: "Task Report" }];
        if (path.startsWith("/reports/tickets")) return [{ label: homeLabel, path: homePath }, root, { label: "Ticket Report" }];
        if (path.startsWith("/reports/documents")) return [{ label: homeLabel, path: homePath }, root, { label: "Document Report" }];
        if (path.startsWith("/reports/time")) return [{ label: homeLabel, path: homePath }, root, { label: "Time Report" }];
        if (path.startsWith("/reports/expenses")) return [{ label: homeLabel, path: homePath }, root, { label: "Expense Report" }];
        if (path.startsWith("/reports/performance")) return [{ label: homeLabel, path: homePath }, root, { label: "Performance Report" }];
        if (path.startsWith("/reports/schedules") || path.startsWith("/analytics/schedules")) {
            return [{ label: homeLabel, path: homePath }, root, { label: "Scheduled Reports" }];
        }
        return [{ label: homeLabel, path: homePath }, { label: "Reporting & Analytics" }];
    }

    // Polls
    if (path.startsWith("/polls")) {
        const root = { label: "Polls & Surveys", path: "/polls" };
        if (path === "/polls") return [{ label: homeLabel, path: homePath }, { label: "Polls & Surveys" }];
        if (path.startsWith("/polls/create")) return [{ label: homeLabel, path: homePath }, root, { label: "Create Poll" }];
        if (path.startsWith("/polls/edit")) return [{ label: homeLabel, path: homePath }, root, { label: "Edit Poll" }];
        return [{ label: homeLabel, path: homePath }, { label: "Polls & Surveys" }];
    }

    // Engagement & HR
    if (path.startsWith("/attendance")) return [{ label: homeLabel, path: homePath }, { label: "Attendance & Shifts" }];
    if (path.startsWith("/timesheets")) return [{ label: homeLabel, path: homePath }, { label: "Timesheets" }];
    if (path.startsWith("/notes")) return [{ label: homeLabel, path: homePath }, { label: "Notes & Scratchpad" }];
    if (path.startsWith("/announcements")) return [{ label: homeLabel, path: homePath }, { label: "Announcements" }];
    if (path.startsWith("/calendar")) return [{ label: homeLabel, path: homePath }, { label: "Calendar & Schedule" }];
    if (path.startsWith("/reminders")) return [{ label: homeLabel, path: homePath }, { label: "Reminder Center" }];

    // Masters / Admin
    if (path === "/admin/dashboard") return [{ label: homeLabel, path: homePath }, { label: "User Master" }];
    if (path === "/admin/users/create") {
        return [{ label: homeLabel, path: homePath }, { label: "User Master", path: "/admin/dashboard" }, { label: "Create User" }];
    }
    if (path.startsWith("/admin/users/") && path.endsWith("/edit")) {
        return [{ label: homeLabel, path: homePath }, { label: "User Master", path: "/admin/dashboard" }, { label: "Edit User" }];
    }
    if (path === "/admin/organization") return [{ label: homeLabel, path: homePath }, { label: "Organization Master" }];
    if (path === "/admin/companies") return [{ label: homeLabel, path: homePath }, { label: "Company Master" }];
    if (path === "/admin/departments") return [{ label: homeLabel, path: homePath }, { label: "Department Master" }];
    if (path === "/admin/chat-settings") return [{ label: homeLabel, path: homePath }, { label: "Chat Settings Master" }];
    if (path === "/admin/user-types") return [{ label: homeLabel, path: homePath }, { label: "User Types Master" }];
    if (path === "/admin/user-types/create") {
        return [{ label: homeLabel, path: homePath }, { label: "User Types Master", path: "/admin/user-types" }, { label: "Create User Type" }];
    }
    if (path === "/admin/report") return [{ label: homeLabel, path: homePath }, { label: "Activity Report" }];

    const info = getPageTitle(path);
    return [{ label: homeLabel, path: homePath }, { label: info.title }];
}
