import { useMemo, useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { usePermission } from "../../context/PermissionContext";
import { getAnnouncements, acknowledgeAnnouncement } from "../../api/announcementApi";
import { getPollStats } from "../../api/pollApi";
import { getTasks } from "../../api/taskApi";
import { getReminders } from "../../api/reminderApi";
import { getWorkflowInbox } from "../../api/workflowApi";
import ViewAnnouncementModal from "../announcements/ViewAnnouncementModal";
import { getCategoryTheme } from "../../utils/announcementColors";
import DashboardSearchBar from "../../components/layout/DashboardSearchBar";

const getTimeGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    return "Good evening";
};

const parseDateSafe = (val) => {
    if (!val) return null;
    const normalized = typeof val === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(val)
        ? val.replace(" ", "T")
        : val;
    const d = new Date(normalized);
    return Number.isNaN(d.getTime()) ? null : d;
};

const formatDueBadge = (val) => {
    const d = parseDateSafe(val);
    if (!d) return { label: "No due date", tone: "slate", isOverdue: false };
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfDueDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const diffDays = Math.round((startOfDueDay - startOfToday) / 86400000);

    if (d.getTime() < now.getTime() && diffDays < 0) {
        return {
            label: `Overdue (${d.toLocaleDateString([], { month: "short", day: "numeric" })})`,
            tone: "rose",
            isOverdue: true
        };
    }
    if (diffDays === 0) {
        return {
            label: d.getTime() < now.getTime() ? "Overdue Today" : "Due Today",
            tone: d.getTime() < now.getTime() ? "rose" : "amber",
            isOverdue: d.getTime() < now.getTime()
        };
    }
    if (diffDays === 1) {
        return { label: "Tomorrow", tone: "amber", isOverdue: false };
    }
    return {
        label: d.toLocaleDateString([], { month: "short", day: "numeric" }),
        tone: "slate",
        isOverdue: false
    };
};

const PRIORITY_PILL_MAP = {
    urgent: "bg-rose-50 text-rose-700 border-rose-200",
    high: "bg-amber-50 text-amber-700 border-amber-200",
    medium: "bg-blue-50 text-blue-700 border-blue-200",
    low: "bg-slate-100 text-slate-600 border-slate-200"
};

const TONE_BADGE_MAP = {
    rose: "bg-rose-50 text-rose-700 border-rose-200",
    amber: "bg-amber-50 text-amber-700 border-amber-200",
    slate: "bg-slate-100 text-slate-600 border-slate-200"
};

