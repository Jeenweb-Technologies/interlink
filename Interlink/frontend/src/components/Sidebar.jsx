import React, { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate, useLocation, Outlet } from "react-router-dom";
import { logoutUser } from "../api/authApi";
import { getCompanies, switchCompany } from "../api/companyApi";
import { usePermission } from "../context/PermissionContext";
import { searchAllRecords } from "../api/searchApi";
import { getProjects } from "../api/projectApi";
import { getTasks } from "../api/taskApi";
import { getAnnouncementStats } from "../api/announcementApi";
import { getPollStats } from "../api/pollApi";
import { getWorkflowInbox } from "../api/workflowApi";
import { getConversations } from "../api/chatApi";
import {
    getNotifications,
    markNotificationRead,
    markAllNotificationsRead
} from "../api/notificationApi";
import Footer from "./Footer";
import interlinkLogoImg from "../assets/myInterlink (1).png";
import interlinkFaviconImg from "../assets/myInterlink (2).png";

// ─── Self-Contained Interlink Logo (Light Mode & Dark Mode Support) ────────────
export function InterlinkLogo({
    size = "md",
    showText = true,
    light = false,
    className = "",
    subtitle = null
}) {
    const sizes = {
        sm: { logo: "h-7 w-[140px]", mark: "w-8 h-8" },
        md: { logo: "h-8 sm:h-9 w-[160px] sm:w-[180px]", mark: "w-10 h-10" },
        lg: { logo: "h-11 w-[220px]", mark: "w-12 h-12" },
        xl: { logo: "h-14 w-[280px]", mark: "w-16 h-16" },
    };

    const s = sizes[size] || sizes.md;

    return (
        <div className={`inline-flex flex-col select-none ${className}`}>
            {showText ? (
                <div className={light ? "bg-white/95 rounded-2xl px-3.5 py-1.5 shadow-sm inline-flex items-center justify-center" : "inline-flex items-center"}>
                    <div className={`relative ${s.logo} shrink-0 overflow-hidden flex items-center justify-center transition-transform duration-300 hover:scale-[1.02]`}>
                        <img
                            src={interlinkLogoImg}
                            alt="MyInterlink"
                            className="w-full h-full object-cover object-center scale-[1.12]"
                        />
                    </div>
                </div>
            ) : (
                <div className={`relative ${s.mark} shrink-0 overflow-hidden rounded-xl flex items-center justify-center transition-transform duration-300 hover:scale-105`}>
                    <img
                        src={interlinkFaviconImg}
                        alt="MyInterlink"
                        className="w-full h-full object-cover object-center scale-[1.75]"
                    />
                </div>
            )}

            {subtitle && (
                <span className="text-[9px] font-bold tracking-[0.2em] text-slate-400 uppercase mt-1">
                    {subtitle}
                </span>
            )}
        </div>
    );
}

