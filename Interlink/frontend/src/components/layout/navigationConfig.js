/**
 * Centralized navigation, search pages, quick actions, and launcher configuration
 * for the dual-rail Interlink shell (LeftRail, RightRail, AppsLauncherModal, SearchModal, TopBar).
 */

export function buildNavigationModel({
    isAdmin,
    isDeveloper,
    hasModule,
    hasPermission,
    unreadChatCount = 0,
    pendingApprovalsCount = 0,
    unackAnnouncementsCount = 0,
    pendingPollsCount = 0,
}) {
    const canReadUsers = isAdmin || hasPermission("user_master", "read") || hasPermission("device_approval", "read");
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

    // ─── Primary Left Rail Modules (max 6 items so the rail never scrolls) ──────
    const primaryModules = isDeveloper
        ? [
            {
                id: "dev-console",
                label: "Console",
                fullTitle: "Developer Console",
                path: "/developer",
                icon: "fa-solid fa-laptop-code",
                match: (pathname, search) =>
                    (pathname === "/developer" || pathname === "/admin/developer") &&
                    !search.includes("createOrg=true"),
            },
            {
                id: "dev-new-org",
                label: "New Org",
                fullTitle: "Create Client Organization",
                path: "/developer?createOrg=true",
                icon: "fa-solid fa-building-circle-plus",
                match: (_pathname, search) => search.includes("createOrg=true"),
            },
        ]
        : [
            {
                id: "home",
                label: "Home",
                fullTitle: "User Dashboard",
                path: "/user/home",
                icon: "fa-solid fa-house",
                match: (pathname) => pathname === "/user/home",
                visible: true,
            },
            {
                id: "projects",
                label: "Projects",
                fullTitle: "Projects & Portfolio",
                path: "/projects",
                icon: "fa-solid fa-diagram-project",
                match: (pathname) => pathname.startsWith("/projects"),
                visible: canReadProjects,
            },
            {
                id: "tasks",
                label: "Tasks",
                fullTitle: "Task Management",
                path: "/tasks",
                icon: "fa-solid fa-list-check",
                match: (pathname) => pathname.startsWith("/tasks"),
                visible: canReadTasks,
            },
            {
                id: "chat",
                label: "Chat",
                fullTitle: "Chat & Communication",
                path: "/chat",
                icon: "fa-solid fa-comments",
                match: (pathname) => pathname.startsWith("/chat"),
                badge: unreadChatCount,
                visible: canReadChat,
            },
            {
                id: "mail",
                label: "Mail",
                fullTitle: "Business Email",
                path: "/mail",
                icon: "fa-solid fa-envelope",
                match: (pathname) => pathname.startsWith("/mail"),
                visible: canReadMail,
            },
            {
                id: "tickets",
                label: "Tickets",
                fullTitle: "Support Tickets",
                path: "/tickets",
                icon: "fa-solid fa-ticket",
                match: (pathname) => pathname.startsWith("/tickets"),
                visible: canReadTickets,
            },
        ].filter((item) => item.visible !== false);

    // ─── Secondary Modules inside the 3x3 Apps Launcher ─────────────────────────
    const secondaryModules = isDeveloper
        ? []
        : [
            {
                id: "meetings",
                name: "Meetings",
                subtitle: "Video & whiteboard",
                path: "/meetings",
                icon: "fa-solid fa-video",
                accent: "text-teal-600 bg-teal-50",
                matchPaths: ["/meetings"],
                visible: canReadMeetings,
            },
            {
                id: "notes",
                name: "Notes",
                subtitle: "Personal & shared notes",
                path: "/notes",
                icon: "fa-solid fa-note-sticky",
                accent: "text-amber-600 bg-amber-50",
                matchPaths: ["/notes"],
                visible: canReadNotes,
            },
            {
                id: "knowledge",
                name: "Knowledge Base",
                subtitle: "Articles & guides",
                path: "/knowledge",
                icon: "fa-solid fa-book-open",
                accent: "text-sky-600 bg-sky-50",
                matchPaths: ["/knowledge"],
                visible: canReadKb,
            },
            {
                id: "documents",
                name: "Documents",
                subtitle: "Enterprise vault",
                path: "/documents",
                icon: "fa-solid fa-folder-tree",
                accent: "text-blue-600 bg-blue-50",
                matchPaths: ["/documents"],
                visible: canReadDocuments,
            },
            {
                id: "calendar",
                name: "Calendar",
                subtitle: "Schedule & events",
                path: "/calendar",
                icon: "fa-solid fa-calendar-days",
                accent: "text-indigo-600 bg-indigo-50",
                matchPaths: ["/calendar"],
                visible: canReadCalendar,
            },
            {
                id: "reminders",
                name: "Reminders",
                subtitle: "Alerts & follow-ups",
                path: "/reminders",
                icon: "fa-solid fa-bell",
                accent: "text-rose-600 bg-rose-50",
                matchPaths: ["/reminders"],
                visible: canReadReminders,
            },
            {
                id: "announcements",
                name: "Announcements",
                subtitle: "Company updates",
                path: "/announcements",
                icon: "fa-solid fa-bullhorn",
                accent: "text-amber-600 bg-amber-50",
                matchPaths: ["/announcements"],
                badge: unackAnnouncementsCount,
                visible: canReadAnnouncements,
            },
            {
                id: "polls",
                name: "Polls & Surveys",
                subtitle: "Feedback & voting",
                path: "/polls",
                icon: "fa-solid fa-square-poll-vertical",
                accent: "text-teal-600 bg-teal-50",
                matchPaths: ["/polls"],
                badge: pendingPollsCount,
                visible: canReadPolls,
            },
            {
                id: "attendance",
                name: "Attendance",
                subtitle: "Shifts & check-ins",
                path: "/attendance",
                icon: "fa-solid fa-user-clock",
                accent: "text-blue-600 bg-blue-50",
                matchPaths: ["/attendance"],
                visible: canReadAttendance,
            },
            {
                id: "timesheets",
                name: "Timesheets",
                subtitle: "Weekly time logs",
                path: "/timesheets",
                icon: "fa-solid fa-business-time",
                accent: "text-indigo-600 bg-indigo-50",
                matchPaths: ["/timesheets"],
                visible: canReadTimesheets,
            },
            {
                id: "performance",
                name: "Performance",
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
                visible: canReadPerformance || canReadPerfReviews || canReadPerfAdmin || canReadPerfReports,
            },
            {
                id: "expenses",
                name: "Expenses",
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
                visible: canReadExpenses || canReadExpenseApprovals || canReadExpenseFinance || canReadExpenseSettings || canReadExpenseReports,
            },
            {
                id: "approvals",
                name: "Approvals",
                subtitle: "Workflow inbox",
                path: "/workflows/inbox",
                icon: "fa-solid fa-clipboard-check",
                accent: "text-blue-600 bg-blue-50",
                matchPaths: ["/workflows"],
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

    // ─── Right Rail Utility Icons (fixed, no scroll) ─────────────────────────────
    const rightRailUtilities = isDeveloper
        ? []
        : [
            {
                id: "rr-notes",
                title: "Notes & Scratchpad",
                path: "/notes",
                icon: "fa-solid fa-note-sticky",
                activeColor: "text-amber-300 bg-amber-500/20 border-amber-400/40",
                match: (pathname) => pathname.startsWith("/notes"),
                visible: canReadNotes,
            },
            {
                id: "rr-announcements",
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
                title: "Calendar & Schedule",
                path: "/calendar",
                icon: "fa-solid fa-calendar-days",
                activeColor: "text-indigo-300 bg-indigo-500/20 border-indigo-400/40",
                match: (pathname) => pathname.startsWith("/calendar"),
                visible: canReadCalendar,
            },
            {
                id: "rr-reminders",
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

    const hasAppsMenu = secondaryModules.length > 0 || masterItems.length > 0 || reportItems.length > 0;

    return {
        primaryModules,
        secondaryModules,
        masterItems,
        reportItems,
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
