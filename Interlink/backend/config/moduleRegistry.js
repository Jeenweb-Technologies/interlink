/**
 * Canonical registry of toggleable tenant modules across Interlink.
 * Core platform administration (companies, departments, users, user_types,
 * device_approval, activity_report, profile, notifications, home) is always enabled.
 */
const TENANT_MODULES = [
    // Workspace & Collaboration
    {
        key: "projects",
        label: "Projects & Portfolio",
        category: "Workspace & Collaboration",
        description: "Project portfolios, milestones, Gantt charts, workloads, and deliverables.",
        icon: "fa-solid fa-diagram-project",
        masters: ["projects"],
    },
    {
        key: "tasks",
        label: "Task Management",
        category: "Workspace & Collaboration",
        description: "Kanban, list, calendar, and Gantt task tracking with timers.",
        icon: "fa-solid fa-list-check",
        masters: ["tasks"],
    },
    {
        key: "tickets",
        label: "Support Tickets",
        category: "Workspace & Collaboration",
        description: "Internal helpdesk queues, SLA rules, routing, and ticket reports.",
        icon: "fa-solid fa-ticket",
        masters: ["tickets"],
    },
    {
        key: "notes",
        label: "Notes & Scratchpad",
        category: "Workspace & Collaboration",
        description: "Personal and shared notes with version history.",
        icon: "fa-solid fa-note-sticky",
        masters: ["notes"],
    },
    {
        key: "chat",
        label: "Chat & Communication",
        category: "Workspace & Collaboration",
        description: "Real-time direct messages, channels, file sharing, and chat governance.",
        icon: "fa-solid fa-comments",
        masters: ["chat", "chat_settings_master"],
    },
    {
        key: "meetings",
        label: "Video Chat & Meetings",
        category: "Workspace & Collaboration",
        description: "Audio/video meetings, lobbies, screen sharing, whiteboard, and meeting notes.",
        icon: "fa-solid fa-video",
        masters: ["meetings"],
    },
    {
        key: "mail",
        label: "Business Email & Integrations",
        category: "Workspace & Collaboration",
        description: "Connected mailboxes (Google, Microsoft 365, Zoho, cPanel/IMAP), directory, CC/BCC rules, and sync health.",
        icon: "fa-solid fa-envelope",
        masters: ["mail", "mail_connections", "mail_rules", "mail_directory", "mail_audit"],
    },
    {
        key: "knowledge_base",
        label: "Knowledge Base",
        category: "Workspace & Collaboration",
        description: "Articles, categories, collections, templates, and review queues.",
        icon: "fa-solid fa-book-open",
        masters: ["knowledge_base"],
    },
    {
        key: "documents",
        label: "Document Center & Governance",
        category: "Workspace & Collaboration",
        description: "Enterprise document vault, classification, watermarks, retention, and DLP.",
        icon: "fa-solid fa-folder-tree",
        masters: [
            "documents",
            "document_policies",
            "document_approvals",
            "document_retention",
            "document_audit",
        ],
    },

    // Operations & HR
    {
        key: "attendance",
        label: "Attendance & Shifts",
        category: "Operations & HR",
        description: "Clock-in/out tracking, shifts, and attendance administration.",
        icon: "fa-solid fa-user-clock",
        masters: ["attendance"],
    },
    {
        key: "timesheets",
        label: "Timesheets",
        category: "Operations & HR",
        description: "Weekly time logs, submissions, manager approvals, and time reports.",
        icon: "fa-solid fa-business-time",
        masters: ["timesheets"],
    },
    {
        key: "performance",
        label: "Performance Management",
        category: "Operations & HR",
        description: "Goals/OKRs, KPI library, review cycles, 360 feedback, and skills.",
        icon: "fa-solid fa-chart-line",
        masters: [
            "performance",
            "performance_reviews",
            "performance_admin",
            "performance_reports",
        ],
    },

    // Finance & Expenses
    {
        key: "expenses",
        label: "Expenses & Allowances",
        category: "Finance & Expenses",
        description: "Expense claims, receipts, approval queues, finance review, and payouts.",
        icon: "fa-solid fa-receipt",
        masters: [
            "expenses",
            "expense_approvals",
            "expense_finance",
            "expense_settings",
            "expense_reports",
        ],
    },

    // Workflows, Engagement & Scheduling
    {
        key: "workflows",
        label: "Workflows & Approvals",
        category: "Engagement & Scheduling",
        description: "Approval inbox, workflow designer, templates, and delegations.",
        icon: "fa-solid fa-clipboard-check",
        masters: ["workflows"],
    },
    {
        key: "calendar",
        label: "Calendar & Schedule",
        category: "Engagement & Scheduling",
        description: "Shared calendars, events, availability checks, and RSVPs.",
        icon: "fa-solid fa-calendar-days",
        masters: ["calendar"],
    },
    {
        key: "reminders",
        label: "Reminder Center",
        category: "Engagement & Scheduling",
        description: "Personal & scheduled reminders with alert preferences.",
        icon: "fa-solid fa-bell",
        masters: ["reminders"],
    },
    {
        key: "announcements",
        label: "Announcements",
        category: "Engagement & Scheduling",
        description: "Company-wide announcements, acknowledgements, and comments.",
        icon: "fa-solid fa-bullhorn",
        masters: ["announcements"],
    },
    {
        key: "polls",
        label: "Polls & Surveys",
        category: "Engagement & Scheduling",
        description: "Interactive polls, surveys, form builder, and results analytics.",
        icon: "fa-solid fa-square-poll-vertical",
        masters: ["polls"],
    },

    // Reporting & Analytics
    {
        key: "analytics",
        label: "Reporting & Analytics",
        category: "Reporting & Analytics",
        description: "Cross-module analytics dashboards, exports, and scheduled reports.",
        icon: "fa-solid fa-chart-pie",
        masters: ["analytics_reports", "scheduled_reports"],
    },
];

const ALL_MODULE_KEYS = TENANT_MODULES.map((m) => m.key);
const VALID_MODULE_KEY_SET = new Set(ALL_MODULE_KEYS);

const MASTER_TO_MODULE_MAP = {};
for (const mod of TENANT_MODULES) {
    for (const masterKey of mod.masters) {
        MASTER_TO_MODULE_MAP[masterKey] = mod.key;
    }
}

const getModuleForMaster = (masterName) => {
    if (!masterName) return null;
    return MASTER_TO_MODULE_MAP[masterName] || null;
};

const normalizeModuleKeys = (keys) => {
    if (!Array.isArray(keys)) return [];
    const seen = new Set();
    for (const k of keys) {
        const clean = String(k || "").trim();
        if (VALID_MODULE_KEY_SET.has(clean)) {
            seen.add(clean);
        }
    }
    return Array.from(seen);
};

module.exports = {
    TENANT_MODULES,
    ALL_MODULE_KEYS,
    VALID_MODULE_KEY_SET,
    MASTER_TO_MODULE_MAP,
    getModuleForMaster,
    normalizeModuleKeys,
};
