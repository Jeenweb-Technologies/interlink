import { useMemo, useEffect, useState, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { usePermission } from "../../context/PermissionContext";
import { getAnnouncements, acknowledgeAnnouncement } from "../../api/announcementApi";
import { getPollStats } from "../../api/pollApi";
import {
    getDashboardPreferences,
    saveDashboardPreferences,
    resetDashboardPreferences,
    uploadDashboardBackground,
    resetDashboardBackground
} from "../../api/dashboardApi";
import ViewAnnouncementModal from "../announcements/ViewAnnouncementModal";
import DashboardSearchBar from "../../components/layout/DashboardSearchBar";
import CustomizeDashboardModal from "../../components/dashboard/CustomizeDashboardModal";
import { ThemedButton } from "../../components/ui/ThemedControls";
import {
    buildDefaultLayout,
    mergeUserLayout
} from "../../components/dashboard/widgetRegistry";

import MyTasksWidget from "../../components/dashboard/widgets/MyTasksWidget";
import ProjectsOverviewWidget from "../../components/dashboard/widgets/ProjectsOverviewWidget";
import AgendaEventsWidget from "../../components/dashboard/widgets/AgendaEventsWidget";
import TimeTrackerWidget from "../../components/dashboard/widgets/TimeTrackerWidget";
import QuickNotesWidget from "../../components/dashboard/widgets/QuickNotesWidget";
import RecentActivityWidget from "../../components/dashboard/widgets/RecentActivityWidget";
import AnnouncementsWidget from "../../components/dashboard/widgets/AnnouncementsWidget";
import ApprovalsWidget from "../../components/dashboard/widgets/ApprovalsWidget";
import RemindersBookmarksWidget from "../../components/dashboard/widgets/RemindersBookmarksWidget";
import TaskAnalyticsWidget from "../../components/dashboard/widgets/TaskAnalyticsWidget";
import TicketsSummaryWidget from "../../components/dashboard/widgets/TicketsSummaryWidget";

const getTimeGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    return "Good evening";
};

