export const WIDGET_ACCENT_STYLES = {
    blue: {
        iconBox: "org-accent-icon-box",
        badge: "org-accent-badge",
        strip: "from-blue-500 to-sky-500"
    },
    indigo: {
        iconBox: "bg-indigo-100 text-indigo-700",
        badge: "bg-indigo-50 text-indigo-700 border-indigo-200",
        strip: "from-indigo-500 to-blue-500"
    },
    emerald: {
        iconBox: "bg-emerald-100 text-emerald-700",
        badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
        strip: "from-emerald-500 to-teal-500"
    },
    amber: {
        iconBox: "bg-amber-100 text-amber-700",
        badge: "bg-amber-50 text-amber-700 border-amber-200",
        strip: "from-amber-500 to-orange-500"
    },
    violet: {
        iconBox: "bg-violet-100 text-violet-700",
        badge: "bg-violet-50 text-violet-700 border-violet-200",
        strip: "from-violet-500 to-purple-500"
    },
    teal: {
        iconBox: "bg-teal-100 text-teal-700",
        badge: "bg-teal-50 text-teal-700 border-teal-200",
        strip: "from-teal-500 to-emerald-500"
    },
    rose: {
        iconBox: "bg-rose-100 text-rose-700",
        badge: "bg-rose-50 text-rose-700 border-rose-200",
        strip: "from-rose-500 to-pink-500"
    },
    sky: {
        iconBox: "bg-sky-100 text-sky-700",
        badge: "bg-sky-50 text-sky-700 border-sky-200",
        strip: "from-sky-500 to-cyan-500"
    }
};

export const WIDGET_CATALOG = [
    {
        key: "my_tasks",
        title: "My Tasks",
        description: "Assigned tasks with Today/Overdue filters, inline completion, and quick task creation.",
        icon: "fa-solid fa-check-double",
        accent: "blue",
        defaultSpan: 2,
        defaultVisible: true,
        isPermitted: ({ isAdmin, hasModule, hasPermission }) =>
            hasModule("tasks") && (isAdmin || hasPermission("tasks", "read"))
    },
    {
        key: "time_tracker",
        title: "Time & Attendance",
        description: "Active task timer, weekly logged vs. billable hours, and today's attendance status.",
        icon: "fa-solid fa-stopwatch",
        accent: "emerald",
        defaultSpan: 1,
        defaultVisible: true,
        isPermitted: ({ isAdmin, hasModule, hasPermission }) =>
            (hasModule("tasks") && (isAdmin || hasPermission("tasks", "read"))) ||
            (hasModule("timesheets") && (isAdmin || hasPermission("timesheets", "read"))) ||
            (hasModule("attendance") && (isAdmin || hasPermission("attendance", "read")))
    },
    {
        key: "projects_overview",
        title: "Projects & Milestones",
        description: "Active project progress, On Track/At Risk/Delayed health, and upcoming or overdue milestones.",
        icon: "fa-solid fa-diagram-project",
        accent: "indigo",
        defaultSpan: 2,
        defaultVisible: true,
        isPermitted: ({ isAdmin, hasModule, hasPermission }) =>
            hasModule("projects") && (isAdmin || hasPermission("projects", "read"))
    },
    {
        key: "agenda_events",
        title: "My Agenda & Events",
        description: "Upcoming 7-day timeline of calendar events, meetings, task deadlines, and milestones.",
        icon: "fa-solid fa-calendar-days",
        accent: "sky",
        defaultSpan: 1,
        defaultVisible: true,
        isPermitted: ({ isAdmin, hasModule, hasPermission }) =>
            (hasModule("calendar") && (isAdmin || hasPermission("calendar", "read"))) ||
            (hasModule("meetings") && (isAdmin || hasPermission("meetings", "read")))
    },
    {
        key: "recent_activity",
        title: "Recent Activity",
        description: "Live chronological feed of notifications, task changes, and workspace updates.",
        icon: "fa-solid fa-bolt",
        accent: "violet",
        defaultSpan: 1,
        defaultVisible: true,
        isPermitted: () => true
    },
    {
        key: "sticky_notes",
        title: "Quick Notes",
        description: "Pinned personal & shared notes with interactive checklists and instant note capture.",
        icon: "fa-solid fa-note-sticky",
        accent: "amber",
        defaultSpan: 1,
        defaultVisible: true,
        isPermitted: ({ isAdmin, hasModule, hasPermission }) =>
            hasModule("notes") && (isAdmin || hasPermission("notes", "read"))
    },
    {
        key: "reminders",
        title: "Reminders & Bookmarks",
        description: "Pending reminders & due follow-ups paired with quick workspace bookmarks.",
        icon: "fa-solid fa-bookmark",
        accent: "teal",
        defaultSpan: 1,
        defaultVisible: true,
        isPermitted: () => true
    },
    {
        key: "approvals_inbox",
        title: "Pending Approvals",
        description: "Workflow requests awaiting your approval with SLA status badges.",
        icon: "fa-solid fa-stamp",
        accent: "indigo",
        defaultSpan: 1,
        defaultVisible: true,
        isPermitted: ({ isAdmin, hasModule, hasPermission }) =>
            hasModule("workflows") && (isAdmin || hasPermission("workflows", "read"))
    },
    {
        key: "announcements",
        title: "Announcements",
        description: "Official company broadcasts, pinned bulletins, and inline confirmation.",
        icon: "fa-solid fa-bullhorn",
        accent: "amber",
        defaultSpan: 2,
        defaultVisible: true,
        isPermitted: ({ isAdmin, hasModule, hasPermission }) =>
            hasModule("announcements") && (isAdmin || hasPermission("announcements", "read"))
    },
    {
        key: "task_breakdown",
        title: "Task Status & Workload",
        description: "Visual breakdown of tasks by status, priority, and team workload hours.",
        icon: "fa-solid fa-chart-pie",
        accent: "blue",
        defaultSpan: 1,
        defaultVisible: false,
        isPermitted: ({ isAdmin, hasModule, hasPermission }) =>
            hasModule("tasks") && (isAdmin || hasPermission("tasks", "read"))
    },
    {
        key: "tickets_queue",
        title: "Support Tickets",
        description: "Open, escalated, and SLA-breached ticket queue counts with quick ticket links.",
        icon: "fa-solid fa-ticket",
        accent: "rose",
        defaultSpan: 1,
        defaultVisible: false,
        isPermitted: ({ isAdmin, hasModule, hasPermission }) =>
            hasModule("tickets") && (isAdmin || hasPermission("tickets", "read"))
    }
];

