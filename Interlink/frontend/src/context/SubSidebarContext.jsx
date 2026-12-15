import { createContext, useContext, useState, useEffect, useCallback, useMemo } from "react";
import { useLocation } from "react-router-dom";
import { usePermission } from "./PermissionContext";
import { matchPermanentSubSidebar } from "../components/layout/subNavConfig";

const SubSidebarContext = createContext(null);

const readStoredUser = () => {
    try {
        return JSON.parse(localStorage.getItem("user") || "{}");
    } catch {
        return {};
    }
};

const readCollapsedFlag = (moduleId) => {
    if (!moduleId) return false;
    try {
        return localStorage.getItem(`interlink_subnav_collapsed_${moduleId}`) === "true";
    } catch {
        return false;
    }
};

export function SubSidebarProvider({
    children,
    pendingApprovalsCount = 0,
}) {
    const location = useLocation();
    const { hasModule, hasPermission } = usePermission();
    const [user, setUser] = useState(readStoredUser);

    useEffect(() => {
        const syncUser = () => setUser(readStoredUser());
        window.addEventListener("auth-change", syncUser);
        window.addEventListener("user-profile-synced", syncUser);
        return () => {
            window.removeEventListener("auth-change", syncUser);
            window.removeEventListener("user-profile-synced", syncUser);
        };
    }, []);

    const isDeveloper =
        user.role === "super_admin" ||
        user.role === "super admin" ||
        user.role === "developer";
    const isAdmin =
        (user.role === "admin" ||
            user.role === "super admin" ||
            user.role === "super_admin") &&
        !isDeveloper;

    const activeModule = useMemo(
        () =>
            matchPermanentSubSidebar({
                pathname: location.pathname,
                search: location.search,
                isAdmin,
                isDeveloper,
                hasModule,
                hasPermission,
                pendingApprovalsCount,
            }),
        [
            location.pathname,
            location.search,
            isAdmin,
            isDeveloper,
            hasModule,
            hasPermission,
            pendingApprovalsCount,
        ]
    );

    const activeModuleId = activeModule?.id || null;

    const [collapsedMap, setCollapsedMap] = useState({});
    const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
    const [dynamicOverride, setDynamicOverride] = useState(null);

    // Close mobile drawer when route changes
    useEffect(() => {
        setMobileDrawerOpen(false);
    }, [location.pathname, location.search]);

    const isCollapsed = useMemo(() => {
        if (!activeModuleId) return false;
        if (Object.prototype.hasOwnProperty.call(collapsedMap, activeModuleId)) {
            return Boolean(collapsedMap[activeModuleId]);
        }
        return readCollapsedFlag(activeModuleId);
    }, [activeModuleId, collapsedMap]);

    const toggleCollapsed = useCallback(() => {
        if (!activeModuleId) return;
        setCollapsedMap((prev) => {
            const current = Object.prototype.hasOwnProperty.call(prev, activeModuleId)
                ? Boolean(prev[activeModuleId])
                : readCollapsedFlag(activeModuleId);
            const next = !current;
            try {
                localStorage.setItem(`interlink_subnav_collapsed_${activeModuleId}`, String(next));
            } catch {
                // ignore storage errors
            }
            return { ...prev, [activeModuleId]: next };
        });
    }, [activeModuleId]);

    const registerOverride = useCallback((moduleId, config) => {
        if (!moduleId) return;
        setDynamicOverride((prev) => {
            if (!config) {
                return prev?.moduleId === moduleId ? null : prev;
            }
            return { moduleId, ...config };
        });
    }, []);

    const clearOverride = useCallback((moduleId) => {
        setDynamicOverride((prev) => (prev?.moduleId === moduleId ? null : prev));
    }, []);

    const effectiveOverride =
        dynamicOverride && dynamicOverride.moduleId === activeModuleId
            ? dynamicOverride
            : null;

    const value = useMemo(
        () => ({
            activeModule,
            activeModuleId,
            hasSubSidebar: Boolean(activeModule),
            isCollapsed,
            toggleCollapsed,
            mobileDrawerOpen,
            setMobileDrawerOpen,
            toggleMobileDrawer: () => setMobileDrawerOpen((v) => !v),
            effectiveOverride,
            registerOverride,
            clearOverride,
        }),
        [
            activeModule,
            activeModuleId,
            isCollapsed,
            toggleCollapsed,
            mobileDrawerOpen,
            effectiveOverride,
            registerOverride,
            clearOverride,
        ]
    );

    return (
        <SubSidebarContext.Provider value={value}>
            {children}
        </SubSidebarContext.Provider>
    );
}

export function useSubSidebar() {
    return useContext(SubSidebarContext);
}

/**
 * Allows a page (e.g. DocumentCenterPage, TicketsInboxPage, UnifiedMailboxPage)
 * to inject dynamic state-driven sections or callbacks into the active ModuleSubSidebar.
 */
export function useSubSidebarOverride(moduleId, config) {
    const ctx = useContext(SubSidebarContext);
    const registerOverride = ctx?.registerOverride;
    const clearOverride = ctx?.clearOverride;

    useEffect(() => {
        if (!registerOverride || !moduleId) return;
        registerOverride(moduleId, config);
    }, [registerOverride, moduleId, config]);

    useEffect(() => {
        if (!clearOverride || !moduleId) return;
        return () => clearOverride(moduleId);
    }, [clearOverride, moduleId]);
}
