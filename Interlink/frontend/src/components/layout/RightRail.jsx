import { useState, useRef, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useFloatingChat } from "../../context/FloatingChatContext";
import FloatingChatLauncher from "../chat/FloatingChatLauncher";
import FloatingBookmarksPopup from "../chat/FloatingBookmarksPopup";
import ModuleHoverFlyout, { useHoverFlyout } from "./ModuleHoverFlyout";
import { resolveOrgLogoUrl } from "../../utils/orgTheme";

/**
 * Slim, non-scrolling Right Utility Rail.
 * Houses the Organization / Company Switcher (moved from TopBar),
 * Notifications Bell + Drawer, quick utility shortcuts, and bottom Chat trigger.
 */
export default function RightRail({
    isMobileOpen = false,
    onMobileClose = () => {},
    isDeveloper = false,
    isAdmin = false,
    organization = null,
    companies = [],
    activeCompanyId = "1",
    onCompanyChange = () => {},
    notifications = [],
    unreadNotifCount = 0,
    loadingNotifications = false,
    onFetchNotifications = () => {},
    onNotificationClick = () => {},
    onMarkAllRead = () => {},
    rightRailUtilities = [],
    hoverFlyouts = {},
    canReadChat = false,
    unreadChatCount = 0,
    hasModule = () => false,
    hasPermission = () => false,
    onNavigate = () => {},
}) {
    const location = useLocation();
    const floatingChat = useFloatingChat();
    const isChatLauncherOpen = Boolean(floatingChat?.isLauncherOpen);
    const setChatLauncherOpen = floatingChat?.setIsLauncherOpen;
    const toggleChatLauncher = floatingChat?.toggleLauncher;

    const [orgOpen, setOrgOpen] = useState(false);
    const [notifOpen, setNotifOpen] = useState(false);
    const [bookmarksOpen, setBookmarksOpen] = useState(false);
    const [bookmarkCount, setBookmarkCount] = useState(0);
    const [nowMs, setNowMs] = useState(() => Date.now());
    const orgRef = useRef(null);
    const notifRef = useRef(null);
    const chatRef = useRef(null);
    const {
        activeFlyout,
        flyoutConfig,
        openForElement,
        scheduleClose,
        cancelClose,
        closeNow,
    } = useHoverFlyout(hoverFlyouts);

    useEffect(() => {
        const handleOutside = (e) => {
            if (orgRef.current && !orgRef.current.contains(e.target)) {
                setOrgOpen(false);
            }
            if (notifRef.current && !notifRef.current.contains(e.target)) {
                setNotifOpen(false);
            }
            const clickedFloatingDock = Boolean(
                e.target?.closest?.('[data-floating-chat-dock="true"]')
            );
            if (
                chatRef.current &&
                !chatRef.current.contains(e.target) &&
                !clickedFloatingDock
            ) {
                setChatLauncherOpen?.(false);
            }
        };
        const handleKeyDown = (e) => {
            if (e.key === "Escape") {
                setOrgOpen(false);
                setNotifOpen(false);
                setChatLauncherOpen?.(false);
            }
        };
        document.addEventListener("mousedown", handleOutside);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("mousedown", handleOutside);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [setChatLauncherOpen]);

    const isOnChatRoute = location.pathname.startsWith("/chat");

    const activeCompany =
        companies.find((c) => String(c.id) === String(activeCompanyId)) || companies[0];
    const activeCompanyName = activeCompany?.name || "Default Organization";
    const orgDisplayName = organization?.name || activeCompanyName;
    const orgLogoSrc = resolveOrgLogoUrl(organization?.logo_url);
    const orgInitials = orgDisplayName
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0].toUpperCase())
        .join("") || "ORG";

    const formatRelativeTime = (ts) => {
        if (!ts) return "";
        const diffSec = Math.max(0, Math.floor((nowMs - new Date(ts).getTime()) / 1000));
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
                return { icon: "fa-solid fa-calendar-plus", cls: "org-accent-icon-box" };
            case "calendar_update":
                return { icon: "fa-solid fa-calendar-day", cls: "org-accent-icon-box" };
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

    const handleNav = (path) => {
        closeNow();
        setChatLauncherOpen?.(false);
        onNavigate(path);
        onMobileClose();
    };

    return (
        <>
            {/* Mobile backdrop */}
            {isMobileOpen && (
                <div
                    onClick={onMobileClose}
                    className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px] z-40 lg:hidden"
                    aria-hidden="true"
                />
            )}

            <aside
                style={{ backgroundColor: "var(--org-rail-right-bg, rgba(11, 25, 49, 0.2))" }}
                className={`fixed lg:static inset-y-0 right-0 z-50 lg:z-[80] w-[72px] h-full backdrop-blur-md border-l border-white/15 text-slate-100 flex flex-col items-center justify-between py-2.5 select-none shrink-0 overflow-visible transition-transform duration-200 ease-out ${
                    isMobileOpen ? "translate-x-0" : "translate-x-full lg:translate-x-0"
                }`}
            >
                {/* Top Stack: Organization Branding + Switcher + Notifications Bell */}
                <div className="flex flex-col items-center gap-2.5 w-full px-1.5 shrink-0">
                    {/* Organization Logo & Name (with Switcher Popover) */}
                    <div className="relative flex flex-col items-center w-full" ref={orgRef}>
                        <button
                            type="button"
                            onClick={() => {
                                setNotifOpen(false);
                                setChatLauncherOpen?.(false);
                                setOrgOpen((v) => !v);
                            }}
                            title={isDeveloper ? "Platform Control (Developer Scope)" : `${orgDisplayName} (${activeCompanyName})`}
                            className="w-full flex flex-col items-center gap-1 group cursor-pointer focus:outline-none"
                        >
                            <div className="relative w-10 h-10">
                                <span
                                    style={
                                        !isDeveloper && orgOpen
                                            ? {
                                                  boxShadow: "0 0 0 2px var(--org-rail-accent, #2563EB)",
                                                  ...(orgLogoSrc ? {} : { backgroundColor: "var(--org-rail-accent, #2563EB)" }),
                                              }
                                            : undefined
                                    }
                                    className={`w-full h-full rounded-xl flex items-center justify-center border transition-all overflow-hidden ${
                                        isDeveloper
                                            ? "bg-purple-950/70 border-purple-500/40 text-purple-300 hover:bg-purple-900/70"
                                            : orgLogoSrc
                                                ? "bg-white/95 border-white/30 shadow-sm group-hover:scale-105"
                                                : orgOpen
                                                    ? "text-white border-white/40 shadow-md"
                                                    : "bg-slate-800/80 border-slate-700/70 text-slate-300 group-hover:text-white group-hover:border-white/40"
                                    }`}
                                >
                                    {isDeveloper ? (
                                        <i className="fa-solid fa-shield-halved text-xs"></i>
                                    ) : orgLogoSrc ? (
                                        <img
                                            src={orgLogoSrc}
                                            alt={orgDisplayName}
                                            className="w-full h-full object-contain p-0.5"
                                        />
                                    ) : (
                                        <span className="text-[11px] font-extrabold tracking-tight leading-none">
                                            {orgInitials}
                                        </span>
                                    )}
                                </span>
                                {!isDeveloper && companies.length > 1 && (
                                    <span
                                        style={{ backgroundColor: "var(--org-rail-accent, #2563EB)" }}
                                        className="absolute -bottom-1 -right-1 z-10 w-4 h-4 rounded-full text-white text-[8px] flex items-center justify-center ring-2 ring-slate-900/70 shadow-sm"
                                    >
                                        <i className="fa-solid fa-repeat"></i>
                                    </span>
                                )}
                            </div>
                            {!isDeveloper && (
                                <span
                                    style={{ color: "var(--org-rail-right-icon, #E2E8F0)" }}
                                    className="text-[9.5px] font-bold leading-tight text-center line-clamp-2 break-words w-full px-0.5"
                                >
                                    {orgDisplayName}
                                </span>
                            )}
                        </button>

                        {orgOpen && (
                            <div className="fixed lg:absolute right-[78px] top-2.5 lg:top-0 w-72 bg-white border border-slate-200 rounded-2xl shadow-2xl py-2.5 z-[80] animate-in fade-in slide-in-from-right-1 duration-150">
                                {isDeveloper ? (
                                    <div className="px-4 py-2">
                                        <div className="flex items-center gap-2 text-purple-700">
                                            <i className="fa-solid fa-shield-halved text-sm"></i>
                                            <span className="text-xs font-bold uppercase tracking-wider">Platform Control</span>
                                        </div>
                                        <p className="text-[11px] text-slate-500 mt-1">
                                            Operating in Developer Super-Admin scope across tenant organizations.
                                        </p>
                                    </div>
                                ) : (
                                    <>
                                        {/* Organization Brand Banner */}
                                        <div className="px-4 pb-2.5 border-b border-slate-100 flex items-center gap-2.5">
                                            <div className="w-10 h-10 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
                                                {orgLogoSrc ? (
                                                    <img
                                                        src={orgLogoSrc}
                                                        alt={orgDisplayName}
                                                        className="w-full h-full object-contain p-0.5"
                                                    />
                                                ) : (
                                                    <span className="text-xs font-extrabold text-slate-600">
                                                        {orgInitials}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                                    Organization
                                                </p>
                                                <p className="text-xs font-bold text-slate-900 truncate mt-0.5">
                                                    {orgDisplayName}
                                                </p>
                                                {(isAdmin || hasPermission("organization_master", "read") || hasPermission("organization_master", "update")) && (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setOrgOpen(false);
                                                            handleNav("/admin/organization");
                                                        }}
                                                        className="text-[10px] font-bold org-accent-text hover:underline cursor-pointer mt-0.5 inline-flex items-center gap-1"
                                                    >
                                                        <i className="fa-solid fa-palette text-[9px]"></i>
                                                        <span>Customize Logo & Theme</span>
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        {/* Active Company Row */}
                                        <div className="px-4 py-2 border-b border-slate-100 flex items-center justify-between">
                                            <div className="min-w-0">
                                                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                                    Active Workspace
                                                </p>
                                                <p className="text-xs font-bold text-slate-800 truncate mt-0.5">
                                                    {activeCompanyName}
                                                </p>
                                            </div>
                                            {isAdmin && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setOrgOpen(false);
                                                        handleNav("/admin/companies");
                                                    }}
                                                    className="text-[11px] font-bold org-accent-text hover:underline shrink-0 cursor-pointer ml-2"
                                                >
                                                    Manage
                                                </button>
                                            )}
                                        </div>

                                        {companies.length > 1 ? (
                                            <div className="p-1.5 max-h-60 overflow-y-auto space-y-0.5 thin-scrollbar">
                                                <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                                    Switch Organization
                                                </p>
                                                {companies.map((c) => {
                                                    const selected = String(c.id) === String(activeCompanyId);
                                                    return (
                                                        <button
                                                            key={c.id}
                                                            type="button"
                                                            onClick={() => {
                                                                setOrgOpen(false);
                                                                if (!selected) {
                                                                    onCompanyChange({ target: { value: String(c.id) } });
                                                                }
                                                            }}
                                                            className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-left transition-colors cursor-pointer ${
                                                                selected
                                                                    ? "bg-[var(--org-rail-accent-soft)] org-accent-text"
                                                                    : "text-slate-700 hover:bg-slate-50"
                                                            }`}
                                                        >
                                                            <span className="truncate">{c.name}</span>
                                                            {selected && (
                                                                <i className="fa-solid fa-check org-accent-text text-[11px] shrink-0"></i>
                                                            )}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        ) : (
                                            <div className="px-4 pt-2 text-[11px] text-slate-400 flex items-center gap-1.5">
                                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                                <span>Active workspace organization</span>
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Notifications Bell */}
                    {!isDeveloper && (
                        <div className="relative flex justify-center w-full" ref={notifRef}>
                            <button
                                type="button"
                                onClick={() => {
                                    setOrgOpen(false);
                                    setChatLauncherOpen?.(false);
                                    const next = !notifOpen;
                                    setNotifOpen(next);
                                    if (next) {
                                        setNowMs(Date.now());
                                        onFetchNotifications();
                                    }
                                }}
                                title="Notifications"
                                style={
                                    notifOpen
                                        ? { backgroundColor: "var(--org-rail-accent, #2563EB)", color: "#FFFFFF" }
                                        : { color: "var(--org-rail-right-icon, #E2E8F0)" }
                                }
                                className={`relative w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                                    notifOpen
                                        ? "shadow-sm"
                                        : "hover:bg-white/15"
                                }`}
                            >
                                <i className="fa-regular fa-bell text-sm"></i>
                                {unreadNotifCount > 0 && (
                                    <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-[#ef4444] text-white text-[9px] font-extrabold rounded-full flex items-center justify-center leading-none ring-2 ring-slate-900/50">
                                        {unreadNotifCount > 99 ? "99+" : unreadNotifCount}
                                    </span>
                                )}
                            </button>

                            {notifOpen && (
                                <div className="fixed lg:absolute right-[78px] top-12 lg:top-0 w-80 sm:w-96 bg-white border border-slate-200 rounded-2xl shadow-2xl py-2.5 z-[80] animate-in fade-in slide-in-from-right-1 duration-150">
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
                                                onClick={onMarkAllRead}
                                                className="text-[11px] font-bold org-accent-text hover:opacity-80 cursor-pointer"
                                            >
                                                Mark all read
                                            </button>
                                        )}
                                    </div>

                                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 thin-scrollbar">
                                        {loadingNotifications && notifications.length === 0 ? (
                                            <div className="py-8 text-center text-xs text-slate-400">
                                                <i className="fa-solid fa-circle-notch fa-spin org-accent-text mr-1.5"></i>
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
                                                        onClick={() => {
                                                            setNotifOpen(false);
                                                            onMobileClose();
                                                            onNotificationClick(n);
                                                        }}
                                                        className={`p-3 hover:bg-slate-50 transition-colors flex items-start gap-3 cursor-pointer ${
                                                            !n.is_read ? "bg-[var(--org-rail-accent-soft)]" : ""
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
                                                                    <span
                                                                        className="w-2 h-2 rounded-full shrink-0"
                                                                        style={{ backgroundColor: "var(--org-rail-accent)" }}
                                                                    ></span>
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

                                    <div className="pt-2 px-4 border-t border-slate-100 flex items-center justify-between text-[11px]">
                                        {hasModule("calendar") && (isAdmin || hasPermission("calendar", "read")) ? (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setNotifOpen(false);
                                                    handleNav("/calendar");
                                                }}
                                                className="font-semibold text-slate-600 hover:text-[var(--org-rail-accent)] cursor-pointer"
                                            >
                                                Calendar
                                            </button>
                                        ) : <span />}
                                        {hasModule("reminders") && (isAdmin || hasPermission("reminders", "read")) && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setNotifOpen(false);
                                                    handleNav("/reminders");
                                                }}
                                                className="font-bold org-accent-text hover:opacity-80 cursor-pointer"
                                            >
                                                Reminder Center &rarr;
                                            </button>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Divider + Utility Icons (Notes, Announcements, Calendar, Reminders) */}
                    {rightRailUtilities.length > 0 && (
                        <div className="w-6 h-px bg-white/15 my-0.5" />
                    )}

                    {rightRailUtilities.map((util) => {
                        const active = util.match(location.pathname);
                        const flyoutKey = util.moduleId;
                        const hasFlyout = Boolean(flyoutKey && hoverFlyouts?.[flyoutKey]) && !orgOpen && !notifOpen && !bookmarksOpen && !isChatLauncherOpen;
                        return (
                            <button
                                key={util.id}
                                type="button"
                                onClick={() => handleNav(util.path)}
                                onMouseEnter={(e) => {
                                    if (hasFlyout) openForElement(flyoutKey, e.currentTarget);
                                }}
                                onMouseLeave={scheduleClose}
                                title={util.title}
                                style={!active ? { color: "var(--org-rail-right-icon, #E2E8F0)" } : undefined}
                                className={`relative w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                                    active
                                        ? `${util.activeColor} border`
                                        : "hover:bg-white/15"
                                }`}
                            >
                                <i className={`${util.icon} text-sm`}></i>
                                {util.badge > 0 && (
                                    <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-slate-900/50" />
                                )}
                            </button>
                        );
                    })}
                </div>

                {/* Bottom Bookmarks + Chat Quick Button + Floating Launcher */}
                <div
                    ref={chatRef}
                    className="relative pt-2 border-t border-white/15 w-full flex flex-col items-center gap-2 shrink-0"
                >
                    {canReadChat && !isDeveloper && (
                        <>
                            <button
                                type="button"
                                onClick={() => {
                                    setOrgOpen(false);
                                    setNotifOpen(false);
                                    setChatLauncherOpen?.(false);
                                    setBookmarksOpen((v) => !v);
                                }}
                                title="Bookmarked Messages"
                                className={`relative w-9 h-9 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                                    bookmarksOpen
                                        ? "bg-amber-500 text-white shadow-lg shadow-amber-500/30"
                                        : "bg-amber-500/20 text-amber-300 hover:bg-amber-500 hover:text-white"
                                }`}
                            >
                                <i className="fa-solid fa-bookmark text-sm"></i>
                                {bookmarkCount > 0 && (
                                    <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-amber-500 text-white text-[9px] font-extrabold rounded-full flex items-center justify-center leading-none ring-2 ring-slate-900/50">
                                        {bookmarkCount > 99 ? "99+" : bookmarkCount}
                                    </span>
                                )}
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    setBookmarksOpen(false);
                                    if (isOnChatRoute) {
                                        handleNav("/chat");
                                        return;
                                    }
                                    setOrgOpen(false);
                                    setNotifOpen(false);
                                    toggleChatLauncher?.();
                                }}
                                title="Chat & Communication"
                                style={
                                    isOnChatRoute || isChatLauncherOpen
                                        ? { backgroundColor: "var(--org-rail-accent, #2563EB)" }
                                        : undefined
                                }
                                className={`relative w-9 h-9 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                                    isOnChatRoute || isChatLauncherOpen
                                        ? "text-white shadow-lg"
                                        : "bg-[var(--org-rail-accent-soft)] org-accent-text hover:bg-[var(--org-rail-accent)] hover:text-white"
                                }`}
                            >
                                <i className="fa-solid fa-comment-dots text-sm"></i>
                                {unreadChatCount > 0 && (
                                    <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-rose-500 text-white text-[9px] font-extrabold rounded-full flex items-center justify-center leading-none ring-2 ring-slate-900/50">
                                        {unreadChatCount > 99 ? "99+" : unreadChatCount}
                                    </span>
                                )}
                            </button>

                            {isChatLauncherOpen && (
                                <FloatingChatLauncher
                                    onClose={() => setChatLauncherOpen?.(false)}
                                    onChatOpened={onMobileClose}
                                    onNavigate={handleNav}
                                    isAdmin={isAdmin}
                                    hasPermission={hasPermission}
                                />
                            )}
                        </>
                    )}
                </div>
            </aside>

            {canReadChat && !isDeveloper && (
                <FloatingBookmarksPopup
                    isOpen={bookmarksOpen}
                    onClose={() => setBookmarksOpen(false)}
                    onNavigate={(path) => {
                        onNavigate(path);
                        onMobileClose();
                    }}
                    onCountChange={setBookmarkCount}
                />
            )}

            {flyoutConfig && activeFlyout && !orgOpen && !notifOpen && !bookmarksOpen && !isChatLauncherOpen && (
                <ModuleHoverFlyout
                    key={flyoutConfig.id}
                    config={flyoutConfig}
                    anchorRect={activeFlyout.rect}
                    side="left"
                    onMouseEnter={cancelClose}
                    onMouseLeave={scheduleClose}
                    onNavigate={handleNav}
                    onClose={closeNow}
                />
            )}
        </>
    );
}