export default function UserHome() {
    const navigate = useNavigate();
    const { hasPermission, hasModule } = usePermission();
    const user = useMemo(() => JSON.parse(localStorage.getItem("user") || "{}"), []);
    const activeCompanyId = localStorage.getItem("active_company_id") || user.company_id || "1";

    const isDeveloper = user.role === "developer" || user.role === "super_admin" || user.role === "super admin";
    const isAdmin = (user.role === "admin" || user.role === "super admin") && !isDeveloper;

    const canAnnouncements = hasModule("announcements") && (isAdmin || hasPermission("announcements", "read"));
    const canPolls = hasModule("polls") && (isAdmin || hasPermission("polls", "read"));
    const canTasks = hasModule("tasks") && (isAdmin || hasPermission("tasks", "read"));
    const canWriteTasks = hasModule("tasks") && (isAdmin || hasPermission("tasks", "write"));
    const canProjects = hasModule("projects") && (isAdmin || hasPermission("projects", "read"));
    const canWriteNotes = hasModule("notes") && (isAdmin || hasPermission("notes", "write"));
    const canReminders = hasModule("reminders") && (isAdmin || hasPermission("reminders", "read"));
    const canWorkflows = hasModule("workflows") && (isAdmin || hasPermission("workflows", "read"));
    const canTimesheets = hasModule("timesheets") && (isAdmin || hasPermission("timesheets", "read"));
    const canAttendance = hasModule("attendance") && (isAdmin || hasPermission("attendance", "read"));
    const canCalendar = hasModule("calendar") && (isAdmin || hasPermission("calendar", "read"));
    const canTickets = hasModule("tickets") && (isAdmin || hasPermission("tickets", "read"));

    const permCtx = useMemo(
        () => ({ isAdmin, hasModule, hasPermission }),
        [isAdmin, hasModule, hasPermission]
    );

    const cacheKey = `interlink_dash_layout_${user.id || "anon"}_${activeCompanyId}`;

    const [layout, setLayout] = useState(() => {
        try {
            const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
            return mergeUserLayout(cached, permCtx);
        } catch {
            return buildDefaultLayout(permCtx);
        }
    });

    const [customizeOpen, setCustomizeOpen] = useState(false);
    const [customizeMode, setCustomizeMode] = useState(false);
    const [savingLayout, setSavingLayout] = useState(false);
    const [refreshSignal, setRefreshSignal] = useState(0);

    // Quick Add menu state
    const [quickAddOpen, setQuickAddOpen] = useState(false);
    const quickAddRef = useRef(null);

    // Background image upload state
    const [bgMenuOpen, setBgMenuOpen] = useState(false);
    const [uploadingBg, setUploadingBg] = useState(false);
    const bgMenuRef = useRef(null);
    const bgInputRef = useRef(null);

    // Announcements & Polls state
    const [recentAnnouncements, setRecentAnnouncements] = useState([]);
    const [announcementsLoading, setAnnouncementsLoading] = useState(false);
    const [unacknowledgedCount, setUnacknowledgedCount] = useState(0);
    const [pendingPollsCount, setPendingPollsCount] = useState(0);
    const [selectedAnnouncement, setSelectedAnnouncement] = useState(null);
    const [isAcknowledging, setIsAcknowledging] = useState(false);

    // Aggregated KPI summary state updated by widgets
    const [taskStats, setTaskStats] = useState({ activeCount: 0, overdueCount: 0, todayCount: 0 });
    const [agendaStats, setAgendaStats] = useState({ todayCount: 0 });
    const [timeStats, setTimeStats] = useState({ hasActiveTimer: false, weeklyHours: 0 });
    const [approvalStats, setApprovalStats] = useState({ pendingCount: 0 });

    const handleTaskStatsChange = useCallback((stats) => setTaskStats(stats), []);
    const handleAgendaStatsChange = useCallback((stats) => setAgendaStats(stats), []);
    const handleTimeStatsChange = useCallback((stats) => setTimeStats(stats), []);
    const handleApprovalStatsChange = useCallback((stats) => setApprovalStats(stats), []);

    // Close Quick Add & Background dropdowns on outside click
    useEffect(() => {
        const handleOutside = (e) => {
            if (quickAddRef.current && !quickAddRef.current.contains(e.target)) {
                setQuickAddOpen(false);
            }
            if (bgMenuRef.current && !bgMenuRef.current.contains(e.target)) {
                setBgMenuOpen(false);
            }
        };
        document.addEventListener("mousedown", handleOutside);
        return () => document.removeEventListener("mousedown", handleOutside);
    }, []);

    // Sync layout preferences from backend
    useEffect(() => {
        if (isDeveloper) return;
        let active = true;
        getDashboardPreferences()
            .then((res) => {
                if (!active) return;
                if (res.data?.success) {
                    const merged = mergeUserLayout(res.data.data, permCtx);
                    setLayout(merged);
                    try {
                        localStorage.setItem(cacheKey, JSON.stringify(merged));
                    } catch {
                        // ignore storage quota errors
                    }
                }
            })
            .catch(() => {
                // fall back silently to cached/default layout
            });
        return () => {
            active = false;
        };
    }, [isDeveloper, permCtx, cacheKey]);

    const loadAnnouncementsAndPolls = useCallback(() => {
        if (canAnnouncements) {
            setAnnouncementsLoading(true);
            getAnnouncements({ is_archived: false })
                .then((res) => {
                    if (res.data?.success) {
                        const list = res.data.announcements || [];
                        setRecentAnnouncements(list.slice(0, 4));
                        const unack = list.filter(
                            (a) =>
                                a.requires_acknowledgement &&
                                !a.acknowledged_by_me &&
                                Number(a.created_by) !== Number(user.id)
                        ).length;
                        setUnacknowledgedCount(unack);
                    }
                })
                .catch(() => {})
                .finally(() => setAnnouncementsLoading(false));
        }

        if (canPolls) {
            getPollStats()
                .then((res) => {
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
        const timer = setTimeout(() => {
            loadAnnouncementsAndPolls();
        }, 0);
        return () => clearTimeout(timer);
    }, [isDeveloper, navigate, loadAnnouncementsAndPolls, refreshSignal]);

    const persistLayout = useCallback(
        async (nextLayout, showToast = false) => {
            setLayout(nextLayout);
            try {
                localStorage.setItem(cacheKey, JSON.stringify(nextLayout));
            } catch {
                // ignore
            }
            setSavingLayout(true);
            try {
                await saveDashboardPreferences(nextLayout);
                if (showToast) toast.success("Dashboard layout saved");
            } catch {
                if (showToast) toast.error("Could not sync layout to server");
            } finally {
                setSavingLayout(false);
            }
        },
        [cacheKey]
    );

    const handleResetLayout = async () => {
        const defaults = buildDefaultLayout(permCtx);
        setSavingLayout(true);
        try {
            await resetDashboardPreferences();
            setLayout(defaults);
            localStorage.removeItem(cacheKey);
            window.dispatchEvent(new CustomEvent("dashboard-background-change", { detail: { backgroundImage: null } }));
            setCustomizeOpen(false);
            toast.success("Dashboard reset to default");
        } catch {
            toast.error("Failed to reset layout");
        } finally {
            setSavingLayout(false);
        }
    };

    const handleBgFileChange = async (e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;

        const allowedTypes = ["image/png", "image/jpeg", "image/webp", "image/gif"];
        if (!allowedTypes.includes(file.type)) {
            toast.error("Please select a PNG, JPG, WEBP, or GIF image.");
            return;
        }
        if (file.size > 8 * 1024 * 1024) {
            toast.error("Image size must be 8 MB or less.");
            return;
        }

        setUploadingBg(true);
        try {
            const res = await uploadDashboardBackground(file);
            if (res.data?.success) {
                const nextBg = res.data.backgroundImage || null;
                setLayout((prev) => {
                    const next = { ...prev, backgroundImage: nextBg };
                    try {
                        localStorage.setItem(cacheKey, JSON.stringify(next));
                    } catch {
                        // ignore
                    }
                    return next;
                });
                window.dispatchEvent(
                    new CustomEvent("dashboard-background-change", { detail: { backgroundImage: nextBg } })
                );
                toast.success("Background image updated");
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to upload background image");
        } finally {
            setUploadingBg(false);
        }
    };

    const handleResetBg = async () => {
        setBgMenuOpen(false);
        setUploadingBg(true);
        try {
            const res = await resetDashboardBackground();
            if (res.data?.success) {
                setLayout((prev) => {
                    const next = { ...prev, backgroundImage: null };
                    try {
                        localStorage.setItem(cacheKey, JSON.stringify(next));
                    } catch {
                        // ignore
                    }
                    return next;
                });
                window.dispatchEvent(
                    new CustomEvent("dashboard-background-change", { detail: { backgroundImage: null } })
                );
                toast.success("Background reset to default");
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to reset background");
        } finally {
            setUploadingBg(false);
        }
    };

    const handleToggleCollapse = (widgetKey) => {
        const next = {
            ...layout,
            widgets: layout.widgets.map((w) =>
                w.key === widgetKey ? { ...w, collapsed: !w.collapsed } : w
            )
        };
        persistLayout(next, false);
    };

    const handleHideWidget = (widgetKey) => {
        const next = {
            ...layout,
            widgets: layout.widgets.map((w) =>
                w.key === widgetKey ? { ...w, visible: false } : w
            )
        };
        persistLayout(next, false);
        toast.success("Widget hidden. Re-enable anytime in Customize.");
    };

    const handleToggleSpan = (widgetKey) => {
        const next = {
            ...layout,
            widgets: layout.widgets.map((w) =>
                w.key === widgetKey ? { ...w, span: w.span === 2 ? 1 : 2 } : w
            )
        };
        persistLayout(next, false);
    };

    const handleAcknowledge = async (announcementId) => {
        setIsAcknowledging(true);
        try {
            const res = await acknowledgeAnnouncement(announcementId);
            if (res.data.success) {
                toast.success("Acknowledgement recorded");
                setRecentAnnouncements((prev) =>
                    prev.map((a) =>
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
                setSelectedAnnouncement((prev) =>
                    prev && prev.id === announcementId
                        ? {
                              ...prev,
                              acknowledged_by_me: true,
                              my_acknowledged_at: new Date().toISOString(),
                              acknowledgements_count: (prev.acknowledgements_count || 0) + 1
                          }
                        : prev
                );
                setUnacknowledgedCount((prev) => Math.max(0, prev - 1));
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to acknowledge");
        } finally {
            setIsAcknowledging(false);
        }
    };

    const quickAddItems = useMemo(
        () =>
            [
                { label: "New Task", icon: "fa-solid fa-list-check text-blue-600", path: "/tasks?new=1", visible: canWriteTasks },
                { label: "New Project", icon: "fa-solid fa-diagram-project text-indigo-600", path: "/projects", visible: canProjects && (isAdmin || hasPermission("projects", "write")) },
                { label: "New Note", icon: "fa-solid fa-note-sticky text-amber-600", path: "/notes", visible: canWriteNotes },
                { label: "Schedule Event", icon: "fa-solid fa-calendar-plus text-sky-600", path: "/calendar", visible: canCalendar },
                { label: "New Reminder", icon: "fa-solid fa-bell text-rose-600", path: "/reminders", visible: canReminders },
                { label: "New Ticket", icon: "fa-solid fa-ticket text-emerald-600", path: "/tickets/new", visible: canTickets }
            ].filter((item) => item.visible),
        [canWriteTasks, canProjects, isAdmin, hasPermission, canWriteNotes, canCalendar, canReminders, canTickets]
    );

    const visibleWidgets = useMemo(
        () => (layout?.widgets || []).filter((w) => w.visible).sort((a, b) => a.order - b.order),
        [layout]
    );

    const renderWidget = (w) => {
        const shellProps = {
            span: w.span,
            collapsed: w.collapsed,
            customizeMode,
            onToggleCollapse: () => handleToggleCollapse(w.key),
            onHide: () => handleHideWidget(w.key),
            onToggleSpan: () => handleToggleSpan(w.key)
        };

        switch (w.key) {
            case "my_tasks":
                return (
                    <MyTasksWidget
                        key={w.key}
                        user={user}
                        canWriteTask={canWriteTasks}
                        shellProps={shellProps}
                        refreshSignal={refreshSignal}
                        onStatsChange={handleTaskStatsChange}
                    />
                );
            case "projects_overview":
                return (
                    <ProjectsOverviewWidget
                        key={w.key}
                        shellProps={shellProps}
                        refreshSignal={refreshSignal}
                    />
                );
            case "agenda_events":
                return (
                    <AgendaEventsWidget
                        key={w.key}
                        shellProps={shellProps}
                        refreshSignal={refreshSignal}
                        onStatsChange={handleAgendaStatsChange}
                    />
                );
            case "time_tracker":
                return (
                    <TimeTrackerWidget
                        key={w.key}
                        user={user}
                        canTasks={canTasks}
                        canTimesheets={canTimesheets}
                        canAttendance={canAttendance}
                        shellProps={shellProps}
                        refreshSignal={refreshSignal}
                        onStatsChange={handleTimeStatsChange}
                    />
                );
            case "sticky_notes":
                return (
                    <QuickNotesWidget
                        key={w.key}
                        canWriteNotes={canWriteNotes}
                        shellProps={shellProps}
                        refreshSignal={refreshSignal}
                    />
                );
            case "recent_activity":
                return (
                    <RecentActivityWidget
                        key={w.key}
                        shellProps={shellProps}
                        refreshSignal={refreshSignal}
                    />
                );
            case "announcements":
                return (
                    <AnnouncementsWidget
                        key={w.key}
                        user={user}
                        announcements={recentAnnouncements}
                        loading={announcementsLoading}
                        onRefresh={loadAnnouncementsAndPolls}
                        onSelectAnnouncement={setSelectedAnnouncement}
                        onAcknowledge={handleAcknowledge}
                        isAcknowledging={isAcknowledging}
                        shellProps={shellProps}
                    />
                );
            case "approvals_inbox":
                return (
                    <ApprovalsWidget
                        key={w.key}
                        shellProps={shellProps}
                        refreshSignal={refreshSignal}
                        onStatsChange={handleApprovalStatsChange}
                    />
                );
            case "reminders":
                return (
                    <RemindersBookmarksWidget
                        key={w.key}
                        canReminders={canReminders}
                        bookmarks={layout?.bookmarks || []}
                        shellProps={shellProps}
                        refreshSignal={refreshSignal}
                    />
                );
            case "task_breakdown":
                return (
                    <TaskAnalyticsWidget
                        key={w.key}
                        shellProps={shellProps}
                        refreshSignal={refreshSignal}
                    />
                );
            case "tickets_queue":
                return (
                    <TicketsSummaryWidget
                        key={w.key}
                        shellProps={shellProps}
                        refreshSignal={refreshSignal}
                    />
                );
            default:
                return null;
        }
    };

    const greeting = getTimeGreeting();
    const todayLabel = new Date().toLocaleDateString([], {
        weekday: "long",
        month: "long",
        day: "numeric"
    });

    return (
        <div className="relative w-full">
            {/* Top-Right Corner: Change Background Button */}
            <div className="absolute top-3 right-3 sm:top-4 sm:right-6 z-20" ref={bgMenuRef}>
                <input
                    ref={bgInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={handleBgFileChange}
                />
                <button
                    type="button"
                    disabled={uploadingBg}
                    onClick={() => {
                        if (layout?.backgroundImage) {
                            setBgMenuOpen((v) => !v);
                        } else {
                            bgInputRef.current?.click();
                        }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-900/35 hover:bg-slate-900/50 backdrop-blur-md text-white border border-white/25 text-xs font-medium shadow-sm transition-all cursor-pointer disabled:opacity-60"
                    title="Change dashboard background image"
                >
                    <i className={`fa-solid ${uploadingBg ? "fa-spinner fa-spin" : "fa-image"} text-[11px]`}></i>
                    <span>{uploadingBg ? "Uploading..." : "Change Background"}</span>
                </button>
                {bgMenuOpen && layout?.backgroundImage && (
                    <div className="absolute right-0 mt-2 w-44 rounded-xl bg-white border border-slate-200 shadow-xl py-1.5 z-30">
                        <button
                            type="button"
                            onClick={() => {
                                setBgMenuOpen(false);
                                bgInputRef.current?.click();
                            }}
                            className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                        >
                            <i className="fa-solid fa-upload text-slate-500 w-3.5 text-center"></i>
                            <span>Upload New Image</span>
                        </button>
                        <button
                            type="button"
                            onClick={handleResetBg}
                            className="w-full px-3.5 py-2 text-left text-xs font-medium text-rose-600 hover:bg-rose-50 flex items-center gap-2.5 cursor-pointer"
                        >
                            <i className="fa-solid fa-rotate-left w-3.5 text-center"></i>
                            <span>Reset to Default</span>
                        </button>
                    </div>
                )}
            </div>

            <div className="w-full max-w-7xl mx-auto py-6 sm:py-8 px-4 sm:px-6 lg:px-8 space-y-6">
            {/* Centered Greeting & Spotlight Search */}
            <section className="pt-1 pb-1 text-center space-y-4">
                <div className="space-y-1">
                    <p className="text-xs font-semibold text-white/90 tracking-wide drop-shadow-xs">
                        {todayLabel}
                    </p>
                    <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.28)]">
                        {greeting}, {user.name || "User"}
                    </h1>
                </div>

                <DashboardSearchBar user={user} isAdmin={isAdmin} isDeveloper={isDeveloper} />
            </section>

            {/* ProofHub-Style Summary KPI & Customization Bar */}
            <section className="bg-white border border-slate-200/90 rounded-lg px-4 py-3 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                {/* Summary KPI Pills */}
                <div className="flex flex-wrap items-center gap-2">
                    {canTasks && (
                        <>
                            <ThemedButton
                                variant="soft"
                                tone="accent"
                                onClick={() => navigate("/tasks")}
                                className="hover:brightness-95"
                            >
                                <i className="fa-solid fa-list-check text-[11px]"></i>
                                <span>{taskStats.activeCount} Active Tasks</span>
                            </ThemedButton>
                            {taskStats.overdueCount > 0 && (
                                <ThemedButton
                                    variant="soft"
                                    tone="rose"
                                    onClick={() => navigate("/tasks")}
                                >
                                    <i className="fa-solid fa-triangle-exclamation text-[11px]"></i>
                                    <span>{taskStats.overdueCount} Overdue</span>
                                </ThemedButton>
                            )}
                        </>
                    )}
                    {canCalendar && (
                        <ThemedButton
                            variant="soft"
                            tone="sky"
                            onClick={() => navigate("/calendar")}
                        >
                            <i className="fa-solid fa-calendar-day text-[11px]"></i>
                            <span>{agendaStats.todayCount} Today</span>
                        </ThemedButton>
                    )}
                    {(canTasks || canTimesheets) && (
                        <ThemedButton
                            variant="soft"
                            tone="emerald"
                            onClick={() => navigate(canTimesheets ? "/timesheets" : "/tasks")}
                            className={timeStats.hasActiveTimer ? "!bg-emerald-100 !text-emerald-800 !border-emerald-300" : ""}
                        >
                            <i className={`fa-solid fa-stopwatch text-[11px] ${timeStats.hasActiveTimer ? "animate-pulse" : ""}`}></i>
                            <span>
                                {timeStats.hasActiveTimer
                                    ? "Timer Running"
                                    : `${Number(timeStats.weeklyHours || 0).toFixed(1)}h This Week`}
                            </span>
                        </ThemedButton>
                    )}
                    {canWorkflows && (
                        <ThemedButton
                            variant="soft"
                            tone="indigo"
                            onClick={() => navigate("/workflows/inbox")}
                        >
                            <i className="fa-solid fa-stamp text-[11px]"></i>
                            <span>{approvalStats.pendingCount} Approvals</span>
                        </ThemedButton>
                    )}
                </div>

                {/* Dashboard Controls: + Quick Add, Edit Mode, Customize, Refresh */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {quickAddItems.length > 0 && (
                        <div className="relative" ref={quickAddRef}>
                            <ThemedButton
                                variant="primary"
                                onClick={() => setQuickAddOpen((v) => !v)}
                                className="px-3.5"
                            >
                                <i className="fa-solid fa-plus text-[10px]"></i>
                                <span>Quick Add</span>
                            </ThemedButton>
                            {quickAddOpen && (
                                <div className="absolute right-0 mt-2 w-48 rounded-xl bg-white border border-slate-200 shadow-xl py-1.5 z-30">
                                    {quickAddItems.map((item) => (
                                        <button
                                            key={item.label}
                                            type="button"
                                            onClick={() => {
                                                setQuickAddOpen(false);
                                                navigate(item.path);
                                            }}
                                            className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                                        >
                                            <i className={`${item.icon} w-4 text-center`}></i>
                                            <span>{item.label}</span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    <ThemedButton
                        variant="secondary"
                        active={customizeMode}
                        onClick={() => setCustomizeMode((v) => !v)}
                        title="Toggle inline resize & hide controls"
                    >
                        <i className="fa-solid fa-pen-to-square text-[11px]"></i>
                        <span>{customizeMode ? "Done Editing" : "Edit Cards"}</span>
                    </ThemedButton>

                    <ThemedButton
                        variant="secondary"
                        onClick={() => setCustomizeOpen(true)}
                    >
                        <i className="fa-solid fa-sliders text-[11px] org-accent-text"></i>
                        <span>Customize</span>
                    </ThemedButton>

                    <ThemedButton
                        variant="secondary"
                        onClick={() => setRefreshSignal((s) => s + 1)}
                        className="text-slate-600"
                        title="Refresh all widgets"
                    >
                        <i className="fa-solid fa-rotate-right text-[11px]"></i>
                        <span className="hidden sm:inline">Refresh</span>
                    </ThemedButton>
                </div>
            </section>

            {/* Unacknowledged Announcements Alert */}
            {canAnnouncements && unacknowledgedCount > 0 && (
                <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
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
                    <ThemedButton
                        variant="semantic"
                        tone="amber"
                        size="md"
                        onClick={() => navigate("/announcements")}
                        className="shrink-0"
                    >
                        <span>Review &amp; Confirm</span>
                        <i className="fa-solid fa-arrow-right text-[10px]"></i>
                    </ThemedButton>
                </div>
            )}

            {/* Pending Polls & Surveys Alert */}
            {canPolls && pendingPollsCount > 0 && (
                <div className="p-4 rounded-lg bg-teal-50 border border-teal-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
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
                    <ThemedButton
                        variant="semantic"
                        tone="teal"
                        size="md"
                        onClick={() => navigate("/polls")}
                        className="shrink-0"
                    >
                        <span>Take Survey</span>
                        <i className="fa-solid fa-arrow-right text-[10px]"></i>
                    </ThemedButton>
                </div>
            )}

            {/* Customizable ProofHub-Style Widget Grid */}
            {visibleWidgets.length === 0 ? (
                <div className="p-10 rounded-lg border border-slate-200 bg-white text-center space-y-3 shadow-sm">
                    <div className="w-12 h-12 rounded-2xl org-accent-icon-box flex items-center justify-center mx-auto text-lg">
                        <i className="fa-solid fa-sliders"></i>
                    </div>
                    <h2 className="text-sm font-bold text-slate-800">All dashboard widgets are hidden</h2>
                    <p className="text-xs text-slate-500">
                        Open Customize to enable widgets or restore the default layout.
                    </p>
                    <ThemedButton
                        variant="primary"
                        size="md"
                        onClick={() => setCustomizeOpen(true)}
                    >
                        Customize Widgets
                    </ThemedButton>
                </div>
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 grid-flow-dense gap-5 items-stretch">
                    {visibleWidgets.map(renderWidget)}
                </div>
            )}

            {/* Customize Widgets Modal */}
            <CustomizeDashboardModal
                isOpen={customizeOpen}
                layout={layout}
                saving={savingLayout}
                onClose={() => setCustomizeOpen(false)}
                onSave={async (nextLayout) => {
                    await persistLayout(nextLayout, true);
                    setCustomizeOpen(false);
                }}
                onReset={handleResetLayout}
            />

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
                        setRecentAnnouncements((prev) =>
                            prev.map((a) =>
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
        </div>
    );
}