// ─── Header with Light-Mode Logo, Universal Record Search Dropdown & Notification ───
export function TopBar({
    onMenuClick = () => { },
    companies: companiesProp,
    activeCompanyId: activeCompanyIdProp,
    onCompanyChange: onCompanyChangeProp
}) {
    const navigate = useNavigate();
    const location = useLocation();
    const user = JSON.parse(localStorage.getItem("user") || "{}");
    const { hasPermission, hasModule, loading: permissionLoading } = usePermission();
    const isDeveloper = user.role === "super_admin" || user.role === "super admin" || user.role === "developer";
    const isAdmin = (user.role === "admin" || user.role === "super admin") && !isDeveloper;

    const [isProfileOpen, setIsProfileOpen] = useState(false);
    const [isNotificationOpen, setIsNotificationOpen] = useState(false);
    const [notifications, setNotifications] = useState([]);
    const [unreadNotifCount, setUnreadNotifCount] = useState(0);
    const [loadingNotifications, setLoadingNotifications] = useState(false);

    // Search state
    const [searchQuery, setSearchQuery] = useState("");
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const [loadingSearch, setLoadingSearch] = useState(false);
    const [searchResults, setSearchResults] = useState({
        projects: [],
        tasks: [],
        tickets: [],
        notes: [],
        users: [],
        documents: [],
        user_types: [],
        audit_logs: []
    });
    const [searchTotal, setSearchTotal] = useState(0);
    const [recentSearches, setRecentSearches] = useState(() => {
        try {
            return JSON.parse(localStorage.getItem("interlink_recent_searches") || "[]");
        } catch {
            return [];
        }
    });

    // Company Switcher state (shared via DashboardLayout when provided)
    const [localCompanies, setLocalCompanies] = useState(user.companies || []);
    const [localActiveCompanyId, setLocalActiveCompanyId] = useState(
        localStorage.getItem("active_company_id") || user.company_id || "1"
    );
    const companies = companiesProp !== undefined ? companiesProp : localCompanies;
    const activeCompanyId = activeCompanyIdProp !== undefined ? activeCompanyIdProp : localActiveCompanyId;
    const [unackAnnouncementsCount, setUnackAnnouncementsCount] = useState(0);
    const [pendingPollsCount, setPendingPollsCount] = useState(0);

    const fetchNotifications = useCallback(async () => {
        if (!localStorage.getItem("token") || isDeveloper) return;
        setLoadingNotifications(true);
        try {
            const res = await getNotifications(25);
            if (res.data?.success) {
                setNotifications(res.data.data || []);
                setUnreadNotifCount(res.data.unreadCount || 0);
            }
        } catch (_) {
            // Silently ignore transient fetch errors in TopBar
        } finally {
            setLoadingNotifications(false);
        }
    }, []);

    useEffect(() => {
        fetchNotifications();
    }, [fetchNotifications, location.pathname]);

    useEffect(() => {
        const handleNotifUpdate = () => fetchNotifications();
        window.addEventListener("notification_updated", handleNotifUpdate);
        return () => window.removeEventListener("notification_updated", handleNotifUpdate);
    }, [fetchNotifications]);

    const handleNotificationClick = async (notif) => {
        if (!notif.is_read) {
            try {
                await markNotificationRead(notif.id);
                setNotifications((prev) =>
                    prev.map((n) => (n.id === notif.id ? { ...n, is_read: 1 } : n))
                );
                setUnreadNotifCount((c) => Math.max(0, c - 1));
            } catch (_) {}
        }
        setIsNotificationOpen(false);
        if (notif.deep_link) {
            if (isDeveloper && !notif.deep_link.startsWith("/developer") && !notif.deep_link.startsWith("/profile")) {
                return;
            }
            navigate(notif.deep_link);
        }
    };

    const handleMarkAllRead = async () => {
        try {
            await markAllNotificationsRead();
            setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
            setUnreadNotifCount(0);
        } catch (_) {}
    };

    const formatRelativeTime = (ts) => {
        if (!ts) return "";
        const diffSec = Math.max(0, Math.floor((Date.now() - new Date(ts).getTime()) / 1000));
        if (diffSec < 60) return "Just now";
        if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
        if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
        return new Date(ts).toLocaleDateString([], { month: "short", day: "numeric" });
    };

    const getNotifIcon = (type) => {
        switch (type) {
            case "meeting_invite":
                return { icon: "fa-solid fa-video", cls: "bg-emerald-100 text-emerald-600" };
            case "calendar_invite":
                return { icon: "fa-solid fa-calendar-plus", cls: "bg-blue-100 text-blue-600" };
            case "calendar_update":
                return { icon: "fa-solid fa-calendar-day", cls: "bg-indigo-100 text-indigo-600" };
            case "calendar_rsvp":
                return { icon: "fa-solid fa-calendar-check", cls: "bg-emerald-100 text-emerald-600" };
            case "calendar_share":
                return { icon: "fa-solid fa-share-nodes", cls: "bg-teal-100 text-teal-600" };
            case "calendar_reminder":
                return { icon: "fa-solid fa-calendar-days", cls: "bg-rose-100 text-rose-600" };
            case "reminder":
                return { icon: "fa-solid fa-bell", cls: "bg-amber-100 text-amber-600" };
            default:
                return { icon: "fa-solid fa-circle-info", cls: "bg-slate-100 text-slate-600" };
        }
    };

    useEffect(() => {
        if (permissionLoading) return;
        if (!isDeveloper && hasModule("announcements")) {
            getAnnouncementStats()
                .then((res) => {
                    if (res.data?.success && res.data.stats) {
                        setUnackAnnouncementsCount(res.data.stats.unacknowledged_count || 0);
                    }
                })
                .catch(() => {});
        }

        if (!isDeveloper && hasModule("polls")) {
            getPollStats()
                .then((res) => {
                    if (res.data?.success && res.data.stats) {
                        setPendingPollsCount(res.data.stats.pending_my_response || 0);
                    }
                })
                .catch(() => {});
        }
    }, [location.pathname, isDeveloper, hasModule, permissionLoading]);

    useEffect(() => {
        if (companiesProp !== undefined || !localStorage.getItem("token")) return;
        // Fallback fetch only when TopBar is mounted outside DashboardLayout
        getCompanies()
            .then((res) => {
                if (res.data?.success && res.data.companies) {
                    setLocalCompanies(res.data.companies);
                    const currentActive = localStorage.getItem("active_company_id") || user.company_id;
                    if (!currentActive && res.data.companies.length > 0) {
                        const firstId = String(res.data.companies[0].id);
                        setLocalActiveCompanyId(firstId);
                        localStorage.setItem("active_company_id", firstId);
                    }
                }
            })
            .catch((err) => {
                console.error("TopBar getCompanies error:", err);
            });
    }, [companiesProp]);

    const handleCompanyChange = async (e) => {
        if (onCompanyChangeProp) {
            return onCompanyChangeProp(e);
        }
        const newId = e.target.value;
        setLocalActiveCompanyId(newId);
        localStorage.setItem("active_company_id", newId);
        const updatedUser = { ...user, company_id: parseInt(newId, 10) };
        localStorage.setItem("user", JSON.stringify(updatedUser));
        try {
            await switchCompany(newId);
        } catch (err) {
            console.warn("Backend switch notice:", err.message);
        }
        window.location.reload();
    };

    const notificationRef = useRef(null);
    const profileRef = useRef(null);
    const searchContainerRef = useRef(null);
    const searchInputRef = useRef(null);

    // Static Navigation Pages (Platform Control ONLY for developers)
    const pages = isDeveloper
        ? [
            { id: "p-dev-console", title: "Developer Console", category: "Platform", path: "/developer", icon: "fa-solid fa-laptop-code text-purple-500", visible: true },
            { id: "p-dev-create-org", title: "Create Client Organization", category: "Platform", path: "/developer?createOrg=true", icon: "fa-solid fa-building-circle-plus text-emerald-500", visible: true },
            { id: "p-prof", title: "Account Profile", category: "Settings", path: "/profile", icon: "fa-regular fa-user text-slate-500", visible: true }
        ]
        : [
            { id: "p-dash", title: "User Dashboard", category: "Navigation", path: "/user/home", icon: "fa-solid fa-gauge-high text-blue-500", visible: true },
        { id: "p-proj", title: "Projects & Portfolio", category: "Navigation", path: "/projects", icon: "fa-solid fa-diagram-project text-indigo-500", visible: hasModule("projects") && (isAdmin || hasPermission("projects", "read")) },
        { id: "p-task", title: "Task Management", category: "Navigation", path: "/tasks", icon: "fa-solid fa-list-check text-emerald-500", visible: hasModule("tasks") && (isAdmin || hasPermission("tasks", "read")) },
        { id: "p-tickets", title: "Support Tickets & Queues", category: "Navigation", path: "/tickets", icon: "fa-solid fa-ticket text-blue-600", visible: hasModule("tickets") && (isAdmin || hasPermission("tickets", "read")) },
        { id: "p-tickets-rep", title: "Ticket Reports", category: "Analytics", path: "/tickets/reports", icon: "fa-solid fa-chart-line text-indigo-600", visible: hasModule("tickets") && (isAdmin || hasPermission("tickets", "read")) },
        { id: "p-tickets-set", title: "Ticket SLA & Routing Settings", category: "Masters", path: "/tickets/settings", icon: "fa-solid fa-sliders text-slate-600", visible: hasModule("tickets") && (isAdmin || hasPermission("tickets", "update")) },
        { id: "p-notes", title: "Notes & Scratchpad", category: "Navigation", path: "/notes", icon: "fa-solid fa-note-sticky text-amber-500", visible: hasModule("notes") && (isAdmin || hasPermission("notes", "read")) },
        { id: "p-docs", title: "Document Center", category: "Navigation", path: "/documents", icon: "fa-solid fa-folder-tree text-blue-600", visible: hasModule("documents") && (isAdmin || hasPermission("documents", "read")) },
        { id: "p-docs-req", title: "Document Access Requests", category: "Navigation", path: "/documents/access-requests", icon: "fa-solid fa-key text-sky-600", visible: hasModule("documents") && (isAdmin || hasPermission("documents", "read")) },
        { id: "p-docs-app", title: "Document Approvals", category: "Navigation", path: "/documents/approvals", icon: "fa-solid fa-clipboard-check text-emerald-600", visible: hasModule("documents") && (isAdmin || hasPermission("documents", "read")) },
        { id: "p-docs-ret", title: "Retention & Legal Hold", category: "Navigation", path: "/documents/governance/retention", icon: "fa-solid fa-scale-balanced text-amber-600", visible: hasModule("documents") && (isAdmin || hasPermission("document_retention", "read")) },
        { id: "p-docs-audit", title: "Document Audit Center", category: "Analytics", path: "/documents/audit", icon: "fa-solid fa-clock-rotate-left text-indigo-600", visible: hasModule("documents") && (isAdmin || hasPermission("document_audit", "read")) },
        { id: "p-docs-dlp", title: "DLP & Security Alerts", category: "Analytics", path: "/documents/security/dlp", icon: "fa-solid fa-shield-halved text-rose-600", visible: hasModule("documents") && (isAdmin || hasPermission("document_audit", "read")) },
        { id: "p-docs-rep", title: "Document Reports", category: "Analytics", path: "/documents/reports", icon: "fa-solid fa-chart-column text-blue-600", visible: hasModule("documents") && (isAdmin || hasPermission("document_audit", "read")) },
        { id: "p-chat", title: "Chat & Communication", category: "Navigation", path: "/chat", icon: "fa-solid fa-comments text-cyan-500", visible: hasModule("chat") && (isAdmin || hasPermission("chat", "read")) },
        { id: "p-mail", title: "Business Email (Unified Mailbox)", category: "Navigation", path: "/mail", icon: "fa-solid fa-envelope text-blue-500", visible: hasModule("mail") && (isAdmin || hasPermission("mail", "read")) },
        { id: "p-mail-compose", title: "Compose Email", category: "Navigation", path: "/mail/compose", icon: "fa-solid fa-pen-to-square text-sky-500", visible: hasModule("mail") && (isAdmin || hasPermission("mail", "write")) },
        { id: "p-mail-conn", title: "Mailbox Connections", category: "Navigation", path: "/mail/connections", icon: "fa-solid fa-plug text-emerald-500", visible: hasModule("mail") && (isAdmin || hasPermission("mail_connections", "read")) },
        { id: "p-mail-rules", title: "Email CC/BCC & Automation Rules", category: "Navigation", path: "/mail/rules", icon: "fa-solid fa-code-branch text-indigo-500", visible: hasModule("mail") && (isAdmin || hasPermission("mail", "read")) },
        { id: "p-mail-ar", title: "Auto-Reply Settings", category: "Navigation", path: "/mail/auto-reply", icon: "fa-solid fa-clock text-amber-500", visible: hasModule("mail") && (isAdmin || hasPermission("mail_connections", "read")) },
        { id: "p-mail-dir", title: "Company Mail Directory", category: "Navigation", path: "/mail/directory", icon: "fa-solid fa-address-book text-teal-500", visible: hasModule("mail") && (isAdmin || hasPermission("mail_directory", "read")) },
        { id: "p-mail-act", title: "Mailbox Activity & Sync Health", category: "Analytics", path: "/mail/activity", icon: "fa-solid fa-heart-pulse text-rose-500", visible: hasModule("mail") && (isAdmin || hasPermission("mail", "read")) },
        { id: "p-att", title: "Attendance & Shifts", category: "Navigation", path: "/attendance", icon: "fa-solid fa-user-clock text-blue-500", visible: hasModule("attendance") && (isAdmin || hasPermission("attendance", "read")) },
        { id: "p-time", title: "Timesheets", category: "Navigation", path: "/timesheets", icon: "fa-solid fa-business-time text-indigo-500", visible: hasModule("timesheets") && (isAdmin || hasPermission("timesheets", "read")) },
        { id: "p-perf", title: "Performance Dashboard", category: "Performance", path: "/performance", icon: "fa-solid fa-chart-line text-blue-600", visible: hasModule("performance") && (isAdmin || hasPermission("performance", "read")) },
        { id: "p-perf-goals", title: "Goals & OKRs", category: "Performance", path: "/performance/goals", icon: "fa-solid fa-bullseye text-emerald-600", visible: hasModule("performance") && (isAdmin || hasPermission("performance", "read")) },
        { id: "p-perf-kpis", title: "KPI Library", category: "Performance", path: "/performance/kpis", icon: "fa-solid fa-gauge-high text-sky-600", visible: hasModule("performance") && (isAdmin || hasPermission("performance", "read")) },
        { id: "p-perf-cycles", title: "Review Cycle Setup", category: "Performance", path: "/performance/cycles", icon: "fa-solid fa-calendar-check text-indigo-600", visible: hasModule("performance") && (isAdmin || hasPermission("performance_admin", "read")) },
        { id: "p-perf-self", title: "Self-Assessment", category: "Performance", path: "/performance/self-assessment", icon: "fa-solid fa-user-check text-blue-500", visible: hasModule("performance") && (isAdmin || hasPermission("performance", "read")) },
        { id: "p-perf-mgr", title: "Manager Review", category: "Performance", path: "/performance/manager-review", icon: "fa-solid fa-clipboard-check text-purple-600", visible: hasModule("performance") && (isAdmin || hasPermission("performance_reviews", "read")) },
        { id: "p-perf-fb", title: "Peer Feedback", category: "Performance", path: "/performance/feedback", icon: "fa-solid fa-comments text-teal-600", visible: hasModule("performance") && (isAdmin || hasPermission("performance", "read")) },
        { id: "p-perf-skills", title: "Skills Profile", category: "Performance", path: "/performance/skills", icon: "fa-solid fa-award text-amber-500", visible: hasModule("performance") && (isAdmin || hasPermission("performance", "read")) },
        { id: "p-perf-idp", title: "Development Plan", category: "Performance", path: "/performance/development-plan", icon: "fa-solid fa-graduation-cap text-indigo-500", visible: hasModule("performance") && (isAdmin || hasPermission("performance", "read")) },
        { id: "p-perf-rep", title: "Performance Reports", category: "Analytics", path: "/performance/reports", icon: "fa-solid fa-chart-column text-blue-600", visible: hasModule("performance") && (isAdmin || hasPermission("performance_reports", "read")) },
        { id: "p-exp", title: "My Expenses", category: "Finance & Expenses", path: "/expenses", icon: "fa-solid fa-receipt text-blue-600", visible: hasModule("expenses") && (isAdmin || hasPermission("expenses", "read")) },
        { id: "p-exp-new", title: "New Expense Claim", category: "Finance & Expenses", path: "/expenses/new", icon: "fa-solid fa-file-invoice-dollar text-emerald-600", visible: hasModule("expenses") && (isAdmin || hasPermission("expenses", "write")) },
        { id: "p-exp-app", title: "Expense Approval Queue", category: "Finance & Expenses", path: "/expenses/approvals", icon: "fa-solid fa-stamp text-indigo-600", visible: hasModule("expenses") && (isAdmin || hasPermission("expense_approvals", "read")) },
        { id: "p-exp-fin", title: "Finance Expense Review", category: "Finance & Expenses", path: "/expenses/finance", icon: "fa-solid fa-scale-balanced text-purple-600", visible: hasModule("expenses") && (isAdmin || hasPermission("expense_finance", "read")) },
        { id: "p-exp-reimb", title: "Reimbursement Status", category: "Finance & Expenses", path: "/expenses/reimbursements", icon: "fa-solid fa-money-check-dollar text-teal-600", visible: hasModule("expenses") && (isAdmin || hasPermission("expenses", "read")) },
        { id: "p-exp-set", title: "Allowance Settings", category: "Finance & Expenses", path: "/expenses/settings", icon: "fa-solid fa-sliders text-slate-600", visible: hasModule("expenses") && (isAdmin || hasPermission("expense_settings", "read")) },
        { id: "p-exp-rep", title: "Expense Reports", category: "Analytics", path: "/expenses/reports", icon: "fa-solid fa-chart-pie text-blue-600", visible: hasModule("expenses") && (isAdmin || hasPermission("expense_reports", "read") || hasPermission("expense_finance", "read")) },
        { id: "p-meetings", title: "Meetings & Whiteboard", category: "Navigation", path: "/meetings", icon: "fa-solid fa-video text-teal-400", visible: hasModule("meetings") && (isAdmin || hasPermission("meetings", "read")) },
        { id: "p-cal", title: "Calendar & Schedule", category: "Navigation", path: "/calendar", icon: "fa-solid fa-calendar-days text-indigo-500", visible: hasModule("calendar") },
        { id: "p-rem", title: "Reminder Center", category: "Navigation", path: "/reminders", icon: "fa-solid fa-bell text-rose-500", visible: hasModule("reminders") },
        { id: "p-ann", title: "Announcements", category: "Navigation", path: "/announcements", icon: "fa-solid fa-bullhorn text-amber-500", visible: hasModule("announcements") },
        { id: "p-polls", title: "Polls & Surveys", category: "Navigation", path: "/polls", icon: "fa-solid fa-square-poll-vertical text-teal-500", visible: hasModule("polls") },
        { id: "p-comp", title: "Company Master", category: "Masters", path: "/admin/companies", icon: "fa-solid fa-building text-blue-500", visible: isAdmin || hasPermission("company_master", "read") },
        { id: "p-dept", title: "Department Master", category: "Masters", path: "/admin/departments", icon: "fa-solid fa-sitemap text-indigo-500", visible: isAdmin || hasPermission("department_master", "read") },
        { id: "p-chatsettings", title: "Chat Settings Master", category: "Masters", path: "/admin/chat-settings", icon: "fa-solid fa-sliders text-cyan-500", visible: hasModule("chat") && (isAdmin || hasPermission("chat_settings_master", "read")) },
        { id: "p-users", title: "User Master Directory", category: "Masters", path: "/admin/dashboard", icon: "fa-solid fa-users-gear text-purple-500", visible: isAdmin || hasPermission("user_master", "read") },
        { id: "p-ucreate", title: "Create New User", category: "Masters", path: "/admin/users/create", icon: "fa-solid fa-user-plus text-sky-500", visible: isAdmin || hasPermission("user_master", "write") },
        { id: "p-utypes", title: "User Types Master", category: "Masters", path: "/admin/user-types", icon: "fa-solid fa-user-shield text-amber-500", visible: isAdmin || hasPermission("user_type", "read") },
        { id: "p-report", title: "Activity Report", category: "Analytics", path: "/admin/report", icon: "fa-solid fa-clock-rotate-left text-rose-500", visible: isAdmin || hasPermission("activity_report", "read") },
        { id: "p-prof", title: "Account Profile", category: "Settings", path: "/profile", icon: "fa-regular fa-user text-slate-500", visible: true }
    ].filter(p => p.visible);

    // Quick Actions
    const quickActions = isDeveloper
        ? [
            { id: "qa-dev-org", title: "Create Client Organization", subtitle: "Provision tenant workspace & admin", path: "/developer?createOrg=true", icon: "fa-solid fa-building-circle-plus text-purple-600", visible: true }
        ]
        : [
        { id: "qa-task", title: "Create New Task", subtitle: "Open task drawer", path: "/tasks?openCreate=true", icon: "fa-solid fa-plus-circle text-blue-500", visible: hasModule("tasks") && (isAdmin || hasPermission("tasks", "write")) },
        { id: "qa-expense", title: "Submit Expense Claim", subtitle: "Attach receipts & claim reimbursement", path: "/expenses/new", icon: "fa-solid fa-receipt text-emerald-600", visible: hasModule("expenses") && (isAdmin || hasPermission("expenses", "write")) },
        { id: "qa-ticket", title: "Raise Support Ticket", subtitle: "Open ticket creation form", path: "/tickets/new", icon: "fa-solid fa-ticket text-blue-600", visible: hasModule("tickets") && (isAdmin || hasPermission("tickets", "write")) },
        { id: "qa-proj", title: "Create New Project", subtitle: "Open project creation modal", path: "/projects?openCreate=true", icon: "fa-solid fa-folder-plus text-sky-500", visible: hasModule("projects") && (isAdmin || hasPermission("projects", "write")) },
        { id: "qa-note", title: "Create New Note", subtitle: "Open note editor", path: "/notes", icon: "fa-solid fa-file-circle-plus text-amber-500", visible: hasModule("notes") && (isAdmin || hasPermission("notes", "write")) },
        { id: "qa-event", title: "Schedule Event", subtitle: "Open calendar event editor", path: "/calendar", icon: "fa-solid fa-calendar-plus text-indigo-500", visible: hasModule("calendar") },
        { id: "qa-rem", title: "Set Reminder", subtitle: "Open reminder center", path: "/reminders", icon: "fa-solid fa-bell text-rose-500", visible: hasModule("reminders") }
    ].filter(a => a.visible);

    const filteredPages = searchQuery.trim()
        ? pages.filter(p => p.title.toLowerCase().includes(searchQuery.toLowerCase()))
        : pages.slice(0, 4);

    // Dismiss popovers when clicking outside
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (notificationRef.current && !notificationRef.current.contains(e.target)) {
                setIsNotificationOpen(false);
            }
            if (profileRef.current && !profileRef.current.contains(e.target)) {
                setIsProfileOpen(false);
            }
            if (searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
                setIsSearchOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    const getPageTitle = (path) => {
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
    };

    const pageInfo = getPageTitle(location.pathname);

    useEffect(() => {
        if (location.pathname.startsWith("/chat")) return;
        document.title = pageInfo.title
            ? `${pageInfo.title} - Interlink`
            : "Interlink - Enterprise Collaboration Suite";
    }, [location.pathname, pageInfo.title]);
    // Global shortcut Ctrl+K / Cmd+K listener
    useEffect(() => {
        const handleKeyDown = (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                searchInputRef.current?.focus();
                setIsSearchOpen(true);
            }
            if (e.key === "Escape" && isSearchOpen) {
                setIsSearchOpen(false);
                searchInputRef.current?.blur();
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isSearchOpen]);

    // Live Universal Search across ALL records
    useEffect(() => {
        if (isDeveloper || !searchQuery.trim() || searchQuery.trim().length < 2) {
            setSearchResults({
                projects: [],
                tasks: [],
                notes: [],
                users: [],
                documents: [],
                user_types: [],
                audit_logs: []
            });
            setSearchTotal(0);
            return;
        }

        const timer = setTimeout(async () => {
            setLoadingSearch(true);
            try {
                // Try backend universal search endpoint first
                const res = await searchAllRecords(searchQuery.trim());
                if (res?.data?.success && res.data.results) {
                    setSearchResults(res.data.results);
                    setSearchTotal(res.data.total || 0);
                } else {
                    // Fallback to parallel project & task search (only for enabled modules)
                    const [projRes, taskRes] = await Promise.allSettled([
                        hasModule("projects") ? getProjects({ search: searchQuery.trim() }) : Promise.resolve(null),
                        hasModule("tasks") ? getTasks({ search: searchQuery.trim() }) : Promise.resolve(null)
                    ]);
                    const projs = projRes.status === "fulfilled" && projRes.value?.data ? (projRes.value.data.projects || (Array.isArray(projRes.value.data) ? projRes.value.data : [])) : [];
                    const tsks = taskRes.status === "fulfilled" && taskRes.value?.data ? (taskRes.value.data.tasks || (Array.isArray(taskRes.value.data) ? taskRes.value.data : [])) : [];
                    setSearchResults({
                        projects: projs.slice(0, 6).map(p => ({ id: p.id, title: p.name, subtitle: p.code, status: p.status })),
                        tasks: tsks.slice(0, 6).map(t => ({ id: t.id, title: t.title, subtitle: t.task_code, priority: t.priority })),
                        notes: [],
                        users: [],
                        documents: [],
                        user_types: [],
                        audit_logs: []
                    });
                    setSearchTotal(projs.length + tsks.length);
                }
            } catch (err) {
                console.error("Search error:", err);
            } finally {
                setLoadingSearch(false);
            }
        }, 200);

        return () => clearTimeout(timer);
    }, [searchQuery, isDeveloper]);

    const handleSelectSearchItem = (path) => {
        if (searchQuery.trim()) {
            setRecentSearches(prev => {
                const updated = [searchQuery.trim(), ...prev.filter(q => q.toLowerCase() !== searchQuery.trim().toLowerCase())].slice(0, 5);
                localStorage.setItem("interlink_recent_searches", JSON.stringify(updated));
                return updated;
            });
        }
        setIsSearchOpen(false);
        navigate(path);
    };

    const handleLogout = async () => {
        try {
            await logoutUser();
        } catch (error) {
            console.error("Logout failed", error);
        }
        localStorage.removeItem("user");
        localStorage.removeItem("token");
        localStorage.removeItem("interlink_active_task_timer");
        sessionStorage.removeItem("loginTime");
        window.dispatchEvent(new Event("auth-change"));
        navigate("/");
    };

    const getDisplayRole = (role) => {
        if (!role) return "Administrator";
        if (role === "admin" || role === "super admin") return "Administrator";
        return role.charAt(0).toUpperCase() + role.slice(1);
    };

    return (
        <header className="h-16 w-full bg-white border-b border-slate-200/90 px-4 sm:px-6 flex items-center justify-between z-40 shrink-0 sticky top-0 shadow-xs select-none">
            {/* Left Area: Mobile Menu Toggle + Light Mode Logo */}
            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                <button
                    onClick={onMenuClick}
                    className="lg:hidden p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                    title="Toggle menu"
                >
                    <i className="fa-solid fa-bars text-lg"></i>
                </button>

                {/* Light Mode Logo directly on header background */}
                <div
                    onClick={() => navigate(isDeveloper ? "/developer" : "/user/home")}
                    className="cursor-pointer transition-opacity hover:opacity-90 flex items-center gap-2"
                    title={isDeveloper ? "Developer Platform Console" : "Interlink Workspace"}
                >
                    <InterlinkLogo size="md" light={false} />
                </div>
            </div>

            {/* Middle Area: Search Bar with Anchored Normal Dropdown */}
            <div className="relative flex-1 max-w-sm sm:max-w-md lg:max-w-lg mx-2 sm:mx-6" ref={searchContainerRef}>
                <div
                    className={`flex items-center w-full px-3.5 py-1.5 sm:py-2 bg-slate-100 hover:bg-slate-200/60 border rounded-full transition-all duration-150 ${isSearchOpen
                        ? "bg-white border-blue-500 ring-2 ring-blue-500/20 shadow-sm"
                        : "border-slate-200/80 shadow-2xs"
                        }`}
                >
                    <i className={`fa-solid fa-magnifying-glass text-xs sm:text-sm mr-2.5 shrink-0 transition-colors ${isSearchOpen ? "text-blue-600" : "text-slate-400"
                        }`}></i>
                    <input
                        ref={searchInputRef}
                        type="text"
                        value={searchQuery}
                        onChange={(e) => {
                            setSearchQuery(e.target.value);
                            setIsSearchOpen(true);
                        }}
                        onFocus={() => setIsSearchOpen(true)}
                        placeholder="Search anything..."
                        className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
                    />

                    {loadingSearch && (
                        <i className="fa-solid fa-circle-notch fa-spin text-blue-500 text-xs shrink-0 mx-1.5"></i>
                    )}

                    {searchQuery && (
                        <button
                            onClick={() => {
                                setSearchQuery("");
                                searchInputRef.current?.focus();
                            }}
                            className="p-1 text-slate-400 hover:text-slate-600 transition-colors shrink-0 mx-1 cursor-pointer text-xs"
                            title="Clear query"
                        >
                            <i className="fa-solid fa-xmark"></i>
                        </button>
                    )}

                    <kbd className="hidden sm:inline-flex items-center shrink-0 whitespace-nowrap px-2 py-0.5 text-[10px] font-semibold text-slate-400 bg-white border border-slate-200 rounded-md shadow-2xs select-none ml-2">
                        Ctrl + K
                    </kbd>
                </div>

                {/* Normal Dropdown anchored below the search input */}
                {isSearchOpen && (
                    <div className="absolute top-full left-0 right-0 mt-2 bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-[75vh] overflow-hidden z-50 flex flex-col animate-in fade-in slide-in-from-top-1 duration-150">
                        {/* Recent Searches Pills (if query is empty) */}
                        {!searchQuery.trim() && recentSearches.length > 0 && (
                            <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-100 flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">Recent:</span>
                                {recentSearches.map((term, idx) => (
                                    <button
                                        key={idx}
                                        onClick={() => setSearchQuery(term)}
                                        className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-xs text-slate-600 hover:border-blue-400 hover:text-blue-600 transition-colors cursor-pointer"
                                    >
                                        {term}
                                    </button>
                                ))}
                                <button
                                    onClick={() => {
                                        setRecentSearches([]);
                                        localStorage.removeItem("interlink_recent_searches");
                                    }}
                                    className="text-[10px] text-slate-400 hover:text-red-500 ml-auto cursor-pointer"
                                >
                                    Clear
                                </button>
                            </div>
                        )}

                        {/* Dropdown Content Area */}
                        <div className="flex-1 overflow-y-auto p-2 divide-y divide-slate-100 scrollbar-thin scrollbar-thumb-slate-200">
                            {/* When searching and results exist */}
                            {searchQuery.trim() ? (
                                <>
                                    {isDeveloper ? (
                                        filteredPages.length === 0 && (
                                            <div className="py-8 text-center text-slate-400">
                                                <i className="fa-solid fa-folder-open text-2xl text-slate-300 mb-2"></i>
                                                <p className="text-xs font-semibold text-slate-600">No developer pages found for "{searchQuery}"</p>
                                            </div>
                                        )
                                    ) : searchTotal === 0 && !loadingSearch ? (
                                        <div className="py-8 text-center text-slate-400">
                                            <i className="fa-solid fa-folder-open text-2xl text-slate-300 mb-2"></i>
                                            <p className="text-xs font-semibold text-slate-600">No records found for "{searchQuery}"</p>
                                            <p className="text-[11px] text-slate-400 mt-0.5">Try searching for project names, task titles, users, or codes.</p>
                                        </div>
                                    ) : null}

                                    {/* 1. Projects Category */}
                                    {searchResults.projects?.length > 0 && (
                                        <div className="py-1.5">
                                            <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                                                <i className="fa-solid fa-diagram-project text-blue-500 text-[11px]"></i>
                                                Projects ({searchResults.projects.length})
                                            </div>
                                            {searchResults.projects.map(p => (
                                                <div
                                                    key={`proj-${p.id}`}
                                                    onClick={() => handleSelectSearchItem(`/projects/${p.id}`)}
                                                    className="px-3 py-2 rounded-xl hover:bg-blue-50/70 transition-colors cursor-pointer flex items-center justify-between group"
                                                >
                                                    <div className="min-w-0 pr-2">
                                                        <span className="text-xs sm:text-sm font-semibold text-slate-800 group-hover:text-blue-600 block truncate">
                                                            {p.title}
                                                        </span>
                                                        <span className="text-[11px] text-slate-400 block truncate">
                                                            {p.subtitle ? `Code: ${p.subtitle}` : ""} {p.status ? `• ${p.status}` : ""}
                                                        </span>
                                                    </div>
                                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-blue-100 text-blue-700 shrink-0 capitalize">
                                                        {p.status || "Project"}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {/* 2. Tasks Category */}
                                    {searchResults.tasks?.length > 0 && (
                                        <div className="py-1.5">
                                            <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                                                <i className="fa-solid fa-list-check text-emerald-500 text-[11px]"></i>
                                                Tasks ({searchResults.tasks.length})
                                            </div>
                                            {searchResults.tasks.map(t => (
                                                <div
                                                    key={`task-${t.id}`}
                                                    onClick={() => handleSelectSearchItem(`/tasks`)}
                                                    className="px-3 py-2 rounded-xl hover:bg-emerald-50/70 transition-colors cursor-pointer flex items-center justify-between group"
                                                >
                                                    <div className="min-w-0 pr-2">
                                                        <span className="text-xs sm:text-sm font-semibold text-slate-800 group-hover:text-emerald-600 block truncate">
                                                            {t.title}
                                                        </span>
                                                        <span className="text-[11px] text-slate-400 block truncate">
                                                            {t.subtitle ? `${t.subtitle} • ` : ""}Priority: {t.priority || "Normal"}
                                                        </span>
                                                    </div>
                                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700 shrink-0 capitalize">
                                                        {t.status || "Task"}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {/* 2b. Tickets Category */}
                                    {searchResults.tickets?.length > 0 && (
                                        <div className="py-1.5">
                                            <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                                                <i className="fa-solid fa-ticket text-blue-500 text-[11px]"></i>
                                                Support Tickets ({searchResults.tickets.length})
                                            </div>
                                            {searchResults.tickets.map(tk => (
                                                <div
                                                    key={`ticket-${tk.id}`}
                                                    onClick={() => handleSelectSearchItem(`/tickets/${tk.id}`)}
                                                    className="px-3 py-2 rounded-xl hover:bg-blue-50/70 transition-colors cursor-pointer flex items-center justify-between group"
                                                >
                                                    <div className="min-w-0 pr-2">
                                                        <span className="text-xs sm:text-sm font-semibold text-slate-800 group-hover:text-blue-600 block truncate">
                                                            {tk.title}
                                                        </span>
                                                        <span className="text-[11px] text-slate-400 block truncate">
                                                            {tk.subtitle} • Priority: {tk.priority || "Medium"}
                                                        </span>
                                                    </div>
                                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-blue-100 text-blue-700 shrink-0 capitalize">
                                                        {String(tk.status || "open").replace(/_/g, " ")}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {/* 2c. Expense Claims Category */}
                                    {searchResults.expense_claims?.length > 0 && (
                                        <div className="py-1.5">
                                            <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                                                <i className="fa-solid fa-receipt text-emerald-600 text-[11px]"></i>
                                                Expense Claims ({searchResults.expense_claims.length})
                                            </div>
                                            {searchResults.expense_claims.map(ex => (
                                                <div
                                                    key={`exp-${ex.id}`}
                                                    onClick={() => handleSelectSearchItem(`/expenses/${ex.id}`)}
                                                    className="px-3 py-2 rounded-xl hover:bg-emerald-50/70 transition-colors cursor-pointer flex items-center justify-between group"
                                                >
                                                    <div className="min-w-0 pr-2">
                                                        <span className="text-xs sm:text-sm font-semibold text-slate-800 group-hover:text-emerald-700 block truncate">
                                                            {ex.title}
                                                        </span>
                                                        <span className="text-[11px] text-slate-400 block truncate">
                                                            {ex.subtitle}
                                                        </span>
                                                    </div>
                                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700 shrink-0">
                                                        {ex.status}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {/* 3. Notes Category */}
                                    {searchResults.notes?.length > 0 && (
                                        <div className="py-1.5">
                                            <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                                                <i className="fa-solid fa-note-sticky text-amber-500 text-[11px]"></i>
                                                Notes ({searchResults.notes.length})
                                            </div>
                                            {searchResults.notes.map(n => (
                                                <div
                                                    key={`note-${n.id}`}
                                                    onClick={() => handleSelectSearchItem(`/notes`)}
                                                    className="px-3 py-2 rounded-xl hover:bg-amber-50/70 transition-colors cursor-pointer flex items-center justify-between group"
                                                >
                                                    <div className="min-w-0 pr-2">
                                                        <span className="text-xs sm:text-sm font-semibold text-slate-800 group-hover:text-amber-600 block truncate">
                                                            {n.title}
                                                        </span>
                                                        <span className="text-[11px] text-slate-400 block truncate">
                                                            {n.subtitle ? `${n.subtitle}` : ""}
                                                        </span>
                                                    </div>
                                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-100 text-amber-700 shrink-0 capitalize">
                                                        {n.priority || "Note"}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {/* 4. Users Category */}
                                    {searchResults.users?.length > 0 && (
                                        <div className="py-1.5">
                                            <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                                                <i className="fa-solid fa-users text-purple-500 text-[11px]"></i>
                                                Users ({searchResults.users.length})
                                            </div>
                                            {searchResults.users.map(u => (
                                                <div
                                                    key={`usr-${u.id}`}
                                                    onClick={() => handleSelectSearchItem(`/admin/dashboard`)}
                                                    className="px-3 py-2 rounded-xl hover:bg-purple-50/70 transition-colors cursor-pointer flex items-center justify-between group"
                                                >
                                                    <div className="min-w-0 pr-2">
                                                        <span className="text-xs sm:text-sm font-semibold text-slate-800 group-hover:text-purple-600 block truncate">
                                                            {u.title}
                                                        </span>
                                                        <span className="text-[11px] text-slate-400 block truncate">
                                                            {u.subtitle}
                                                        </span>
                                                    </div>
                                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-purple-100 text-purple-700 shrink-0 capitalize">
                                                        {u.role || "Member"}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {/* 4. Documents Category */}
                                    {searchResults.documents?.length > 0 && (
                                        <div className="py-1.5">
                                            <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                                                <i className="fa-solid fa-file-lines text-amber-500 text-[11px]"></i>
                                                Documents ({searchResults.documents.length})
                                            </div>
                                            {searchResults.documents.map(d => (
                                                <div
                                                    key={`doc-${d.id}`}
                                                    onClick={() => handleSelectSearchItem(d.source === "edms" ? `/documents/${d.id}` : `/projects/${d.project_id}`)}
                                                    className="px-3 py-2 rounded-xl hover:bg-amber-50/70 transition-colors cursor-pointer flex items-center justify-between group"
                                                >
                                                    <div className="min-w-0 pr-2">
                                                        <span className="text-xs sm:text-sm font-semibold text-slate-800 group-hover:text-amber-600 block truncate">
                                                            {d.title}
                                                        </span>
                                                        <span className="text-[11px] text-slate-400 block truncate">
                                                            {d.subtitle}
                                                        </span>
                                                    </div>
                                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-100 text-amber-700 shrink-0">
                                                        Document
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {/* 5. User Types (Roles) */}
                                    {searchResults.user_types?.length > 0 && (
                                        <div className="py-1.5">
                                            <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                                                <i className="fa-solid fa-user-shield text-sky-500 text-[11px]"></i>
                                                Roles &amp; User Types ({searchResults.user_types.length})
                                            </div>
                                            {searchResults.user_types.map(ut => (
                                                <div
                                                    key={`ut-${ut.id}`}
                                                    onClick={() => handleSelectSearchItem(`/admin/user-types`)}
                                                    className="px-3 py-2 rounded-xl hover:bg-sky-50/70 transition-colors cursor-pointer flex items-center justify-between group"
                                                >
                                                    <div className="min-w-0 pr-2">
                                                        <span className="text-xs sm:text-sm font-semibold text-slate-800 group-hover:text-sky-600 block truncate">
                                                            {ut.title}
                                                        </span>
                                                        <span className="text-[11px] text-slate-400 block truncate">
                                                            {ut.subtitle}
                                                        </span>
                                                    </div>
                                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-sky-100 text-sky-700 shrink-0">
                                                        Role Master
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {/* 6. Audit Logs */}
                                    {searchResults.audit_logs?.length > 0 && (
                                        <div className="py-1.5">
                                            <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                                                <i className="fa-solid fa-clock-rotate-left text-rose-500 text-[11px]"></i>
                                                Activity Logs ({searchResults.audit_logs.length})
                                            </div>
                                            {searchResults.audit_logs.map(log => (
                                                <div
                                                    key={`log-${log.id}`}
                                                    onClick={() => handleSelectSearchItem(`/admin/report`)}
                                                    className="px-3 py-2 rounded-xl hover:bg-rose-50/70 transition-colors cursor-pointer flex items-center justify-between group"
                                                >
                                                    <div className="min-w-0 pr-2">
                                                        <span className="text-xs sm:text-sm font-semibold text-slate-800 group-hover:text-rose-600 block truncate">
                                                            {log.title}
                                                        </span>
                                                        <span className="text-[11px] text-slate-400 block truncate">
                                                            {log.subtitle}
                                                        </span>
                                                    </div>
                                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 shrink-0">
                                                        Audit
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {/* 7. Chat Messages */}
                                    {searchResults.chat_messages?.length > 0 && (
                                        <div className="py-1.5 border-b border-slate-100">
                                            <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                                                <i className="fa-solid fa-comments text-blue-600 text-[11px]"></i>
                                                Chat Messages ({searchResults.chat_messages.length})
                                            </div>
                                            {searchResults.chat_messages.map(cm => (
                                                <div
                                                    key={`chatmsg-${cm.id}`}
                                                    onClick={() => handleSelectSearchItem(`/chat?convId=${cm.conversation_id}&msgId=${cm.id}`)}
                                                    className="px-3 py-2 rounded-xl hover:bg-blue-50/70 transition-colors cursor-pointer flex items-center justify-between group"
                                                >
                                                    <div className="min-w-0 pr-2">
                                                        <span className="text-xs sm:text-sm font-semibold text-slate-800 group-hover:text-blue-600 block truncate">
                                                            {cm.title}
                                                        </span>
                                                        <span className="text-[11px] text-slate-400 block truncate">
                                                            {cm.subtitle}
                                                        </span>
                                                    </div>
                                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-blue-100 text-blue-700 shrink-0">
                                                        Message
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </>
                            ) : null}

                            {/* Navigation Pages */}
                            {filteredPages.length > 0 && (
                                <div className="py-1.5">
                                    <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                        Navigation Pages
                                    </div>
                                    {filteredPages.map(page => (
                                        <div
                                            key={page.id}
                                            onClick={() => handleSelectSearchItem(page.path)}
                                            className="px-3 py-2 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer flex items-center justify-between group"
                                        >
                                            <div className="flex items-center gap-2.5">
                                                <i className={`${page.icon} text-sm w-4 text-center`}></i>
                                                <span className="text-xs sm:text-sm font-medium text-slate-700 group-hover:text-slate-900">
                                                    {page.title}
                                                </span>
                                            </div>
                                            <span className="text-[10px] text-slate-400 font-semibold px-2 py-0.5 rounded bg-slate-100">
                                                {page.category}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {/* Quick Actions (when query is empty) */}
                            {!searchQuery.trim() && (
                                <div className="py-1.5">
                                    <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                        Quick Actions
                                    </div>
                                    {quickActions.map(action => (
                                        <div
                                            key={action.id}
                                            onClick={() => handleSelectSearchItem(action.path)}
                                            className="px-3 py-2 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer flex items-center justify-between group"
                                        >
                                            <div className="flex items-center gap-2.5">
                                                <i className={`${action.icon} text-sm`}></i>
                                                <div>
                                                    <span className="text-xs sm:text-sm font-semibold text-slate-800 block">
                                                        {action.title}
                                                    </span>
                                                    <span className="text-[11px] text-slate-400 block">
                                                        {action.subtitle}
                                                    </span>
                                                </div>
                                            </div>
                                            <i className="fa-solid fa-arrow-right text-xs text-slate-300 group-hover:text-slate-500 transition-colors"></i>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Footer hint */}
                        <div className="px-3 py-2 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-400 flex items-center justify-between">
                            <span>Universal Search • All records everywhere</span>
                            <span>Press ESC to close</span>
                        </div>
                    </div>
                )}
            </div>

            {/* Right Area: Company Switcher + Notification Bell + User Profile */}
            <div className="flex items-center gap-2 sm:gap-4 shrink-0">
                {/* Platform Control Scope or Company Switcher */}
                {isDeveloper ? (
                    <div className="flex items-center gap-1.5 bg-purple-50 border border-purple-200/80 rounded-xl px-2.5 py-1.5 text-xs text-purple-700 font-bold shadow-2xs">
                        <i className="fa-solid fa-shield-halved text-purple-600 text-[11px]"></i>
                        <span className="text-[10px] uppercase tracking-wider text-purple-500 font-bold hidden sm:inline">Scope:</span>
                        <span>Platform Control</span>
                    </div>
                ) : (
                    companies.length > 0 && (
                        <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-1.5 text-xs">
                            <i className="fa-regular fa-building text-blue-600 text-[11px]"></i>
                            <span className="text-[10px] font-bold text-slate-400 uppercase hidden md:inline">Company:</span>
                            {companies.length > 1 ? (
                                <select
                                    value={activeCompanyId}
                                    onChange={handleCompanyChange}
                                    className="bg-transparent text-slate-700 font-bold text-xs focus:outline-none cursor-pointer pr-1"
                                >
                                    {companies.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.name}
                                        </option>
                                    ))}
                                </select>
                            ) : (
                                <span className="text-slate-700 font-bold text-xs truncate max-w-[160px]">
                                    {companies[0]?.name || "Default Company"}
                                </span>
                            )}
                        </div>
                    )
                )}

                {/* Notification Bell with Badge */}
                <div className="relative" ref={notificationRef}>
                    <button
                        onClick={() => {
                            const next = !isNotificationOpen;
                            setIsNotificationOpen(next);
                            if (next) fetchNotifications();
                        }}
                        className="p-2 rounded-xl text-slate-700 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer focus:outline-none flex items-center justify-center"
                        title="Notifications"
                    >
                        <div className="relative inline-flex items-center justify-center">
                            <i className="fa-regular fa-bell text-xl text-slate-700"></i>

                            {unreadNotifCount > 0 && (
                                <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 bg-[#ef4444] text-white text-[10px] font-extrabold rounded-full flex items-center justify-center leading-none pointer-events-none shadow-xs">
                                    {unreadNotifCount > 99 ? "99+" : unreadNotifCount}
                                </span>
                            )}
                        </div>
                    </button>

                    {/* Live Notification Dropdown */}
                    {isNotificationOpen && (
                        <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-2xl shadow-2xl py-2.5 z-50 origin-top-right animate-in fade-in slide-in-from-top-2 duration-150">
                            <div className="px-4 pb-2.5 border-b border-slate-100 flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <span className="font-bold text-slate-800 text-sm">Notifications</span>
                                    {unreadNotifCount > 0 && (
                                        <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-600 text-[10px] font-bold">
                                            {unreadNotifCount} Unread
                                        </span>
                                    )}
                                </div>
                                {unreadNotifCount > 0 && (
                                    <button
                                        type="button"
                                        onClick={handleMarkAllRead}
                                        className="text-[11px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
                                    >
                                        Mark all read
                                    </button>
                                )}
                            </div>

                            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                                {loadingNotifications && notifications.length === 0 ? (
                                    <div className="py-8 text-center text-xs text-slate-400">
                                        <i className="fa-solid fa-circle-notch fa-spin text-blue-500 mr-1.5"></i>
                                        Loading notifications...
                                    </div>
                                ) : notifications.length === 0 ? (
                                    <div className="py-8 px-4 text-center text-xs text-slate-400 space-y-1">
                                        <i className="fa-regular fa-bell-slash text-2xl text-slate-300 block mb-1"></i>
                                        <p className="font-semibold text-slate-500">You're all caught up</p>
                                        <p>Calendar invites, reminders, and shares appear here.</p>
                                    </div>
                                ) : (
                                    notifications.map((n) => {
                                        const iconMeta = getNotifIcon(n.type);
                                        return (
                                            <div
                                                key={n.id}
                                                onClick={() => handleNotificationClick(n)}
                                                className={`p-3 hover:bg-slate-50 transition-colors flex items-start gap-3 cursor-pointer ${
                                                    !n.is_read ? "bg-blue-50/40" : ""
                                                }`}
                                            >
                                                <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-xs mt-0.5 ${iconMeta.cls}`}>
                                                    <i className={iconMeta.icon}></i>
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <p className={`text-xs truncate ${!n.is_read ? "font-bold text-slate-900" : "font-semibold text-slate-700"}`}>
                                                            {n.title}
                                                        </p>
                                                        {!n.is_read && (
                                                            <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0"></span>
                                                        )}
                                                    </div>
                                                    {n.message && (
                                                        <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">
                                                            {n.message}
                                                        </p>
                                                    )}
                                                    <span className="text-[10px] text-slate-400 mt-1 block">
                                                        {formatRelativeTime(n.created_at)}
                                                    </span>
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </div>

                            {!isDeveloper && (
                                <div className="pt-2 px-4 border-t border-slate-100 flex items-center justify-between text-[11px]">
                                    {hasModule("calendar") && (isAdmin || hasPermission("calendar", "read")) ? (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setIsNotificationOpen(false);
                                                navigate("/calendar");
                                            }}
                                            className="font-semibold text-slate-600 hover:text-blue-600 cursor-pointer"
                                        >
                                            Calendar
                                        </button>
                                    ) : <span />}
                                    {hasModule("reminders") && (isAdmin || hasPermission("reminders", "read")) && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setIsNotificationOpen(false);
                                                navigate("/reminders");
                                            }}
                                            className="font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
                                        >
                                            Reminder Center &rarr;
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* User Profile Block */}
                <div className="relative" ref={profileRef}>
                    <button
                        onClick={() => setIsProfileOpen(!isProfileOpen)}
                        className="flex items-center gap-2 sm:gap-2.5 p-1 sm:px-2 py-1 rounded-full sm:rounded-xl hover:bg-slate-100 transition-all cursor-pointer focus:outline-none"
                    >
                        {/* Circular Avatar */}
                        <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full ring-2 ring-slate-200 overflow-hidden bg-gradient-to-tr from-[#0056cf] to-sky-400 text-white flex items-center justify-center font-bold text-xs shadow-2xs shrink-0">
                            {user.avatar ? (
                                <img src={user.avatar} alt={user.name} className="w-full h-full object-cover" />
                            ) : (
                                <span>{user.name ? user.name[0].toUpperCase() : "U"}</span>
                            )}
                        </div>

                        {/* Name & Role */}
                        <div className="hidden sm:flex flex-col text-left leading-tight">
                            <span className="text-xs sm:text-sm font-bold text-slate-800 truncate max-w-[130px]">
                                {user.name || "User"}
                            </span>
                            <div className="flex items-center gap-1 text-[11px] text-slate-500">
                                <span>{getDisplayRole(user.role)}</span>
                                <i className={`fa-solid fa-chevron-down text-[9px] text-slate-400 transition-transform ${isProfileOpen ? "rotate-180" : ""}`}></i>
                            </div>
                        </div>

                        {/* Far-right options icon (matches screenshot) */}
                        <div className="hidden md:flex items-center justify-center text-slate-400 pl-1">
                            <i className="fa-solid fa-ellipsis-vertical text-xs"></i>
                        </div>
                    </button>

                    {/* Profile Dropdown Menu */}
                    {isProfileOpen && (
                        <div className="absolute right-0 top-full mt-2 w-56 bg-white border border-slate-200 rounded-2xl shadow-xl py-2 z-50 origin-top-right animate-in fade-in slide-in-from-top-2 duration-150">
                            <div className="px-4 py-2.5 border-b border-slate-100">
                                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Signed in as</p>
                                <p className="text-sm font-bold text-slate-800 truncate mt-0.5">{user.name || "User"}</p>
                                {user.email && (
                                    <p className="text-xs text-slate-500 truncate mt-0.5">{user.email}</p>
                                )}
                            </div>

                            <div className="p-1">
                                <button
                                    onClick={() => {
                                        navigate("/profile");
                                        setIsProfileOpen(false);
                                    }}
                                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-slate-700 hover:bg-slate-50 text-xs font-semibold transition-all cursor-pointer text-left"
                                >
                                    <i className="fa-regular fa-user text-slate-400 text-sm w-4"></i>
                                    <span>Account Profile</span>
                                </button>

                                <button
                                    onClick={() => {
                                        setIsProfileOpen(false);
                                        handleLogout();
                                    }}
                                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-red-600 hover:bg-red-50 text-xs font-semibold transition-all cursor-pointer text-left mt-0.5"
                                >
                                    <i className="fa-solid fa-arrow-right-from-bracket text-red-500 text-sm w-4"></i>
                                    <span>Sign Out</span>
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </header>
    );
}

// ─── Main Sidebar Navigation (Positioned UNDER Header) ──────────────────────
export default function Sidebar({
    isOpen = false,
    onClose = () => { },
    isCollapsed = false,
    onToggleCollapse = () => { },
    companies: companiesProp,
    activeCompanyId: activeCompanyIdProp,
    onCompanyChange: onCompanyChangeProp
}) {
    const navigate = useNavigate();
    const location = useLocation();
    const user = JSON.parse(localStorage.getItem("user") || "{}");
    const { hasPermission, hasModule, loading: permissionLoading } = usePermission();
    const isDeveloper = user.role === "super_admin" || user.role === "super admin" || user.role === "developer";
    const isAdmin = (user.role === "admin" || user.role === "super admin" || user.role === "super_admin") && !isDeveloper;

    const [localCompanies, setLocalCompanies] = useState(user.companies || []);
    const [localActiveCompanyId, setLocalActiveCompanyId] = useState(
        localStorage.getItem("active_company_id") || user.company_id || "1"
    );
    const companies = companiesProp !== undefined ? companiesProp : localCompanies;
    const activeCompanyId = activeCompanyIdProp !== undefined ? activeCompanyIdProp : localActiveCompanyId;
    const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);
    const [unreadChatCount, setUnreadChatCount] = useState(0);

    const fetchUnreadChatCount = useCallback(() => {
        if (permissionLoading || !localStorage.getItem("token") || !hasModule("chat") || !(isAdmin || hasPermission("chat", "read"))) return;
        getConversations()
            .then((res) => {
                if (res.data?.success && Array.isArray(res.data.conversations)) {
                    const count = res.data.conversations.filter((c) => Number(c.unread_count) > 0).length;
                    setUnreadChatCount(count);
                }
            })
            .catch(() => {});
    }, [permissionLoading, hasModule, isAdmin, hasPermission]);

    useEffect(() => {
        fetchUnreadChatCount();
    }, [fetchUnreadChatCount, location.pathname]);

    useEffect(() => {
        const handleUnreadUpdated = (e) => {
            if (typeof e?.detail?.unreadConversationsCount === "number") {
                setUnreadChatCount(e.detail.unreadConversationsCount);
            } else {
                fetchUnreadChatCount();
            }
        };
        const handleMessageReceived = () => {
            if (!location.pathname.startsWith("/chat")) {
                fetchUnreadChatCount();
            }
        };
        window.addEventListener("chat_unread_updated", handleUnreadUpdated);
        window.addEventListener("chat_message_received", handleMessageReceived);
        return () => {
            window.removeEventListener("chat_unread_updated", handleUnreadUpdated);
            window.removeEventListener("chat_message_received", handleMessageReceived);
        };
    }, [fetchUnreadChatCount, location.pathname]);

    const fetchPendingApprovalsCount = useCallback(() => {
        if (permissionLoading || !localStorage.getItem("token") || isDeveloper || !hasModule("workflows")) return;
        getWorkflowInbox({ tab: "pending_my_action" })
            .then((res) => {
                setPendingApprovalsCount(Number(res.data?.kpis?.pending_my_action || 0));
            })
            .catch(() => {});
    }, [permissionLoading, isDeveloper, hasModule]);

    useEffect(() => {
        fetchPendingApprovalsCount();
    }, [fetchPendingApprovalsCount, location.pathname]);

    useEffect(() => {
        const handler = () => fetchPendingApprovalsCount();
        window.addEventListener("approvals_updated", handler);
        return () => window.removeEventListener("approvals_updated", handler);
    }, [fetchPendingApprovalsCount]);

    useEffect(() => {
        if (companiesProp !== undefined || !localStorage.getItem("token")) return;
        getCompanies()
            .then((res) => {
                if (res.data?.success && res.data.companies) {
                    setLocalCompanies(res.data.companies);
                    const currentActive = localStorage.getItem("active_company_id") || user.company_id;
                    if (!currentActive && res.data.companies.length > 0) {
                        const firstId = String(res.data.companies[0].id);
                        setLocalActiveCompanyId(firstId);
                        localStorage.setItem("active_company_id", firstId);
                    }
                }
            })
            .catch((err) => {
                console.error("Sidebar getCompanies error:", err);
            });
    }, [companiesProp]);

    const handleCompanyChange = async (e) => {
        if (onCompanyChangeProp) {
            return onCompanyChangeProp(e);
        }
        const newId = e.target.value;
        setLocalActiveCompanyId(newId);
        localStorage.setItem("active_company_id", newId);
        const updatedUser = { ...user, company_id: parseInt(newId, 10) };
        localStorage.setItem("user", JSON.stringify(updatedUser));

        try {
            await switchCompany(newId);
        } catch (err) {
            console.warn("Backend switch notice:", err.message);
        }

        window.location.reload();
    };

    const isMasterRoute = location.pathname.startsWith("/admin/") && location.pathname !== "/admin/report";
    const [mastersOpen, setMastersOpen] = useState(isMasterRoute);

    const isReportRoute = location.pathname.startsWith("/reports/") || location.pathname === "/admin/report" || location.pathname.startsWith("/analytics");
    const [reportsOpen, setReportsOpen] = useState(isReportRoute);

    useEffect(() => {
        if (isMasterRoute) {
            setMastersOpen(true);
        }
        if (isReportRoute) {
            setReportsOpen(true);
        }
    }, [location.pathname, isMasterRoute, isReportRoute]);

    const handleLogout = async () => {
        try {
            await logoutUser();
        } catch (error) {
            console.error("Logout failed", error);
        }
        localStorage.removeItem("user");
        localStorage.removeItem("token");
        localStorage.removeItem("interlink_active_task_timer");
        sessionStorage.removeItem("loginTime");
        window.dispatchEvent(new Event("auth-change"));
        navigate("/");
    };

    const handleNav = (path) => {
        navigate(path);
        if (onClose) onClose();
    };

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

    const masterItems = [
        {
            name: "User Master",
            path: "/admin/dashboard",
            matchPaths: ["/admin/dashboard", "/admin/users/"],
            icon: "fa-solid fa-users-gear",
            visible: canReadUsers
        },
        {
            name: "Company Master",
            path: "/admin/companies",
            matchPaths: ["/admin/companies"],
            icon: "fa-solid fa-building",
            visible: canReadCompany
        },
        {
            name: "Department Master",
            path: "/admin/departments",
            matchPaths: ["/admin/departments"],
            icon: "fa-solid fa-sitemap",
            visible: canReadDepartment
        },
        {
            name: "Chat Settings Master",
            path: "/admin/chat-settings",
            matchPaths: ["/admin/chat-settings"],
            icon: "fa-solid fa-sliders",
            visible: canReadChatSettings
        },
        {
            name: "User Types Master",
            path: "/admin/user-types",
            matchPaths: ["/admin/user-types", "/admin/user-types/create"],
            icon: "fa-solid fa-user-shield",
            visible: canReadRoles
        },
        {
            name: "Approval Rules",
            path: "/workflows/designer",
            matchPaths: ["/workflows/designer", "/workflows/templates", "/workflows/reports"],
            icon: "fa-solid fa-sliders",
            visible: isAdmin && canReadWorkflows
        }
    ].filter(m => m.visible);

    const hasAnyMaster = masterItems.length > 0;

    const canAccessWorkReport = canReadAnalytics && (
        canReadProjects || canReadTasks || canReadTickets || canReadDocuments || canReadDocAudit ||
        canReadAttendance || canReadTimesheets || canReadExpenses || canReadExpenseApprovals ||
        canReadExpenseFinance || canReadExpenseReports || canReadPerformance || canReadPerfReviews ||
        canReadPerfAdmin || canReadPerfReports
    );

    const reportItems = [
        {
            name: "Work Report",
            path: "/reports/work",
            matchPaths: ["/reports/work", "/analytics"],
            icon: "fa-solid fa-briefcase",
            visible: canAccessWorkReport
        },
        {
            name: "Project Report",
            path: "/reports/projects",
            matchPaths: ["/reports/projects"],
            icon: "fa-solid fa-diagram-project",
            visible: canReadAnalytics && canReadProjects
        },
        {
            name: "Task Report",
            path: "/reports/tasks",
            matchPaths: ["/reports/tasks"],
            icon: "fa-solid fa-list-check",
            visible: canReadAnalytics && canReadTasks
        },
        {
            name: "Ticket Report",
            path: "/reports/tickets",
            matchPaths: ["/reports/tickets"],
            icon: "fa-solid fa-ticket",
            visible: canReadAnalytics && canReadTickets
        },
        {
            name: "Document Report",
            path: "/reports/documents",
            matchPaths: ["/reports/documents"],
            icon: "fa-solid fa-folder-open",
            visible: canReadAnalytics && (canReadDocuments || canReadDocAudit)
        },
        {
            name: "Time Report",
            path: "/reports/time",
            matchPaths: ["/reports/time"],
            icon: "fa-solid fa-clock",
            visible: canReadAnalytics && (canReadAttendance || canReadTimesheets)
        },
        {
            name: "Expense Report",
            path: "/reports/expenses",
            matchPaths: ["/reports/expenses"],
            icon: "fa-solid fa-receipt",
            visible: canReadAnalytics && (canReadExpenses || canReadExpenseApprovals || canReadExpenseFinance || canReadExpenseReports)
        },
        {
            name: "Performance Report",
            path: "/reports/performance",
            matchPaths: ["/reports/performance"],
            icon: "fa-solid fa-chart-line",
            visible: canReadAnalytics && (canReadPerformance || canReadPerfReviews || canReadPerfAdmin || canReadPerfReports)
        },
        {
            name: "Scheduled Reports",
            path: "/reports/schedules",
            matchPaths: ["/reports/schedules", "/analytics/schedules"],
            icon: "fa-solid fa-calendar-check",
            visible: canReadScheduledReports
        },
        {
            name: "Activity Report",
            path: "/admin/report",
            matchPaths: ["/admin/report"],
            icon: "fa-solid fa-clock-rotate-left",
            visible: canViewReport
        }
    ].filter(r => r.visible);

    const hasAnyReport = reportItems.length > 0;

    return (
        <>
            {/* Backdrop on mobile: Sits cleanly UNDER the header (top-16) */}
            {isOpen && (
                <div
                    onClick={onClose}
                    className="fixed top-16 bottom-0 inset-x-0 bg-slate-950/60 backdrop-blur-xs z-20 lg:hidden transition-opacity"
                    aria-hidden="true"
                />
            )}

            {/* Sidebar Container: Starts under header (top-16 on mobile, static on desktop) */}
            <aside
                className={`fixed lg:static top-16 lg:top-0 bottom-0 left-0 z-30 lg:z-10 flex flex-col h-[calc(100vh-4rem)] lg:h-full bg-[#071328] border-r border-slate-800/80 text-slate-300 transition-all duration-300 ease-in-out select-none shadow-2xl lg:shadow-none
                    ${isOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}
                    ${isCollapsed ? "lg:w-20 w-64" : "w-64"}
                `}
            >
                {/* Clean Top Bar in Sidebar: Section label + Collapse/Close controls */}
                <div className={`h-12 px-3 flex items-center ${isCollapsed ? "justify-center" : "justify-between"} border-b border-slate-800/70 shrink-0 text-slate-400`}>
                    {!isCollapsed && (
                        <span className="text-[11px] font-bold tracking-wider uppercase text-slate-400 px-2 flex items-center gap-2">
                            <i className="fa-solid fa-compass text-blue-400 text-xs"></i>
                            Navigation
                        </span>
                    )}

                    <div className="flex items-center gap-1">
                        <button
                            onClick={onToggleCollapse}
                            className="hidden lg:flex items-center justify-center w-7 h-7 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors cursor-pointer"
                            title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                        >
                            <i className={`fa-solid ${isCollapsed ? "fa-angles-right" : "fa-angles-left"} text-xs`}></i>
                        </button>

                        <button
                            onClick={onClose}
                            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                            title="Close sidebar"
                        >
                            <i className="fa-solid fa-xmark text-sm"></i>
                        </button>
                    </div>
                </div>

                {/* Company Switcher / Platform Scope in Sidebar */}
                {isDeveloper ? (
                    <div className="px-3 py-3 border-b border-slate-800/80 bg-purple-950/20">
                        {!isCollapsed ? (
                            <div className="flex items-center gap-2.5 px-1 py-0.5 text-purple-300">
                                <div className="w-8 h-8 rounded-xl bg-purple-900/60 border border-purple-500/30 flex items-center justify-center text-purple-300 shrink-0 shadow-sm">
                                    <i className="fa-solid fa-terminal text-xs"></i>
                                </div>
                                <div className="flex flex-col min-w-0">
                                    <span className="text-xs font-bold text-white tracking-wide truncate">Platform Control</span>
                                    <span className="text-[10px] text-purple-400 font-semibold uppercase tracking-wider">Developer Scope</span>
                                </div>
                            </div>
                        ) : (
                            <div className="flex justify-center py-0.5">
                                <div title="Platform Control (Developer Scope)" className="w-10 h-10 rounded-xl bg-purple-900/60 border border-purple-500/30 text-purple-300 flex items-center justify-center">
                                    <i className="fa-solid fa-terminal text-sm"></i>
                                </div>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="px-3 py-3 border-b border-slate-800/80 bg-slate-950/40">
                        {!isCollapsed ? (
                            <div>
                                <div className="flex items-center justify-between px-1 mb-1.5">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                                        <i className="fa-solid fa-building text-blue-400 text-[10px]"></i>
                                        Company
                                    </span>
                                    {isAdmin && (
                                        <button
                                            onClick={() => handleNav("/admin/companies")}
                                            className="text-[10px] text-blue-400 hover:text-blue-300 font-bold hover:underline cursor-pointer"
                                            title="Open Company Master"
                                        >
                                            Manage
                                        </button>
                                    )}
                                </div>
                                {companies.length > 1 ? (
                                    <div className="relative">
                                        <select
                                            value={String(activeCompanyId)}
                                            onChange={handleCompanyChange}
                                            className="w-full bg-slate-900 border border-slate-700/80 hover:border-slate-600 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-blue-500 appearance-none pr-8 cursor-pointer shadow-sm transition-all"
                                        >
                                            {companies.map((c) => (
                                                <option key={c.id} value={String(c.id)} className="bg-slate-900 text-white py-1">
                                                    {c.name}
                                                </option>
                                            ))}
                                        </select>
                                        <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2.5 text-slate-400">
                                            <i className="fa-solid fa-chevron-down text-[10px]"></i>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="w-full bg-slate-900/60 border border-slate-800 rounded-xl px-3 py-2 text-xs font-bold text-white shadow-sm flex items-center gap-2">
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"></span>
                                        <span className="truncate">
                                            {companies[0]?.name || companies.find(c => String(c.id) === String(activeCompanyId))?.name || "Default Company"}
                                        </span>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="flex justify-center py-0.5">
                                <button
                                    onClick={() => isAdmin && handleNav("/admin/companies")}
                                    title={companies.find(c => String(c.id) === String(activeCompanyId))?.name || companies[0]?.name || "Company Workspace"}
                                    className={`w-10 h-10 rounded-xl bg-slate-900 border border-slate-700 text-blue-400 hover:text-white hover:border-blue-500 flex items-center justify-center transition-all ${isAdmin ? "cursor-pointer" : "cursor-default"}`}
                                >
                                    <i className="fa-solid fa-building text-sm"></i>
                                </button>
                            </div>
                        )}
                    </div>
                )}

                {/* Nav Items */}
                <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6 scrollbar-thin scrollbar-thumb-slate-800">
                    {isDeveloper ? (
                        /* Developer Panel: Platform Control ONLY */
                        <div>
                            {!isCollapsed && (
                                <p className="px-3 mb-2 text-[10px] font-bold tracking-wider uppercase text-purple-400 flex items-center gap-1.5">
                                    <i className="fa-solid fa-code text-[10px]"></i>
                                    Platform Control
                                </p>
                            )}
                            <div className="space-y-1.5">
                                <button
                                    onClick={() => handleNav("/developer")}
                                    title={isCollapsed ? "Developer Console" : ""}
                                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${(location.pathname === "/developer" || location.pathname === "/admin/developer") && !location.search.includes("createOrg=true")
                                        ? "bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-lg shadow-purple-600/30 font-semibold"
                                        : "text-purple-300 hover:text-white hover:bg-purple-950/40 border border-purple-900/30"
                                        } ${isCollapsed ? "justify-center" : ""}`}
                                >
                                    <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${(location.pathname === "/developer" || location.pathname === "/admin/developer") && !location.search.includes("createOrg=true")
                                        ? "text-white"
                                        : "text-purple-400 group-hover:text-purple-300"
                                        }`}>
                                        <i className="fa-solid fa-laptop-code"></i>
                                    </span>
                                    {!isCollapsed && (
                                        <div className="flex items-center justify-between flex-1 min-w-0">
                                            <span className="truncate">Developer Console</span>
                                            <span className="text-[9px] bg-purple-500/20 text-purple-300 border border-purple-500/30 px-1.5 py-0.5 rounded-full font-bold uppercase">
                                                Super
                                            </span>
                                        </div>
                                    )}
                                </button>

                                <button
                                    onClick={() => handleNav("/developer?createOrg=true")}
                                    title={isCollapsed ? "Create Client Organization" : ""}
                                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${location.search.includes("createOrg=true")
                                        ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-lg shadow-emerald-600/30 font-semibold"
                                        : "text-emerald-300 hover:text-white hover:bg-emerald-950/40 border border-emerald-900/30"
                                        } ${isCollapsed ? "justify-center" : ""}`}
                                >
                                    <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${location.search.includes("createOrg=true") ? "text-white" : "text-emerald-400 group-hover:text-emerald-300"
                                        }`}>
                                        <i className="fa-solid fa-building-circle-plus"></i>
                                    </span>
                                    {!isCollapsed && (
                                        <div className="flex items-center justify-between flex-1 min-w-0">
                                            <span className="truncate">Create Client Org</span>
                                            <span className="text-[9px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 rounded-full font-bold">
                                                + New
                                            </span>
                                        </div>
                                    )}
                                </button>
                            </div>
                        </div>
                    ) : (
                        <>
                            <div>
                                {!isCollapsed && (
                                    <p className="px-3 mb-2 text-[10px] font-bold tracking-wider uppercase text-slate-500">
                                        Main Navigation
                                    </p>
                                )}
                                <div className="space-y-1">
                                    <button
                                        onClick={() => handleNav("/user/home")}
                                        title={isCollapsed ? "User Dashboard" : ""}
                                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${location.pathname === "/user/home"
                                            ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-lg shadow-blue-600/30 font-semibold"
                                            : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                            } ${isCollapsed ? "justify-center" : ""}`}
                                    >
                                        <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${location.pathname === "/user/home" ? "text-white" : "text-slate-400 group-hover:text-blue-400"
                                            }`}>
                                            <i className="fa-solid fa-gauge-high"></i>
                                        </span>
                                        {!isCollapsed && (
                                            <span className="truncate">User Dashboard</span>
                                        )}
                                    </button>

                                    {canReadProjects && (
                                        <button
                                            onClick={() => handleNav("/projects")}
                                            title={isCollapsed ? "Projects & Portfolio" : ""}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${location.pathname.startsWith("/projects")
                                                ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-lg shadow-blue-600/30 font-semibold"
                                                : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                                } ${isCollapsed ? "justify-center" : ""}`}
                                        >
                                            <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${location.pathname.startsWith("/projects") ? "text-white" : "text-slate-400 group-hover:text-blue-400"
                                                }`}>
                                                <i className="fa-solid fa-diagram-project"></i>
                                            </span>
                                            {!isCollapsed && (
                                                <span className="truncate">Projects &amp; Portfolio</span>
                                            )}
                                        </button>
                                    )}

                                    {canReadTasks && (
                                        <button
                                            onClick={() => handleNav("/tasks")}
                                            title={isCollapsed ? "Task Management" : ""}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${location.pathname.startsWith("/tasks")
                                                ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-lg shadow-blue-600/30 font-semibold"
                                                : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                                } ${isCollapsed ? "justify-center" : ""}`}
                                        >
                                            <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${location.pathname.startsWith("/tasks") ? "text-white" : "text-slate-400 group-hover:text-blue-400"
                                                }`}>
                                                <i className="fa-solid fa-list-check"></i>
                                            </span>
                                            {!isCollapsed && (
                                                <span className="truncate">Task Management</span>
                                            )}
                                        </button>
                                    )}

                                    {canReadTickets && (
                                        <button
                                            onClick={() => handleNav("/tickets")}
                                            title={isCollapsed ? "Support Tickets" : ""}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${
                                                location.pathname.startsWith("/tickets")
                                                    ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-lg shadow-blue-600/30 font-semibold"
                                                    : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                            } ${isCollapsed ? "justify-center" : ""}`}
                                        >
                                            <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${
                                                location.pathname.startsWith("/tickets") ? "text-white" : "text-slate-400 group-hover:text-blue-400"
                                            }`}>
                                                <i className="fa-solid fa-ticket"></i>
                                            </span>
                                            {!isCollapsed && (
                                                <span className="truncate">Support Tickets</span>
                                            )}
                                        </button>
                                    )}

                                    {canReadNotes && (
                                        <button
                                            onClick={() => handleNav("/notes")}
                                            title={isCollapsed ? "Notes & Scratchpad" : ""}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${location.pathname.startsWith("/notes")
                                                ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-lg shadow-blue-600/30 font-semibold"
                                                : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                                } ${isCollapsed ? "justify-center" : ""}`}
                                        >
                                            <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${location.pathname.startsWith("/notes") ? "text-white" : "text-slate-400 group-hover:text-blue-400"
                                                }`}>
                                                <i className="fa-solid fa-note-sticky"></i>
                                            </span>
                                            {!isCollapsed && (
                                                <span className="truncate">Notes &amp; Scratchpad</span>
                                            )}
                                        </button>
                                    )}

                                    {canReadKb && (
                                        <button
                                            onClick={() => handleNav("/knowledge")}
                                            title={isCollapsed ? "Knowledge Base" : ""}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${
                                                location.pathname.startsWith("/knowledge")
                                                    ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-lg shadow-blue-600/30 font-semibold"
                                                    : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                            } ${isCollapsed ? "justify-center" : ""}`}
                                        >
                                            <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${
                                                location.pathname.startsWith("/knowledge") ? "text-white" : "text-slate-400 group-hover:text-sky-400"
                                            }`}>
                                                <i className="fa-solid fa-book-open"></i>
                                            </span>
                                            {!isCollapsed && (
                                                <span className="truncate">Knowledge Base</span>
                                            )}
                                        </button>
                                    )}

                                    {canReadDocuments && (
                                        <button
                                            onClick={() => handleNav("/documents")}
                                            title={isCollapsed ? "Document Center" : ""}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${
                                                location.pathname.startsWith("/documents")
                                                    ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-lg shadow-blue-600/30 font-semibold"
                                                    : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                            } ${isCollapsed ? "justify-center" : ""}`}
                                        >
                                            <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${
                                                location.pathname.startsWith("/documents") ? "text-white" : "text-slate-400 group-hover:text-sky-400"
                                            }`}>
                                                <i className="fa-solid fa-folder-tree"></i>
                                            </span>
                                            {!isCollapsed && (
                                                <span className="truncate">Document Center</span>
                                            )}
                                        </button>
                                    )}

                                    {canReadChat && (
                                        <button
                                            onClick={() => handleNav("/chat")}
                                            title={isCollapsed ? "Chat & Communication" : ""}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${location.pathname.startsWith("/chat")
                                                ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-lg shadow-blue-600/30 font-semibold"
                                                : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                                } ${isCollapsed ? "justify-center" : ""}`}
                                        >
                                            <span className={`relative flex items-center justify-center w-5 text-center shrink-0 text-base ${location.pathname.startsWith("/chat") ? "text-white" : "text-slate-400 group-hover:text-blue-400"
                                                }`}>
                                                <i className="fa-solid fa-comments"></i>
                                                {isCollapsed && unreadChatCount > 0 && (
                                                    <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-blue-400 ring-2 ring-[#071328]" />
                                                )}
                                            </span>
                                            {!isCollapsed && (
                                                <span className="flex-1 flex items-center justify-between gap-2 min-w-0">
                                                    <span className="truncate">Chat &amp; Communication</span>
                                                    {unreadChatCount > 0 && (
                                                        <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold leading-none shrink-0 ${location.pathname.startsWith("/chat")
                                                            ? "bg-white text-[#0056cf]"
                                                            : "bg-blue-500 text-white"
                                                            }`}>
                                                            {unreadChatCount}
                                                        </span>
                                                    )}
                                                </span>
                                            )}
                                        </button>
                                    )}

                                    {canReadMail && (
                                        <button
                                            onClick={() => handleNav("/mail")}
                                            title={isCollapsed ? "Business Email" : ""}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${location.pathname.startsWith("/mail")
                                                ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-lg shadow-blue-600/30 font-semibold"
                                                : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                                } ${isCollapsed ? "justify-center" : ""}`}
                                        >
                                            <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${location.pathname.startsWith("/mail") ? "text-white" : "text-slate-400 group-hover:text-sky-400"
                                                }`}>
                                                <i className="fa-solid fa-envelope"></i>
                                            </span>
                                            {!isCollapsed && (
                                                <span className="truncate">Business Email</span>
                                            )}
                                        </button>
                                    )}

                                    {canReadMeetings && (
                                        <button
                                            onClick={() => handleNav("/meetings")}
                                            title={isCollapsed ? "Meetings & Whiteboard" : ""}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${location.pathname.startsWith("/meetings")
                                                ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-lg shadow-blue-600/30 font-semibold"
                                                : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                                } ${isCollapsed ? "justify-center" : ""}`}
                                        >
                                            <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${location.pathname.startsWith("/meetings") ? "text-white" : "text-slate-400 group-hover:text-teal-400"
                                                }`}>
                                                <i className="fa-solid fa-video"></i>
                                            </span>
                                            {!isCollapsed && (
                                                <span className="truncate">Meetings &amp; Whiteboard</span>
                                            )}
                                        </button>
                                    )}

                                    {canReadCalendar && (
                                        <button
                                            onClick={() => handleNav("/calendar")}
                                            title={isCollapsed ? "Calendar & Schedule" : ""}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${location.pathname.startsWith("/calendar")
                                                ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-lg shadow-blue-600/30 font-semibold"
                                                : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                                } ${isCollapsed ? "justify-center" : ""}`}
                                        >
                                            <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${location.pathname.startsWith("/calendar") ? "text-white" : "text-slate-400 group-hover:text-indigo-400"
                                                }`}>
                                                <i className="fa-solid fa-calendar-days"></i>
                                            </span>
                                            {!isCollapsed && (
                                                <span className="truncate">Calendar &amp; Schedule</span>
                                            )}
                                        </button>
                                    )}

                                    {canReadReminders && (
                                        <button
                                            onClick={() => handleNav("/reminders")}
                                            title={isCollapsed ? "Reminder Center" : ""}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${location.pathname.startsWith("/reminders")
                                                ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-lg shadow-blue-600/30 font-semibold"
                                                : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                                } ${isCollapsed ? "justify-center" : ""}`}
                                        >
                                            <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${location.pathname.startsWith("/reminders") ? "text-white" : "text-slate-400 group-hover:text-rose-400"
                                                }`}>
                                                <i className="fa-solid fa-bell"></i>
                                            </span>
                                            {!isCollapsed && (
                                                <span className="truncate">Reminder Center</span>
                                            )}
                                        </button>
                                    )}

                                    {canReadAnnouncements && (
                                        <button
                                            onClick={() => handleNav("/announcements")}
                                            title={isCollapsed ? "Announcements" : ""}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${location.pathname.startsWith("/announcements")
                                                ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-lg shadow-blue-600/30 font-semibold"
                                                : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                                } ${isCollapsed ? "justify-center" : ""}`}
                                        >
                                            <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${location.pathname.startsWith("/announcements") ? "text-white" : "text-slate-400 group-hover:text-amber-400"
                                                }`}>
                                                <i className="fa-solid fa-bullhorn"></i>
                                            </span>
                                            {!isCollapsed && (
                                                <span className="truncate">Announcements</span>
                                            )}
                                        </button>
                                    )}

                                    {canReadPolls && (
                                        <button
                                            onClick={() => handleNav("/polls")}
                                            title={isCollapsed ? "Polls & Surveys" : ""}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${location.pathname.startsWith("/polls")
                                                ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-lg shadow-blue-600/30 font-semibold"
                                                : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                                } ${isCollapsed ? "justify-center" : ""}`}
                                        >
                                            <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${location.pathname.startsWith("/polls") ? "text-white" : "text-slate-400 group-hover:text-teal-400"
                                                }`}>
                                                <i className="fa-solid fa-square-poll-vertical"></i>
                                            </span>
                                            {!isCollapsed && (
                                                <span className="truncate">Polls &amp; Surveys</span>
                                            )}
                                        </button>
                                    )}

                                    {canReadAttendance && (
                                        <button
                                            onClick={() => handleNav("/attendance")}
                                            title={isCollapsed ? "Attendance & Shifts" : ""}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${location.pathname.startsWith("/attendance")
                                                ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-lg shadow-blue-600/30 font-semibold"
                                                : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                                } ${isCollapsed ? "justify-center" : ""}`}
                                        >
                                            <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${location.pathname.startsWith("/attendance") ? "text-white" : "text-slate-400 group-hover:text-blue-400"
                                                }`}>
                                                <i className="fa-solid fa-user-clock"></i>
                                            </span>
                                            {!isCollapsed && (
                                                <span className="truncate">Attendance &amp; Shifts</span>
                                            )}
                                        </button>
                                    )}

                                    {canReadTimesheets && (
                                        <button
                                            onClick={() => handleNav("/timesheets")}
                                            title={isCollapsed ? "Timesheets" : ""}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${location.pathname.startsWith("/timesheets")
                                                ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-lg shadow-blue-600/30 font-semibold"
                                                : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                                } ${isCollapsed ? "justify-center" : ""}`}
                                        >
                                            <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${location.pathname.startsWith("/timesheets") ? "text-white" : "text-slate-400 group-hover:text-indigo-400"
                                                }`}>
                                                <i className="fa-solid fa-business-time"></i>
                                            </span>
                                            {!isCollapsed && (
                                                <span className="truncate">Timesheets</span>
                                            )}
                                        </button>
                                    )}

                                    {(canReadPerformance || canReadPerfReviews || canReadPerfAdmin || canReadPerfReports) && (
                                        <button
                                            onClick={() => handleNav(canReadPerformance ? "/performance" : canReadPerfReviews ? "/performance/manager-review" : canReadPerfAdmin ? "/performance/cycles" : "/performance/reports")}
                                            title={isCollapsed ? "Performance Management" : ""}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${
                                                location.pathname.startsWith("/performance")
                                                    ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-lg shadow-blue-600/30 font-semibold"
                                                    : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                            } ${isCollapsed ? "justify-center" : ""}`}
                                        >
                                            <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${
                                                location.pathname.startsWith("/performance") ? "text-white" : "text-slate-400 group-hover:text-sky-400"
                                            }`}>
                                                <i className="fa-solid fa-chart-line"></i>
                                            </span>
                                            {!isCollapsed && (
                                                <span className="truncate">Performance</span>
                                            )}
                                        </button>
                                    )}

                                    {(canReadExpenses || canReadExpenseApprovals || canReadExpenseFinance || canReadExpenseSettings || canReadExpenseReports) && (
                                        <button
                                            onClick={() => handleNav(canReadExpenses ? "/expenses" : canReadExpenseApprovals ? "/expenses/approvals" : canReadExpenseFinance ? "/expenses/finance" : "/expenses/reports")}
                                            title={isCollapsed ? "Expenses & Reimbursements" : ""}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${
                                                location.pathname.startsWith("/expenses")
                                                    ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-lg shadow-blue-600/30 font-semibold"
                                                    : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                            } ${isCollapsed ? "justify-center" : ""}`}
                                        >
                                            <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${
                                                location.pathname.startsWith("/expenses") ? "text-white" : "text-slate-400 group-hover:text-emerald-400"
                                            }`}>
                                                <i className="fa-solid fa-receipt"></i>
                                            </span>
                                            {!isCollapsed && (
                                                <span className="truncate">Expenses &amp; Allowances</span>
                                            )}
                                        </button>
                                    )}

                                    {canReadWorkflows && (
                                        <button
                                            onClick={() => handleNav("/workflows/inbox")}
                                            title={isCollapsed ? "Approvals" : ""}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group relative ${
                                                location.pathname.startsWith("/workflows")
                                                    ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-lg shadow-blue-600/30 font-semibold"
                                                    : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                            } ${isCollapsed ? "justify-center" : ""}`}
                                        >
                                            <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${
                                                location.pathname.startsWith("/workflows") ? "text-white" : "text-slate-400 group-hover:text-sky-400"
                                            }`}>
                                                <i className="fa-solid fa-clipboard-check"></i>
                                            </span>
                                            {!isCollapsed && (
                                                <div className="flex items-center justify-between flex-1 min-w-0 gap-2">
                                                    <span className="truncate">Approvals</span>
                                                    {pendingApprovalsCount > 0 && (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500 text-white shrink-0">
                                                            {pendingApprovalsCount > 99 ? "99+" : pendingApprovalsCount}
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                        </button>
                                    )}
                                </div>
                            </div>

                            {hasAnyMaster && (
                                <div>
                                    {!isCollapsed && (
                                        <p className="px-3 mb-2 text-[10px] font-bold tracking-wider uppercase text-slate-500">
                                            Administration
                                        </p>
                                    )}

                                    <div className="space-y-1">
                                        {!isCollapsed ? (
                                            <>
                                                <button
                                                    onClick={() => setMastersOpen(!mastersOpen)}
                                                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group ${isMasterRoute
                                                        ? "text-blue-400 bg-blue-950/40 border border-blue-900/50"
                                                        : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                                        }`}
                                                >
                                                    <div className="flex items-center gap-3 truncate">
                                                        <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${isMasterRoute ? "text-blue-400" : "text-slate-400 group-hover:text-blue-400"
                                                            }`}>
                                                            <i className="fa-solid fa-layer-group"></i>
                                                        </span>
                                                        <span className="truncate font-semibold">Masters</span>
                                                    </div>
                                                    <i className={`fa-solid fa-chevron-down text-xs transition-transform duration-200 text-slate-500 ${mastersOpen ? "rotate-180 text-blue-400" : ""
                                                        }`}></i>
                                                </button>

                                                {mastersOpen && (
                                                    <div className="ml-4 pl-3 border-l border-slate-800 space-y-1 mt-1 animate-in fade-in slide-in-from-top-1 duration-150">
                                                        {masterItems.map((item, idx) => {
                                                            const isActive = item.matchPaths.some(p => p.endsWith("/") ? location.pathname.startsWith(p) : location.pathname === p);
                                                            return (
                                                                <button
                                                                    key={idx}
                                                                    onClick={() => handleNav(item.path)}
                                                                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-all duration-150 cursor-pointer text-left ${isActive
                                                                        ? "bg-blue-600 text-white font-semibold shadow-md shadow-blue-600/20"
                                                                        : "text-slate-400 hover:text-white hover:bg-slate-800/60"
                                                                        }`}
                                                                >
                                                                    <i className={`${item.icon} text-xs w-4 text-center ${isActive ? "text-white" : "text-slate-400"}`}></i>
                                                                    <span className="truncate">{item.name}</span>
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                            </>
                                        ) : (
                                            masterItems.map((item, idx) => {
                                                const isActive = item.matchPaths.some(p => p.endsWith("/") ? location.pathname.startsWith(p) : location.pathname === p);
                                                return (
                                                    <button
                                                        key={idx}
                                                        onClick={() => handleNav(item.path)}
                                                        title={item.name}
                                                        className={`w-full flex items-center justify-center px-3 py-2.5 rounded-xl text-sm transition-all duration-150 cursor-pointer ${isActive
                                                            ? "bg-blue-600 text-white font-semibold shadow-lg shadow-blue-600/30"
                                                            : "text-slate-400 hover:text-white hover:bg-slate-800/70"
                                                            }`}
                                                    >
                                                        <i className={`${item.icon} text-base`}></i>
                                                    </button>
                                                );
                                            })
                                        )}
                                    </div>
                                </div>
                            )}

                            {hasAnyReport && (
                                <div>
                                    {!isCollapsed && (
                                        <p className="px-3 mb-2 text-[10px] font-bold tracking-wider uppercase text-slate-500">
                                            Analytics
                                        </p>
                                    )}
                                    <div className="space-y-1">
                                        {!isCollapsed ? (
                                            <>
                                                <button
                                                    onClick={() => setReportsOpen(!reportsOpen)}
                                                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer text-left group ${isReportRoute
                                                        ? "text-blue-400 bg-blue-950/40 border border-blue-900/50"
                                                        : "text-slate-300 hover:text-white hover:bg-slate-800/70"
                                                        }`}
                                                >
                                                    <div className="flex items-center gap-3 truncate">
                                                        <span className={`flex items-center justify-center w-5 text-center shrink-0 text-base ${isReportRoute ? "text-blue-400" : "text-slate-400 group-hover:text-blue-400"
                                                            }`}>
                                                            <i className="fa-solid fa-chart-pie"></i>
                                                        </span>
                                                        <span className="truncate font-semibold">Reports</span>
                                                    </div>
                                                    <i className={`fa-solid fa-chevron-down text-xs transition-transform duration-200 text-slate-500 ${reportsOpen ? "rotate-180 text-blue-400" : ""
                                                        }`}></i>
                                                </button>

                                                {reportsOpen && (
                                                    <div className="ml-4 pl-3 border-l border-slate-800 space-y-1 mt-1 animate-in fade-in slide-in-from-top-1 duration-150">
                                                        {reportItems.map((item, idx) => {
                                                            const isActive = item.matchPaths.some(p => location.pathname === p);
                                                            return (
                                                                <button
                                                                    key={idx}
                                                                    onClick={() => handleNav(item.path)}
                                                                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-all duration-150 cursor-pointer text-left ${isActive
                                                                        ? "bg-blue-600 text-white font-semibold shadow-md shadow-blue-600/20"
                                                                        : "text-slate-400 hover:text-white hover:bg-slate-800/60"
                                                                        }`}
                                                                >
                                                                    <i className={`${item.icon} text-xs w-4 text-center ${isActive ? "text-white" : "text-slate-400"}`}></i>
                                                                    <span className="truncate">{item.name}</span>
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                            </>
                                        ) : (
                                            reportItems.map((item, idx) => {
                                                const isActive = item.matchPaths.some(p => location.pathname === p);
                                                return (
                                                    <button
                                                        key={idx}
                                                        onClick={() => handleNav(item.path)}
                                                        title={item.name}
                                                        className={`w-full flex items-center justify-center px-3 py-2.5 rounded-xl text-sm transition-all duration-150 cursor-pointer ${isActive
                                                            ? "bg-blue-600 text-white font-semibold shadow-lg shadow-blue-600/30"
                                                            : "text-slate-400 hover:text-white hover:bg-slate-800/70"
                                                            }`}
                                                    >
                                                        <i className={`${item.icon} text-base`}></i>
                                                    </button>
                                                );
                                            })
                                        )}
                                    </div>
                                </div>
                            )}
                        </>
                    )}
                </div>

                {/* Compact Bottom Bar */}
                <div className="p-3 border-t border-slate-800/70 bg-[#061022] shrink-0">
                    <div className={`flex items-center ${isCollapsed ? "justify-center" : "justify-between"} gap-2`}>
                        <div
                            onClick={() => handleNav("/profile")}
                            className="flex items-center gap-2.5 overflow-hidden cursor-pointer group p-1 rounded-xl hover:bg-slate-800/60 transition-colors flex-1"
                            title="View your profile"
                        >
                            <div className="relative shrink-0">
                                <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-blue-600 to-sky-400 text-white flex items-center justify-center font-bold text-xs shadow-md border border-white/10 group-hover:scale-105 transition-transform">
                                    {user.name ? user.name[0].toUpperCase() : "U"}
                                </div>
                                <span className="absolute bottom-0 right-0 w-2 h-2 bg-emerald-500 border border-[#061022] rounded-full"></span>
                            </div>

                            {!isCollapsed && (
                                <div className="flex flex-col min-w-0">
                                    <span className="text-xs font-bold text-white truncate group-hover:text-sky-300 transition-colors">
                                        {user.name || "User"}
                                    </span>
                                    <span className="text-[10px] text-slate-400 capitalize truncate">
                                        {user.role || "Member"}
                                    </span>
                                </div>
                            )}
                        </div>

                        {!isCollapsed && (
                            <button
                                onClick={handleLogout}
                                className="p-2 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                                title="Sign out"
                            >
                                <i className="fa-solid fa-arrow-right-from-bracket text-xs"></i>
                            </button>
                        )}
                    </div>
                </div>
            </aside>
        </>
    );
}

// ─── Self-Contained Layout Wrapper (Header spans entire width, Sidebar sits under it) ──
export function DashboardLayout({ children = null }) {
    const location = useLocation();
    const isChatRoute = location.pathname.startsWith("/chat");
    const contentScrollRef = useRef(null);
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [isCollapsed, setIsCollapsed] = useState(false);

    const storedUser = (() => {
        try {
            return JSON.parse(localStorage.getItem("user") || "{}");
        } catch {
            return {};
        }
    })();
    const [companies, setCompanies] = useState(storedUser.companies || []);
    const [activeCompanyId, setActiveCompanyId] = useState(
        localStorage.getItem("active_company_id") || storedUser.company_id || "1"
    );

    useEffect(() => {
        if (!localStorage.getItem("token")) return;
        const fallbackCompanyId = (() => {
            try {
                return JSON.parse(localStorage.getItem("user") || "{}")?.company_id;
            } catch {
                return null;
            }
        })();
        getCompanies()
            .then((res) => {
                if (res.data?.success && res.data.companies) {
                    setCompanies(res.data.companies);
                    const currentActive = localStorage.getItem("active_company_id") || fallbackCompanyId;
                    if (!currentActive && res.data.companies.length > 0) {
                        const firstId = String(res.data.companies[0].id);
                        setActiveCompanyId(firstId);
                        localStorage.setItem("active_company_id", firstId);
                    }
                }
            })
            .catch((err) => {
                console.error("DashboardLayout getCompanies error:", err);
            });
    }, []);

    const handleCompanyChange = useCallback(async (e) => {
        const newId = e.target.value;
        setActiveCompanyId(newId);
        localStorage.setItem("active_company_id", newId);
        try {
            const latestUser = JSON.parse(localStorage.getItem("user") || "{}");
            localStorage.setItem("user", JSON.stringify({ ...latestUser, company_id: parseInt(newId, 10) }));
        } catch {
            // ignore storage parse issues
        }
        try {
            await switchCompany(newId);
        } catch (err) {
            console.warn("Backend switch notice:", err.message);
        }
        window.location.reload();
    }, []);

    useEffect(() => {
        if (contentScrollRef.current) {
            contentScrollRef.current.scrollTop = 0;
        }
        window.scrollTo(0, 0);
    }, [location.pathname]);

    return (
        <div className="flex flex-col h-screen w-full overflow-hidden bg-slate-50 font-sans text-slate-800">
            {/* 1. Header sits across the very top (full width) */}
            <TopBar
                onMenuClick={() => setSidebarOpen(prev => !prev)}
                companies={companies}
                activeCompanyId={activeCompanyId}
                onCompanyChange={handleCompanyChange}
            />

            {/* 2. Main Row: Sidebar opens UNDER header, Main Content on right */}
            <div className="flex flex-1 min-h-0 overflow-hidden relative">
                {/* Sidebar under header */}
                <Sidebar
                    isOpen={sidebarOpen}
                    onClose={() => setSidebarOpen(false)}
                    isCollapsed={isCollapsed}
                    onToggleCollapse={() => setIsCollapsed(prev => !prev)}
                    companies={companies}
                    activeCompanyId={activeCompanyId}
                    onCompanyChange={handleCompanyChange}
                />

                {/* Content View */}
                <div
                    ref={contentScrollRef}
                    className={`flex-1 flex flex-col min-w-0 h-full ${isChatRoute ? "overflow-hidden" : "overflow-y-auto overflow-x-hidden"}`}
                >
                    <main className={`flex-1 w-full min-w-0 ${isChatRoute ? "min-h-0 flex flex-col overflow-hidden" : ""}`}>
                        {children || <Outlet />}
                    </main>
                    {!isChatRoute && <Footer />}
                </div>
            </div>
        </div>
    );
}


