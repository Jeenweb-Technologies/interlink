import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useNavigate, useLocation, Outlet } from "react-router-dom";
import toast from "react-hot-toast";
import {
    logoutUser,
    getSidebarPreferences,
    updateSidebarPreferences,
} from "../api/authApi";
import { getCompanies, switchCompany, getOrganizationBranding } from "../api/companyApi";
import {
    DEFAULT_ORG_THEME,
    applyOrgThemeToRoot,
    readCachedOrgBranding,
    writeCachedOrgBranding,
    resolveOrgLogoUrl,
} from "../utils/orgTheme";
import { getDashboardPreferences } from "../api/dashboardApi";
import { usePermission } from "../context/PermissionContext";
import { getAnnouncementStats } from "../api/announcementApi";
import { getPollStats } from "../api/pollApi";
import { getWorkflowInbox } from "../api/workflowApi";
import { getConversations } from "../api/chatApi";
import {
    getNotifications,
    markNotificationRead,
    markAllNotificationsRead,
} from "../api/notificationApi";
import Footer from "./Footer";
import TopBar, { InterlinkLogo } from "./layout/TopBar";
import LeftRail from "./layout/LeftRail";
import RightRail from "./layout/RightRail";
import AppsLauncherModal from "./layout/AppsLauncherModal";
import SearchModal from "./layout/SearchModal";
import ModuleSubSidebar from "./layout/ModuleSubSidebar";
import { buildNavigationModel } from "./layout/navigationConfig";
import { buildHoverFlyoutConfig } from "./layout/subNavConfig";
import { SubSidebarProvider } from "../context/SubSidebarContext";
import dashboardBg from "../assets/dashboard-bg.jpg";

export { InterlinkLogo, TopBar };

const readStoredUser = () => {
    try {
        return JSON.parse(localStorage.getItem("user") || "{}");
    } catch {
        return {};
    }
};

const readStoredSidebarPrefs = (userObj) => {
    if (userObj?.sidebar_preferences && Array.isArray(userObj.sidebar_preferences.leftRailModules)) {
        return userObj.sidebar_preferences;
    }
    if (userObj?.id) {
        try {
            const raw = localStorage.getItem(`interlink_sidebar_prefs_${userObj.id}`);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && Array.isArray(parsed.leftRailModules)) {
                    return parsed;
                }
            }
        } catch {
            // ignore storage parse issues
        }
    }
    return null;
};

const persistLocalSidebarPrefs = (userId, prefs) => {
    try {
        if (userId) {
            if (prefs) {
                localStorage.setItem(`interlink_sidebar_prefs_${userId}`, JSON.stringify(prefs));
            } else {
                localStorage.removeItem(`interlink_sidebar_prefs_${userId}`);
            }
        }
        const latest = readStoredUser();
        if (latest && latest.id) {
            localStorage.setItem(
                "user",
                JSON.stringify({ ...latest, sidebar_preferences: prefs })
            );
        }
    } catch {
        // ignore storage write errors
    }
};

/**
 * Backward-compatible Sidebar wrapper (delegates to LeftRail).
 */
export default function Sidebar({
    isOpen = false,
    onClose = () => {},
    onOpenSearch = () => {},
    onOpenApps = () => {},
    isAppsOpen = false,
}) {
    const navigate = useNavigate();
    const location = useLocation();
    const [user, setUser] = useState(readStoredUser);
    const { hasPermission, hasModule } = usePermission();
    const isDeveloper = user.role === "super_admin" || user.role === "super admin" || user.role === "developer";
    const isAdmin = (user.role === "admin" || user.role === "super admin" || user.role === "super_admin") && !isDeveloper;

    useEffect(() => {
        const syncUser = () => setUser(readStoredUser());
        window.addEventListener("auth-change", syncUser);
        window.addEventListener("user-profile-synced", syncUser);
        return () => {
            window.removeEventListener("auth-change", syncUser);
            window.removeEventListener("user-profile-synced", syncUser);
        };
    }, []);

    const nav = useMemo(
        () =>
            buildNavigationModel({
                isAdmin,
                isDeveloper,
                hasModule,
                hasPermission,
                sidebarPreferences: readStoredSidebarPrefs(user),
            }),
        [isAdmin, isDeveloper, hasModule, hasPermission, user]
    );

    const isAppsActive = [...nav.secondaryModules, ...nav.masterItems, ...nav.reportItems].some((item) =>
        (item.matchPaths || [item.path]).some((p) =>
            p.endsWith("/") ? location.pathname.startsWith(p) : location.pathname === p || location.pathname.startsWith(`${p}/`)
        )
    );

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

    return (
        <LeftRail
            isMobileOpen={isOpen}
            onMobileClose={onClose}
            user={user}
            primaryModules={nav.primaryModules}
            quickActions={nav.quickActions}
            hasAppsMenu={nav.hasAppsMenu}
            isAppsActive={isAppsActive}
            isAppsOpen={isAppsOpen}
            onOpenApps={onOpenApps}
            onOpenSearch={onOpenSearch}
            onNavigate={(path) => navigate(path)}
            onLogout={handleLogout}
        />
    );
}