export const WIDGET_MAP = Object.fromEntries(WIDGET_CATALOG.map((w) => [w.key, w]));

export function getPermittedWidgets(permCtx) {
    return WIDGET_CATALOG.filter((w) => w.isPermitted(permCtx));
}

export function buildDefaultBookmarks({ isAdmin, hasModule, hasPermission }) {
    const items = [
        { label: "Profile", path: "/profile", icon: "fa-solid fa-user-gear", visible: true },
        {
            label: "Tasks Board",
            path: "/tasks",
            icon: "fa-solid fa-list-check",
            visible: hasModule("tasks") && (isAdmin || hasPermission("tasks", "read"))
        },
        {
            label: "Projects",
            path: "/projects",
            icon: "fa-solid fa-diagram-project",
            visible: hasModule("projects") && (isAdmin || hasPermission("projects", "read"))
        },
        {
            label: "Timesheets",
            path: "/timesheets",
            icon: "fa-solid fa-business-time",
            visible: hasModule("timesheets") && (isAdmin || hasPermission("timesheets", "read"))
        },
        {
            label: "Expenses",
            path: "/expenses",
            icon: "fa-solid fa-receipt",
            visible: hasModule("expenses") && (isAdmin || hasPermission("expenses", "read"))
        },
        {
            label: "Polls & Surveys",
            path: "/polls",
            icon: "fa-solid fa-square-poll-vertical",
            visible: hasModule("polls") && (isAdmin || hasPermission("polls", "read"))
        },
        {
            label: "User Master",
            path: "/admin/dashboard",
            icon: "fa-solid fa-users-gear",
            visible: isAdmin || hasPermission("user_master", "read")
        },
        {
            label: "User Types",
            path: "/admin/user-types",
            icon: "fa-solid fa-user-shield",
            visible: isAdmin || hasPermission("user_type", "read")
        },
        {
            label: "Activity Report",
            path: "/admin/report",
            icon: "fa-solid fa-list-check",
            visible: isAdmin || hasPermission("activity_report", "read")
        }
    ];
    return items
        .filter((b) => b.visible)
        .map(({ label, path, icon }) => ({ label, path, icon }));
}

export function buildDefaultLayout(permCtx) {
    const permitted = getPermittedWidgets(permCtx);
    return {
        density: "comfortable",
        backgroundImage: null,
        widgets: permitted.map((w, idx) => ({
            key: w.key,
            visible: w.defaultVisible,
            order: idx,
            span: w.defaultSpan,
            collapsed: false
        })),
        bookmarks: buildDefaultBookmarks(permCtx)
    };
}

export function mergeUserLayout(savedLayout, permCtx) {
    const defaults = buildDefaultLayout(permCtx);
    if (!savedLayout || !Array.isArray(savedLayout.widgets)) {
        return defaults;
    }

    const permittedKeys = new Set(defaults.widgets.map((w) => w.key));
    const savedByKey = new Map();
    savedLayout.widgets.forEach((w, idx) => {
        if (w && permittedKeys.has(w.key) && !savedByKey.has(w.key)) {
            savedByKey.set(w.key, {
                key: w.key,
                visible: Boolean(w.visible),
                order: Number.isFinite(Number(w.order)) ? Number(w.order) : idx,
                span: Number(w.span) === 2 ? 2 : 1,
                collapsed: Boolean(w.collapsed)
            });
        }
    });

    const mergedWidgets = [];
    for (const w of savedByKey.values()) {
        mergedWidgets.push(w);
    }
    mergedWidgets.sort((a, b) => a.order - b.order);

    // Append any newly added permitted widgets that weren't in saved preferences
    for (const def of defaults.widgets) {
        if (!savedByKey.has(def.key)) {
            mergedWidgets.push({ ...def, order: mergedWidgets.length });
        }
    }

    const normalizedWidgets = mergedWidgets.map((w, idx) => ({ ...w, order: idx }));
    const bookmarks =
        Array.isArray(savedLayout.bookmarks) && savedLayout.bookmarks.length > 0
            ? savedLayout.bookmarks
            : defaults.bookmarks;

    return {
        density: savedLayout.density === "compact" ? "compact" : "comfortable",
        backgroundImage:
            typeof savedLayout.backgroundImage === "string" && savedLayout.backgroundImage.trim()
                ? savedLayout.backgroundImage.trim()
                : null,
        widgets: normalizedWidgets,
        bookmarks
    };
}