export default function UserHome() {
    const navigate = useNavigate();
    const { hasPermission, hasModule } = usePermission();
    const user = useMemo(() => JSON.parse(localStorage.getItem("user") || "{}"), []);
    const isDeveloper = user.role === "developer" || user.role === "super_admin" || user.role === "super admin";
    const isAdmin = (user.role === "admin" || user.role === "super admin") && !isDeveloper;
    const canAnnouncements = hasModule("announcements") && (isAdmin || hasPermission("announcements", "read"));
    const canPolls = hasModule("polls") && (isAdmin || hasPermission("polls", "read"));
    const canTasks = hasModule("tasks") && (isAdmin || hasPermission("tasks", "read"));
    const canReminders = hasModule("reminders") && (isAdmin || hasPermission("reminders", "read"));
    const canWorkflows = hasModule("workflows") && (isAdmin || hasPermission("workflows", "read"));
    const showMyWork = canTasks || canReminders || canWorkflows;

    const [recentAnnouncements, setRecentAnnouncements] = useState([]);
    const [unacknowledgedCount, setUnacknowledgedCount] = useState(0);
    const [pendingPollsCount, setPendingPollsCount] = useState(0);
    const [selectedAnnouncement, setSelectedAnnouncement] = useState(null);
    const [isAcknowledging, setIsAcknowledging] = useState(false);

    const [myWorkLoading, setMyWorkLoading] = useState(false);
    const [myTasks, setMyTasks] = useState([]);
    const [myReminders, setMyReminders] = useState([]);
    const [pendingApprovals, setPendingApprovals] = useState([]);
    const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);

    const loadMyWork = useCallback(async () => {
        if (!showMyWork) return;
        setMyWorkLoading(true);
        try {
            const [tasksRes, remindersRes, inboxRes] = await Promise.allSettled([
                canTasks && user?.id
                    ? getTasks({ assignee_id: user.id, sort_by: "due_date", sort_dir: "ASC" })
                    : Promise.resolve(null),
                canReminders
                    ? getReminders({ status: "pending", limit: 15 })
                    : Promise.resolve(null),
                canWorkflows
                    ? getWorkflowInbox({ tab: "pending_my_action" })
                    : Promise.resolve(null)
            ]);

            if (tasksRes.status === "fulfilled" && tasksRes.value?.data?.success) {
                const rawTasks = tasksRes.value.data.tasks || tasksRes.value.data.data || [];
                const activeTasks = rawTasks
                    .filter((t) => t.status !== "done" && t.status !== "cancelled")
                    .sort((a, b) => {
                        const da = parseDateSafe(a.due_date)?.getTime() ?? Number.MAX_SAFE_INTEGER;
                        const db = parseDateSafe(b.due_date)?.getTime() ?? Number.MAX_SAFE_INTEGER;
                        return da - db;
                    });
                setMyTasks(activeTasks);
            }

            if (remindersRes.status === "fulfilled" && remindersRes.value?.data?.success) {
                setMyReminders(remindersRes.value.data.data || []);
            }

            if (inboxRes.status === "fulfilled" && inboxRes.value?.data?.success) {
                const items = inboxRes.value.data.items || [];
                const kpiCount = inboxRes.value.data.kpis?.pending_my_action;
                setPendingApprovals(items);
                setPendingApprovalsCount(typeof kpiCount === "number" ? kpiCount : items.length);
            }
        } catch (err) {
            console.error("Failed to load My Work dashboard data:", err);
        } finally {
            setMyWorkLoading(false);
        }
    }, [showMyWork, canTasks, canReminders, canWorkflows, user?.id]);

    const loadAnnouncements = useCallback(() => {
        if (canAnnouncements) {
            getAnnouncements({ is_archived: false })
                .then(res => {
                    if (res.data.success) {
                        const list = res.data.announcements || [];
                        setRecentAnnouncements(list.slice(0, 4));
                        const unack = list.filter(a => a.requires_acknowledgement && !a.acknowledged_by_me && Number(a.created_by) !== Number(user.id)).length;
                        setUnacknowledgedCount(unack);
                    }
                })
                .catch(() => {});
        }

        if (canPolls) {
            getPollStats()
                .then(res => {
                    if (res.data?.success && res.data.stats) {
                        setPendingPollsCount(res.data.stats.pending_my_response || 0);
                    }
                })
                .catch(() => {});
        }
    }, [canAnnouncements, canPolls, user.id]);

    useEffect(() => {
        if (isDeveloper) {
            navigate("/developer", { replace: true });
            return;
        }

        loadAnnouncements();
        const timer = setTimeout(() => {
            loadMyWork();
        }, 0);
        return () => clearTimeout(timer);
    }, [isDeveloper, navigate, loadAnnouncements, loadMyWork]);

    const handleAcknowledge = async (announcementId) => {
        setIsAcknowledging(true);
        try {
            const res = await acknowledgeAnnouncement(announcementId);
            if (res.data.success) {
                toast.success("Acknowledgement recorded");
                setRecentAnnouncements(prev =>
                    prev.map(a =>
                        a.id === announcementId
                            ? {
                                  ...a,
                                  acknowledged_by_me: true,
                                  my_acknowledged_at: new Date().toISOString(),
                                  acknowledgements_count: (a.acknowledgements_count || 0) + 1
                              }
                            : a
                    )
                );
                setSelectedAnnouncement(prev =>
                    prev && prev.id === announcementId
                        ? {
                              ...prev,
                              acknowledged_by_me: true,
                              my_acknowledged_at: new Date().toISOString(),
                              acknowledgements_count: (prev.acknowledgements_count || 0) + 1
                          }
                        : prev
                );
                setUnacknowledgedCount(prev => Math.max(0, prev - 1));
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to acknowledge");
        } finally {
            setIsAcknowledging(false);
        }
    };

    const priorityBadge = (priority) => {
        switch (priority) {
            case "urgent":
                return (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-ping"></span>
                        Urgent
                    </span>
                );
            case "high":
                return (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                        High Priority
                    </span>
                );
            case "low":
                return (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-600">
                        Low
                    </span>
                );
            default:
                return (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-blue-50 text-blue-700 border border-blue-200">
                        Notice
                    </span>
                );
        }
    };

    const canManageUsers = isAdmin || hasPermission("user_master", "read");
    const canManageRoles = isAdmin || hasPermission("user_type", "read");
    const canViewReport = isAdmin || hasPermission("activity_report", "read");
    const canReadExpenses = hasModule("expenses") && (isAdmin || hasPermission("expenses", "read"));

    const myWorkColumns = [
        {
            key: "tasks",
            visible: canTasks,
            title: "Assigned Tasks",
            icon: "fa-solid fa-check-double",
            iconCls: "bg-blue-100 text-blue-700",
            badgeCls: "bg-blue-50 text-blue-700 border-blue-200",
            count: myTasks.length,
            loadingText: "Loading assigned tasks...",
            emptyText: "No open tasks assigned to you right now.",
            footerLabel: myTasks.length > 5 ? `+${myTasks.length - 5} more in board` : "Synced with Tasks",
            footerCta: "Open Tasks",
            footerPath: "/tasks",
            items: myTasks.slice(0, 5),
            getItemKey: (task) => task.id,
            onItemClick: (task) => navigate(`/tasks?taskId=${task.id}`),
            renderItem: (task) => {
                const due = formatDueBadge(task.due_date);
                const priorityCls = PRIORITY_PILL_MAP[task.priority] || PRIORITY_PILL_MAP.medium;
                return (
                    <>
                        <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-800 line-clamp-1">
                                {task.title}
                            </span>
                            <span className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border ${priorityCls}`}>
                                {task.priority || "medium"}
                            </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="text-slate-500 truncate">
                                {task.task_code ? `${task.task_code} · ` : ""}
                                {task.project_name || "General Task"}
                            </span>
                            <span className={`shrink-0 px-2 py-0.5 rounded-full border font-medium ${TONE_BADGE_MAP[due.tone]}`}>
                                {due.label}
                            </span>
                        </div>
                    </>
                );
            }
        },
        {
            key: "reminders",
            visible: canReminders,
            title: "Due Items & Reminders",
            icon: "fa-solid fa-clock",
            iconCls: "bg-amber-100 text-amber-700",
            badgeCls: "bg-amber-50 text-amber-700 border-amber-200",
            count: myReminders.length,
            loadingText: "Loading due items...",
            emptyText: "No pending due items or reminders.",
            footerLabel: myReminders.length > 5 ? `+${myReminders.length - 5} more reminders` : "Synced with Reminders",
            footerCta: "Open Reminders",
            footerPath: "/reminders",
            items: myReminders.slice(0, 5),
            getItemKey: (rem) => rem.id,
            onItemClick: (rem) => navigate(rem.deep_link_url && rem.deep_link_url.startsWith("/") ? rem.deep_link_url : "/reminders"),
            renderItem: (rem) => {
                const dueAt = rem.status === "snoozed" && rem.snooze_until ? rem.snooze_until : rem.trigger_at;
                const due = formatDueBadge(dueAt);
                return (
                    <>
                        <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-800 line-clamp-1">
                                {rem.title}
                            </span>
                            {rem.status === "snoozed" && (
                                <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                    Snoozed
                                </span>
                            )}
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="text-slate-500 capitalize truncate">
                                {rem.source_type ? rem.source_type.replace(/_/g, " ") : "Reminder"}
                            </span>
                            <span className={`shrink-0 px-2 py-0.5 rounded-full border font-medium ${TONE_BADGE_MAP[due.tone]}`}>
                                {due.label}
                            </span>
                        </div>
                    </>
                );
            }
        },
        {
            key: "approvals",
            visible: canWorkflows,
            title: "Pending Approvals",
            icon: "fa-solid fa-stamp",
            iconCls: "bg-indigo-100 text-indigo-700",
            badgeCls: "bg-indigo-50 text-indigo-700 border-indigo-200",
            count: pendingApprovalsCount,
            loadingText: "Loading pending approvals...",
            emptyText: "No approvals awaiting your action.",
            footerLabel: pendingApprovalsCount > 5 ? `+${pendingApprovalsCount - 5} more in inbox` : "Synced with Approval Inbox",
            footerCta: "Open Inbox",
            footerPath: "/workflows/inbox",
            items: pendingApprovals.slice(0, 5),
            getItemKey: (item) => `${item.id}-${item.task_id || "req"}`,
            onItemClick: (item) => navigate(`/workflows/requests/${item.id}`),
            renderItem: (item) => {
                const sla = formatDueBadge(item.step_sla_due_at || item.sla_due_at);
                return (
                    <>
                        <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-800 line-clamp-1">
                                {item.request_title || item.workflow_name}
                            </span>
                            <span className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                item.status === "ESCALATED"
                                    ? "bg-rose-50 text-rose-700 border-rose-200"
                                    : "bg-indigo-50 text-indigo-700 border-indigo-200"
                            }`}>
                                {item.status === "ESCALATED" ? "Escalated" : "Action Needed"}
                            </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="text-slate-500 truncate">
                                {item.requester_name ? `From ${item.requester_name}` : item.instance_code}
                                {item.active_step_name ? ` · ${item.active_step_name}` : ""}
                            </span>
                            {(item.step_sla_due_at || item.sla_due_at) && (
                                <span className={`shrink-0 px-2 py-0.5 rounded-full border font-medium ${TONE_BADGE_MAP[sla.tone]}`}>
                                    {sla.label}
                                </span>
                            )}
                        </div>
                    </>
                );
            }
        }
    ].filter((col) => col.visible);

    const myWorkGridCls = myWorkColumns.length === 1
        ? "grid-cols-1"
        : myWorkColumns.length === 2
            ? "grid-cols-1 md:grid-cols-2"
            : "grid-cols-1 lg:grid-cols-3";

    const quickActionCards = [
        {
            key: "profile",
            visible: true,
            path: "/profile",
            hoverBorder: "hover:border-blue-200",
            hoverShadow: "hover:shadow-blue-500/5",
            topGradient: "group-hover:from-blue-500 group-hover:to-sky-500",
            iconBox: "bg-blue-50 border-blue-100",
            iconCls: "fa-solid fa-user-gear text-blue-600 text-lg",
            title: "Your Profile",
            hoverTitle: "group-hover:text-blue-700",
            description: "Review your personal details, credentials, permissions, and active device details.",
            footerSubtitle: "Manage Profile",
            footerCta: "View Profile",
            ctaColor: "text-blue-600"
        },
        {
            key: "announcements",
            visible: canAnnouncements,
            path: "/announcements",
            hoverBorder: "hover:border-amber-200",
            hoverShadow: "hover:shadow-amber-500/5",
            topGradient: "group-hover:from-amber-500 group-hover:to-orange-500",
            iconBox: "bg-amber-50 border-amber-100",
            iconCls: "fa-solid fa-bullhorn text-amber-600 text-lg",
            title: "Company Announcements",
            hoverTitle: "group-hover:text-amber-700",
            description: "Official company broadcasts, urgent bulletins, policy revisions, and team acknowledgements.",
            footerSubtitle: "Read Bulletins",
            footerCta: "Open Feed",
            ctaColor: "text-amber-600"
        },
        {
            key: "polls",
            visible: canPolls,
            path: "/polls",
            hoverBorder: "hover:border-teal-200",
            hoverShadow: "hover:shadow-teal-500/5",
            topGradient: "group-hover:from-teal-500 group-hover:to-emerald-500",
            iconBox: "bg-teal-50 border-teal-100",
            iconCls: "fa-solid fa-square-poll-vertical text-teal-600 text-lg",
            title: "Polls & Surveys",
            hoverTitle: "group-hover:text-teal-700",
            description: "Vote on workplace proposals, submit feedback surveys, and inspect anonymous aggregate results.",
            footerSubtitle: "Participate & Vote",
            footerCta: "Open Hub",
            ctaColor: "text-teal-600"
        },
        {
            key: "user-master",
            visible: canManageUsers,
            path: "/admin/dashboard",
            hoverBorder: "hover:border-emerald-200",
            hoverShadow: "hover:shadow-emerald-500/5",
            topGradient: "group-hover:from-emerald-500 group-hover:to-teal-500",
            iconBox: "bg-emerald-50 border-emerald-100",
            iconCls: "fa-solid fa-users-gear text-emerald-600 text-lg",
            title: "User Master",
            hoverTitle: "group-hover:text-emerald-700",
            description: "Manage member accounts, toggle active/inactive status, approve new logins, and authorize devices.",
            footerSubtitle: "Manage Users",
            footerCta: "Open Master",
            ctaColor: "text-emerald-600"
        },
        {
            key: "user-types",
            visible: canManageRoles,
            path: "/admin/user-types",
            hoverBorder: "hover:border-violet-200",
            hoverShadow: "hover:shadow-violet-500/5",
            topGradient: "group-hover:from-violet-500 group-hover:to-purple-500",
            iconBox: "bg-violet-50 border-violet-100",
            iconCls: "fa-solid fa-user-shield text-violet-600 text-lg",
            title: "User Types Master",
            hoverTitle: "group-hover:text-violet-700",
            description: "Define administrative and worker groups, and customize read/write access permissions.",
            footerSubtitle: "Manage User Groups",
            footerCta: "Open Master",
            ctaColor: "text-violet-600"
        },
        {
            key: "activity-report",
            visible: canViewReport,
            path: "/admin/report",
            hoverBorder: "hover:border-indigo-200",
            hoverShadow: "hover:shadow-indigo-500/5",
            topGradient: "group-hover:from-indigo-500 group-hover:to-blue-500",
            iconBox: "bg-indigo-50 border-indigo-100",
            iconCls: "fa-solid fa-list-check text-indigo-600 text-lg",
            title: "Activity Report",
            hoverTitle: "group-hover:text-indigo-700",
            description: "Inspect system audit logs, tracking who modified what details and when the changes occurred.",
            footerSubtitle: "Inspect Logs",
            footerCta: "View Report",
            ctaColor: "text-indigo-600"
        },
        {
            key: "expenses",
            visible: canReadExpenses,
            path: "/expenses",
            hoverBorder: "hover:border-blue-200",
            hoverShadow: "hover:shadow-blue-500/5",
            topGradient: "group-hover:from-blue-600 group-hover:to-emerald-500",
            iconBox: "bg-blue-50 border-blue-100",
            iconCls: "fa-solid fa-receipt text-blue-600 text-lg",
            title: "Expenses & Allowances",
            hoverTitle: "group-hover:text-blue-700",
            description: "Submit multi-line expense claims, upload receipts, check allowance balances, and track reimbursements.",
            footerSubtitle: "Claims & Payouts",
            footerCta: "Open Expenses",
            ctaColor: "text-blue-600"
        }
    ].filter((card) => card.visible);

    const greeting = getTimeGreeting();
    const todayLabel = new Date().toLocaleDateString([], {
        weekday: "long",
        month: "long",
        day: "numeric",
    });

    return (
        <div className="w-full max-w-7xl mx-auto py-8 sm:py-10 px-4 sm:px-6 lg:px-8 space-y-8">
            {/* Centered Greeting & Search Bar */}
            <section className="pt-2 pb-2 text-center space-y-5">
                <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-white/90 tracking-wide drop-shadow-xs">
                        {todayLabel}
                    </p>
                    <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.28)]">
                        {greeting}, {user.name || "User"}
                    </h1>
                </div>

                <DashboardSearchBar user={user} isAdmin={isAdmin} isDeveloper={isDeveloper} />
            </section>

            {/* Unacknowledged Announcements Alert */}
            {canAnnouncements && unacknowledgedCount > 0 && (
                <div className="p-4 rounded-2xl bg-amber-50/90 border border-amber-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs animate-in fade-in">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 text-base shadow-sm">
                            <i className="fa-solid fa-signature"></i>
                        </div>
                        <div>
                            <div className="text-xs font-bold text-amber-900">
                                {unacknowledgedCount} Announcement{unacknowledgedCount > 1 ? "s" : ""} Require Your Confirmation
                            </div>
                            <div className="text-xs text-amber-700">
                                Please review and confirm reading official corporate policy or urgent updates.
                            </div>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => navigate("/announcements")}
                        className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors shrink-0 cursor-pointer flex items-center gap-2"
                    >
                        <span>Review &amp; Confirm</span>
                        <i className="fa-solid fa-arrow-right text-[10px]"></i>
                    </button>
                </div>
            )}

            {/* Pending Polls & Surveys Alert */}
            {canPolls && pendingPollsCount > 0 && (
                <div className="p-4 rounded-2xl bg-teal-50/90 border border-teal-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs animate-in fade-in">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0 text-base shadow-sm">
                            <i className="fa-solid fa-square-poll-vertical"></i>
                        </div>
                        <div>
                            <div className="text-xs font-bold text-teal-900">
                                {pendingPollsCount} Active Poll{pendingPollsCount > 1 ? "s" : ""} &amp; Survey{pendingPollsCount > 1 ? "s" : ""} Awaiting Your Voice
                            </div>
                            <div className="text-xs text-teal-700">
                                Share your thoughts on team proposals, workplace culture, or participate in rapid pulse votes.
                            </div>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => navigate("/polls")}
                        className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors shrink-0 cursor-pointer flex items-center gap-2"
                    >
                        <span>Take Survey</span>
                        <i className="fa-solid fa-arrow-right text-[10px]"></i>
                    </button>
                </div>
            )}

            {/* My Work & Assigned to Me Section (Spec 24) */}
            {showMyWork && (
                <section aria-labelledby="my-work-heading">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 bg-white/80 backdrop-blur-md border border-white/60 rounded-2xl px-4 py-3 shadow-xs">
                        <div className="flex items-center gap-2.5">
                            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#17365D] to-[#2878C7] text-white flex items-center justify-center text-sm shadow-sm shadow-blue-500/20">
                                <i className="fa-solid fa-briefcase"></i>
                            </div>
                            <div>
                                <h2 id="my-work-heading" className="text-base sm:text-lg font-bold text-slate-800">
                                    My Work &amp; Assigned to Me
                                </h2>
                                <p className="text-xs text-slate-600">
                                    Your active assigned tasks, upcoming due items, and pending approvals
                                </p>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            {canTasks && (
                                <button
                                    type="button"
                                    onClick={() => navigate("/tasks")}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 transition-colors cursor-pointer"
                                >
                                    <i className="fa-solid fa-list-check text-[10px]"></i>
                                    <span>{myTasks.length} Assigned Task{myTasks.length === 1 ? "" : "s"}</span>
                                </button>
                            )}
                            {canReminders && (
                                <button
                                    type="button"
                                    onClick={() => navigate("/reminders")}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 transition-colors cursor-pointer"
                                >
                                    <i className="fa-solid fa-bell text-[10px]"></i>
                                    <span>{myReminders.length} Due Item{myReminders.length === 1 ? "" : "s"}</span>
                                </button>
                            )}
                            {canWorkflows && (
                                <button
                                    type="button"
                                    onClick={() => navigate("/workflows/inbox")}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 transition-colors cursor-pointer"
                                >
                                    <i className="fa-solid fa-inbox text-[10px]"></i>
                                    <span>{pendingApprovalsCount} Approval{pendingApprovalsCount === 1 ? "" : "s"}</span>
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={loadMyWork}
                                disabled={myWorkLoading}
                                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
                                title="Refresh My Work"
                            >
                                <i className={`fa-solid fa-rotate-right text-[10px] ${myWorkLoading ? "animate-spin" : ""}`}></i>
                                <span>Refresh</span>
                            </button>
                        </div>
                    </div>

                    <div className={`grid ${myWorkGridCls} gap-5`}>
                        {myWorkColumns.map((col) => (
                            <div key={col.key} className="rounded-2xl border border-white/70 bg-white/90 backdrop-blur-md shadow-sm flex flex-col justify-between overflow-hidden">
                                <div>
                                    <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/60">
                                        <div className="flex items-center gap-2">
                                            <span className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs ${col.iconCls}`}>
                                                <i className={col.icon}></i>
                                            </span>
                                            <h3 className="text-sm font-bold text-slate-800">{col.title}</h3>
                                        </div>
                                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${col.badgeCls}`}>
                                            {col.count}
                                        </span>
                                    </div>

                                    <div className="divide-y divide-slate-100">
                                        {myWorkLoading && col.items.length === 0 ? (
                                            <div className="p-6 text-center text-xs text-slate-400">
                                                {col.loadingText}
                                            </div>
                                        ) : col.items.length === 0 ? (
                                            <div className="p-6 text-center text-xs text-slate-400">
                                                {col.emptyText}
                                            </div>
                                        ) : (
                                            col.items.map((item) => (
                                                <button
                                                    key={col.getItemKey(item)}
                                                    type="button"
                                                    onClick={() => col.onItemClick(item)}
                                                    className="w-full text-left px-5 py-3 hover:bg-slate-50 transition-colors cursor-pointer flex flex-col gap-1.5"
                                                >
                                                    {col.renderItem(item)}
                                                </button>
                                            ))
                                        )}
                                    </div>
                                </div>

                                <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/40 flex items-center justify-between">
                                    <span className="text-[11px] text-slate-400">{col.footerLabel}</span>
                                    <button
                                        type="button"
                                        onClick={() => navigate(col.footerPath)}
                                        className="text-xs font-semibold text-[#0056cf] hover:underline inline-flex items-center gap-1 cursor-pointer"
                                    >
                                        <span>{col.footerCta}</span>
                                        <i className="fa-solid fa-arrow-right text-[10px]"></i>
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                </section>
            )}

            {/* Official Announcements & News Widget */}
            {canAnnouncements && (
            <section>
                <div className="flex items-center justify-between mb-4 bg-white/80 backdrop-blur-md border border-white/60 rounded-2xl px-4 py-3 shadow-xs">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-amber-500 to-orange-500 text-white flex items-center justify-center text-sm shadow-sm shadow-amber-500/20">
                            <i className="fa-solid fa-bullhorn"></i>
                        </div>
                        <div>
                            <h2 className="text-base sm:text-lg font-bold text-slate-800">
                                Company Announcements &amp; News
                            </h2>
                            <p className="text-xs text-slate-600">
                                Official updates, bulletins, and corporate notices targeted for you
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => navigate("/announcements")}
                        className="text-xs font-semibold text-[#0056cf] hover:underline flex items-center gap-1.5 cursor-pointer bg-blue-50/80 hover:bg-blue-50 px-3 py-1.5 rounded-xl border border-blue-100 transition-colors"
                    >
                        <span>View All Feed</span>
                        <i className="fa-solid fa-arrow-right text-[10px]"></i>
                    </button>
                </div>

                {recentAnnouncements.length === 0 ? (
                    <div className="p-6 rounded-2xl border border-white/70 bg-white/90 backdrop-blur-md text-center text-xs text-slate-500 shadow-sm">
                        No active announcements published for your team or department right now.
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                        {recentAnnouncements.map((a) => {
                            const cat = getCategoryTheme(a.category);
                            return (
                                <div
                                    key={a.id}
                                    onClick={() => setSelectedAnnouncement(a)}
                                    className={`group relative flex flex-col justify-between p-5 rounded-2xl border border-white/70 bg-white/90 backdrop-blur-md ${cat.card.hoverBorder} transition-all duration-300 cursor-pointer hover:-translate-y-1 overflow-hidden shadow-sm`}
                                >
                                    {/* Top Category Color Accent Strip */}
                                    <div className={`absolute top-0 left-0 right-0 h-1.5 ${cat.card.accentBar}`} />

                                    <div className="space-y-3 pt-0.5">
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                {/* Distinct Category Badge */}
                                                <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${cat.card.badge}`}>
                                                    <i className={`${cat.icon} text-[10px]`}></i>
                                                    <span>{cat.label}</span>
                                                </span>
                                                {priorityBadge(a.priority)}
                                                {a.is_pinned && (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                                        <i className="fa-solid fa-thumbtack text-[9px]"></i>
                                                        Pinned
                                                    </span>
                                                )}
                                            </div>

                                            <span className="text-[11px] text-slate-400 shrink-0">
                                                {new Date(a.publish_at).toLocaleDateString([], {
                                                    month: "short",
                                                    day: "numeric"
                                                })}
                                            </span>
                                        </div>

                                        <h3 className="text-sm sm:text-base font-bold text-slate-900 group-hover:text-slate-950 transition-colors line-clamp-2 leading-snug">
                                            {a.title}
                                        </h3>

                                        <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                                            {a.summary || a.content}
                                        </p>
                                    </div>

                                    <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                                        <div className="flex items-center gap-1.5">
                                            <div className={`w-5 h-5 rounded-full flex items-center justify-center font-bold text-[9px] ${cat.card.iconBox}`}>
                                                {(a.creator_name || "U").charAt(0).toUpperCase()}
                                            </div>
                                            <span className="truncate max-w-[100px] text-slate-600 font-medium">{a.creator_name}</span>
                                        </div>

                                        <div>
                                            {a.requires_acknowledgement ? (
                                                Number(a.created_by) === Number(user.id) ? (
                                                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full">
                                                        <i className="fa-solid fa-feather text-[9px] text-[#0056cf]"></i>
                                                        Author
                                                    </span>
                                                ) : a.acknowledged_by_me ? (
                                                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                                                        <i className="fa-solid fa-check text-[9px]"></i>
                                                        Confirmed
                                                    </span>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleAcknowledge(a.id);
                                                        }}
                                                        disabled={isAcknowledging}
                                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-100 hover:bg-amber-200 px-2.5 py-0.5 rounded-full transition-colors cursor-pointer shadow-xs"
                                                    >
                                                        <i className="fa-solid fa-signature text-[10px]"></i>
                                                        Confirm Now
                                                    </button>
                                                )
                                            ) : (
                                                <span className={`text-[11px] font-semibold group-hover:translate-x-0.5 transition-transform flex items-center gap-1 ${cat.card.linkText}`}>
                                                    Read Notice
                                                    <i className="fa-solid fa-arrow-right text-[9px]"></i>
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </section>
            )}

            {/* Quick Access Grid */}
            <section>
                <div className="flex items-center justify-between mb-4 bg-white/80 backdrop-blur-md border border-white/60 rounded-2xl px-4 py-3 shadow-xs">
                    <div>
                        <h2 className="text-base sm:text-lg font-bold text-slate-800">
                            Quick Access
                        </h2>
                        <p className="text-xs text-slate-600">
                            Jump directly to key workspace tools and administration screens
                        </p>
                    </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                    {quickActionCards.map((card) => (
                        <div
                            key={card.key}
                            onClick={() => navigate(card.path)}
                            className={`group relative flex flex-col justify-between p-5 rounded-2xl border border-white/70 bg-white/90 backdrop-blur-md ${card.hoverBorder} hover:shadow-md ${card.hoverShadow} transition-all duration-200 cursor-pointer hover:-translate-y-0.5 overflow-hidden shadow-sm`}
                        >
                            <div className={`absolute top-0 left-0 w-full h-1 bg-transparent group-hover:bg-gradient-to-r ${card.topGradient} transition-all duration-200`} />
                            <div>
                                <div className={`w-10 h-10 rounded-xl border flex items-center justify-center mb-3.5 group-hover:scale-105 transition-transform ${card.iconBox}`}>
                                    <i className={card.iconCls}></i>
                                </div>
                                <h3 className={`text-sm font-bold text-slate-800 mb-1.5 transition-colors ${card.hoverTitle}`}>
                                    {card.title}
                                </h3>
                                <p className="text-slate-500 text-xs leading-relaxed line-clamp-3">
                                    {card.description}
                                </p>
                            </div>
                            <div className="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
                                <span>{card.footerSubtitle}</span>
                                <span className={`${card.ctaColor} font-bold group-hover:translate-x-1 transition-transform flex items-center gap-1`}>
                                    {card.footerCta}
                                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-3.5 h-3.5">
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3" />
                                    </svg>
                                </span>
                            </div>
                        </div>
                    ))}
                </div>
            </section>

            {/* View Full Announcement Modal */}
            {selectedAnnouncement && (
                <ViewAnnouncementModal
                    announcement={selectedAnnouncement}
                    onClose={() => setSelectedAnnouncement(null)}
                    onAcknowledge={handleAcknowledge}
                    isAcknowledging={isAcknowledging}
                    isAdmin={isAdmin}
                    currentUser={user}
                    onViewRecorded={(id, newViewsCount) => {
                        setRecentAnnouncements(prev =>
                            prev.map(a =>
                                a.id === id
                                    ? {
                                          ...a,
                                          viewed_by_me: true,
                                          views_count: newViewsCount
                                      }
                                    : a
                            )
                        );
                    }}
                />
            )}
        </div>
    );
}