/**
 * Dual-Rail Application Shell:
 *   LeftRail (fixed 72px, no scroll, no collapse)
 *   Center Column (TopBar + scrollable <Outlet /> + Footer)
 *   RightRail (fixed 54px, no scroll, Organization Switcher + Notifications + Utilities)
 */
export function DashboardLayout({ children = null }) {
    const navigate = useNavigate();
    const location = useLocation();
    const isChatRoute = location.pathname.startsWith("/chat");
    const isDashboardHome = location.pathname === "/user/home";
    const contentScrollRef = useRef(null);

    const [mobileLeftOpen, setMobileLeftOpen] = useState(false);
    const [mobileRightOpen, setMobileRightOpen] = useState(false);
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const [isAppsOpen, setIsAppsOpen] = useState(false);

    const [user, setUser] = useState(readStoredUser);
    const [organization, setOrganization] = useState(() => {
        const u = readStoredUser();
        return readCachedOrgBranding(u?.organization_id || 1);
    });
    const [sidebarPreferences, setSidebarPreferences] = useState(() =>
        readStoredSidebarPrefs(readStoredUser())
    );

    useEffect(() => {
        const syncUser = () => {
            const latest = readStoredUser();
            setUser(latest);
            setSidebarPreferences(readStoredSidebarPrefs(latest));
        };
        window.addEventListener("auth-change", syncUser);
        window.addEventListener("user-profile-synced", syncUser);
        return () => {
            window.removeEventListener("auth-change", syncUser);
            window.removeEventListener("user-profile-synced", syncUser);
        };
    }, []);

    const userId = user?.id;
    const orgId = user?.organization_id || 1;
    const dashCompanyId = localStorage.getItem("active_company_id") || user?.company_id || "1";
    const bgCacheKey = `interlink_dash_bg_${userId || "anon"}_${dashCompanyId}`;

    const [customDashboardBg, setCustomDashboardBg] = useState(() => {
        try {
            return localStorage.getItem(bgCacheKey) || null;
        } catch {
            return null;
        }
    });

    useEffect(() => {
        try {
            setCustomDashboardBg(localStorage.getItem(bgCacheKey) || null);
        } catch {
            setCustomDashboardBg(null);
        }
    }, [bgCacheKey]);

    useEffect(() => {
        const handleBgChange = (e) => {
            const nextBg = e?.detail?.backgroundImage ?? null;
            setCustomDashboardBg(nextBg);
            try {
                if (nextBg) localStorage.setItem(bgCacheKey, nextBg);
                else localStorage.removeItem(bgCacheKey);
            } catch {
                // ignore storage errors
            }
        };
        window.addEventListener("dashboard-background-change", handleBgChange);
        return () => window.removeEventListener("dashboard-background-change", handleBgChange);
    }, [bgCacheKey]);

    useEffect(() => {
        if (!isDashboardHome || !localStorage.getItem("token") || !userId) return;
        const role = String(user?.role || "").toLowerCase();
        if (role === "developer" || role === "super_admin" || role === "super admin") return;
        let active = true;
        getDashboardPreferences()
            .then((res) => {
                if (!active || !res.data?.success) return;
                const bg = res.data.data?.backgroundImage || null;
                setCustomDashboardBg(bg);
                try {
                    if (bg) localStorage.setItem(bgCacheKey, bg);
                    else localStorage.removeItem(bgCacheKey);
                } catch {
                    // ignore
                }
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, [isDashboardHome, userId, user?.role, bgCacheKey]);

    const resolvedDashboardBg = useMemo(() => {
        if (customDashboardBg) {
            return resolveOrgLogoUrl(customDashboardBg) || dashboardBg;
        }
        return dashboardBg;
    }, [customDashboardBg]);

    // ─── Organization Branding & Theme Sync ─────────────────────────────────────
    useEffect(() => {
        const cached = readCachedOrgBranding(orgId);
        if (cached?.theme_config) {
            applyOrgThemeToRoot(cached.theme_config);
        }

        if (!localStorage.getItem("token") || !userId) {
            applyOrgThemeToRoot(DEFAULT_ORG_THEME);
            return;
        }

        let active = true;
        getOrganizationBranding()
            .then((res) => {
                if (!active || !res.data?.success || !res.data.organization) return;
                const org = res.data.organization;
                setOrganization(org);
                writeCachedOrgBranding(org.id || orgId, org);
                applyOrgThemeToRoot(org.theme_config);
            })
            .catch(() => {});

        const handleBrandingUpdate = (e) => {
            if (e?.detail) {
                setOrganization(e.detail);
                writeCachedOrgBranding(e.detail.id || orgId, e.detail);
                applyOrgThemeToRoot(e.detail.theme_config);
            } else {
                getOrganizationBranding()
                    .then((res) => {
                        if (res.data?.success && res.data.organization) {
                            const org = res.data.organization;
                            setOrganization(org);
                            writeCachedOrgBranding(org.id || orgId, org);
                            applyOrgThemeToRoot(org.theme_config);
                        }
                    })
                    .catch(() => {});
            }
        };

        window.addEventListener("org-branding-updated", handleBrandingUpdate);
        return () => {
            active = false;
            window.removeEventListener("org-branding-updated", handleBrandingUpdate);
        };
    }, [userId, orgId]);

    useEffect(() => {
        if (!localStorage.getItem("token") || !userId) return;
        let active = true;
        getSidebarPreferences()
            .then((res) => {
                if (!active || !res.data?.success) return;
                const prefs = res.data.preferences || null;
                setSidebarPreferences(prefs);
                persistLocalSidebarPrefs(userId, prefs);
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, [userId]);

    const handleSaveSidebarPreferences = useCallback(
        async (nextLeftRailIds) => {
            const nextPrefs = { leftRailModules: nextLeftRailIds };
            setSidebarPreferences(nextPrefs);
            persistLocalSidebarPrefs(userId, nextPrefs);
            try {
                const res = await updateSidebarPreferences(nextPrefs);
                const saved = res.data?.preferences || nextPrefs;
                setSidebarPreferences(saved);
                persistLocalSidebarPrefs(userId, saved);
                toast.success("Left sidebar layout saved");
            } catch (err) {
                toast.error(err.response?.data?.message || "Failed to save sidebar layout to server");
            }
        },
        [userId]
    );

    const { hasPermission, hasModule, loading: permissionLoading } = usePermission();
    const isDeveloper = user.role === "super_admin" || user.role === "super admin" || user.role === "developer";
    const isAdmin = (user.role === "admin" || user.role === "super admin" || user.role === "super_admin") && !isDeveloper;

    const [companies, setCompanies] = useState(user.companies || []);
    const [activeCompanyId, setActiveCompanyId] = useState(
        localStorage.getItem("active_company_id") || user.company_id || "1"
    );

    const [notifications, setNotifications] = useState([]);
    const [unreadNotifCount, setUnreadNotifCount] = useState(0);
    const [loadingNotifications, setLoadingNotifications] = useState(false);

    const [unreadChatCount, setUnreadChatCount] = useState(0);
    const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);
    const [unackAnnouncementsCount, setUnackAnnouncementsCount] = useState(0);
    const [pendingPollsCount, setPendingPollsCount] = useState(0);

    // ─── Global Ctrl+K / Cmd+K Shortcut for SearchModal ─────────────────────────
    useEffect(() => {
        const handleKeyDown = (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                setIsAppsOpen(false);
                setIsSearchOpen(true);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, []);

    // ─── Companies / Organization Switcher ──────────────────────────────────────
    useEffect(() => {
        if (!localStorage.getItem("token")) return;
        const fallbackCompanyId = readStoredUser()?.company_id;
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

    // ─── Notifications ──────────────────────────────────────────────────────────
    const fetchNotifications = useCallback(() => {
        if (!localStorage.getItem("token") || isDeveloper) return;
        getNotifications(25)
            .then((res) => {
                if (res.data?.success) {
                    setNotifications(res.data.data || []);
                    setUnreadNotifCount(res.data.unreadCount || 0);
                }
            })
            .catch(() => {
                // Silently ignore transient fetch errors
            })
            .finally(() => {
                setLoadingNotifications(false);
            });
    }, [isDeveloper]);

    const handleFetchNotifications = useCallback(() => {
        if (!localStorage.getItem("token") || isDeveloper) return;
        setLoadingNotifications(true);
        fetchNotifications();
    }, [fetchNotifications, isDeveloper]);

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
            } catch {
                // ignore
            }
        }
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
        } catch {
            // ignore
        }
    };

    // ─── Live Badges (Chat, Approvals, Announcements, Polls) ───────────────────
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

    // ─── Navigation, Logout & Scroll Reset ──────────────────────────────────────
    const handleNavigate = useCallback((path) => {
        setMobileLeftOpen(false);
        setMobileRightOpen(false);
        navigate(path);
    }, [navigate]);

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
        applyOrgThemeToRoot(DEFAULT_ORG_THEME);
        window.dispatchEvent(new Event("auth-change"));
        navigate("/");
    };

    useEffect(() => {
        if (contentScrollRef.current) {
            contentScrollRef.current.scrollTop = 0;
        }
        window.scrollTo(0, 0);
        if (isDashboardHome) {
            const brandTitle = organization?.name?.trim() || "Interlink";
            document.title = `User Dashboard - ${brandTitle}`;
        }
    }, [location.pathname, isDashboardHome, organization?.name]);

    // ─── Navigation Model ───────────────────────────────────────────────────────
    const nav = useMemo(
        () =>
            buildNavigationModel({
                isAdmin,
                isDeveloper,
                hasModule,
                hasPermission,
                unreadChatCount,
                pendingApprovalsCount,
                unackAnnouncementsCount,
                pendingPollsCount,
                sidebarPreferences,
            }),
        [
            isAdmin,
            isDeveloper,
            hasModule,
            hasPermission,
            unreadChatCount,
            pendingApprovalsCount,
            unackAnnouncementsCount,
            pendingPollsCount,
            sidebarPreferences,
        ]
    );

    const hoverFlyouts = useMemo(
        () =>
            buildHoverFlyoutConfig({
                isAdmin,
                isDeveloper,
                hasModule,
                hasPermission,
                unackAnnouncementsCount,
                pendingPollsCount,
            }),
        [
            isAdmin,
            isDeveloper,
            hasModule,
            hasPermission,
            unackAnnouncementsCount,
            pendingPollsCount,
        ]
    );

    const isAppsActive = useMemo(() => {
        const allApps = [...nav.secondaryModules, ...nav.masterItems, ...nav.reportItems];
        return allApps.some((item) =>
            (item.matchPaths || [item.path]).some((p) =>
                p.endsWith("/")
                    ? location.pathname.startsWith(p)
                    : location.pathname === p || location.pathname.startsWith(`${p}/`)
            )
        );
    }, [nav.secondaryModules, nav.masterItems, nav.reportItems, location.pathname]);

    return (
        <SubSidebarProvider pendingApprovalsCount={pendingApprovalsCount}>
            <div className="flex h-screen w-full overflow-hidden bg-[#F6F8FB] font-sans text-slate-800">
                {/* 1. Left Rail (Full height, non-scrolling, icon + label below) */}
                <LeftRail
                    isMobileOpen={mobileLeftOpen}
                    onMobileClose={() => setMobileLeftOpen(false)}
                    user={user}
                    primaryModules={nav.primaryModules}
                    quickActions={nav.quickActions}
                    hoverFlyouts={hoverFlyouts}
                    hasAppsMenu={nav.hasAppsMenu}
                    isAppsActive={isAppsActive}
                    isAppsOpen={isAppsOpen}
                    onOpenApps={() => setIsAppsOpen(true)}
                    onOpenSearch={() => setIsSearchOpen(true)}
                    onNavigate={handleNavigate}
                    onLogout={handleLogout}
                />

                {/* 1b. Permanent Docked Module Sub-Sidebar (Reports, Documents, Mail, etc.) */}
                <ModuleSubSidebar />

            {/* 2. Center Workspace + Right Rail Wrapper */}
            <div className="relative flex-1 flex min-w-0 h-full overflow-hidden">
                {isDashboardHome && (
                    <>
                        <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 bg-cover bg-center bg-no-repeat"
                            style={{ backgroundImage: `url(${resolvedDashboardBg})` }}
                        />
                        <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/20 via-transparent to-white/20"
                        />
                    </>
                )}

                {/* Center Workspace Column (Breadcrumb Bar on subpages + Scrollable Content + Footer) */}
                <div className={`relative flex-1 flex flex-col min-w-0 h-full overflow-hidden ${isDashboardHome ? "bg-transparent" : "bg-[#F6F8FB]"}`}>
                    {!isDashboardHome ? (
                        <TopBar
                            onMenuClick={() => setMobileLeftOpen((v) => !v)}
                            onRightMenuClick={() => setMobileRightOpen((v) => !v)}
                            unreadNotifCount={unreadNotifCount}
                            isDeveloper={isDeveloper}
                            orgName={organization?.name || ""}
                        />
                    ) : (
                        <div className="lg:hidden flex items-center justify-between px-3 pt-2.5 z-20 shrink-0">
                            <button
                                type="button"
                                onClick={() => setMobileLeftOpen((v) => !v)}
                                className="p-2 rounded-xl bg-white/70 backdrop-blur-md text-slate-700 hover:bg-white shadow-xs transition-colors cursor-pointer"
                                title="Open navigation"
                                aria-label="Open navigation"
                            >
                                <i className="fa-solid fa-bars text-sm"></i>
                            </button>
                            <button
                                type="button"
                                onClick={() => setMobileRightOpen((v) => !v)}
                                className="relative p-2 rounded-xl bg-white/70 backdrop-blur-md text-slate-700 hover:bg-white shadow-xs transition-colors cursor-pointer"
                                title="Organization & Utilities"
                                aria-label="Organization & Utilities"
                            >
                                <i className="fa-regular fa-bell text-sm"></i>
                                {unreadNotifCount > 0 && (
                                    <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500"></span>
                                )}
                            </button>
                        </div>
                    )}

                    <div
                        ref={contentScrollRef}
                        className={`flex-1 flex flex-col min-w-0 min-h-0 thin-scrollbar ${
                            isChatRoute ? "overflow-hidden" : "overflow-y-auto overflow-x-hidden"
                        }`}
                    >
                        <main className={`flex-1 w-full min-w-0 ${isChatRoute ? "min-h-0 flex flex-col overflow-hidden" : ""}`}>
                            {children || <Outlet />}
                        </main>
                        {!isChatRoute && <Footer transparent={isDashboardHome} />}
                    </div>
                </div>

                {/* 3. Right Rail (Full height, non-scrolling, Org Switcher + Notifications + Utilities) */}
                <RightRail
                    isMobileOpen={mobileRightOpen}
                    onMobileClose={() => setMobileRightOpen(false)}
                    isDeveloper={isDeveloper}
                    isAdmin={isAdmin}
                    organization={organization}
                    companies={companies}
                    activeCompanyId={activeCompanyId}
                    onCompanyChange={handleCompanyChange}
                    notifications={notifications}
                    unreadNotifCount={unreadNotifCount}
                    loadingNotifications={loadingNotifications}
                    onFetchNotifications={handleFetchNotifications}
                    onNotificationClick={handleNotificationClick}
                    onMarkAllRead={handleMarkAllRead}
                    rightRailUtilities={nav.rightRailUtilities}
                    hoverFlyouts={hoverFlyouts}
                    canReadChat={nav.canReadChat}
                    unreadChatCount={unreadChatCount}
                    hasModule={hasModule}
                    hasPermission={hasPermission}
                    onNavigate={handleNavigate}
                />
            </div>

            {/* 4. 3x3 Apps, Masters & Reports Launcher + Left Sidebar Customizer */}
            {isAppsOpen && (
                <AppsLauncherModal
                    isOpen={isAppsOpen}
                    onClose={() => setIsAppsOpen(false)}
                    onNavigate={handleNavigate}
                    secondaryModules={nav.secondaryModules}
                    masterItems={nav.masterItems}
                    reportItems={nav.reportItems}
                    customizableModules={nav.customizableModules}
                    activeLeftRailIds={nav.activeLeftRailIds}
                    defaultLeftRailIds={nav.defaultLeftRailIds}
                    onSaveSidebarPreferences={handleSaveSidebarPreferences}
                />
            )}

            {/* 5. Big Centered Search Modal */}
            {isSearchOpen && (
                <SearchModal
                    isOpen={isSearchOpen}
                    onClose={() => setIsSearchOpen(false)}
                    onNavigate={handleNavigate}
                    isDeveloper={isDeveloper}
                    hasModule={hasModule}
                    searchPages={nav.searchPages}
                    quickActions={nav.quickActions}
                />
            )}
            </div>
        </SubSidebarProvider>
    );
}
