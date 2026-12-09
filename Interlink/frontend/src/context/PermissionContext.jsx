import React, { createContext, useState, useEffect, useContext, useCallback } from "react";
import { getMyPermissions } from "../api/authApi";
import { ALL_MODULE_KEYS, getModuleForMaster } from "../config/moduleRegistry";

const isDeveloperRole = (role) => {
    const r = String(role || "").toLowerCase();
    return r === "super_admin" || r === "super admin" || r === "developer";
};

const readStoredUser = () => {
    try {
        return JSON.parse(localStorage.getItem("user") || "null");
    } catch {
        return null;
    }
};

const defaultPermissionContext = {
    permissions: {},
    enabledModules: ALL_MODULE_KEYS,
    isAdmin: false,
    loading: false,
    hasModule: (moduleKey) => {
        if (!moduleKey) return true;
        const user = readStoredUser();
        if (user && isDeveloperRole(user.role)) return true;
        if (user && Array.isArray(user.enabledModules)) {
            return user.enabledModules.includes(moduleKey);
        }
        return true;
    },
    hasPermission: (masterName) => {
        const user = readStoredUser();
        if (!user) return false;
        if (isDeveloperRole(user.role)) return true;
        const modKey = getModuleForMaster(masterName);
        if (modKey && Array.isArray(user.enabledModules) && !user.enabledModules.includes(modKey)) {
            return false;
        }
        if (user.role === "admin") return true;
        return false;
    },
    refreshPermissions: () => {}
};

const PermissionContext = createContext(defaultPermissionContext);

export function PermissionProvider({ children }) {
    const [permissions, setPermissions] = useState({});
    const [enabledModules, setEnabledModules] = useState(() => {
        const u = readStoredUser();
        return Array.isArray(u?.enabledModules) ? u.enabledModules : ALL_MODULE_KEYS;
    });
    const [isAdmin, setIsAdmin] = useState(false);
    const [loading, setLoading] = useState(true);

    const fetchPermissions = async () => {
        const token = localStorage.getItem("token");
        const user = readStoredUser();

        if (!token || !user) {
            setPermissions({});
            setEnabledModules(ALL_MODULE_KEYS);
            setIsAdmin(false);
            setLoading(false);
            return;
        }

        if (isDeveloperRole(user.role)) {
            setIsAdmin(true);
            setPermissions({});
            setEnabledModules(ALL_MODULE_KEYS);
            setLoading(false);
            return;
        }

        try {
            setLoading(true);
            const response = await getMyPermissions();
            if (response.data && response.data.success) {
                setPermissions(response.data.permissions || {});
                setIsAdmin(!!response.data.isAdmin || user.role === "admin");
                const freshModules = Array.isArray(response.data.enabledModules)
                    ? response.data.enabledModules
                    : (Array.isArray(user.enabledModules) ? user.enabledModules : ALL_MODULE_KEYS);
                setEnabledModules(freshModules);
                // Keep localStorage user snapshot synced with latest enabledModules
                try {
                    const latest = readStoredUser();
                    if (latest) {
                        localStorage.setItem("user", JSON.stringify({ ...latest, enabledModules: freshModules }));
                    }
                } catch (_) {}
            } else {
                setPermissions({});
                setIsAdmin(user.role === "admin");
            }
        } catch (error) {
            console.error("Failed to fetch user permissions:", error);
            setPermissions({});
            setIsAdmin(user.role === "admin");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchPermissions();

        const handleStorageChange = () => {
            fetchPermissions();
        };
        window.addEventListener("storage", handleStorageChange);
        window.addEventListener("auth-change", handleStorageChange);

        return () => {
            window.removeEventListener("storage", handleStorageChange);
            window.removeEventListener("auth-change", handleStorageChange);
        };
    }, []);

    const hasModule = useCallback((moduleKey) => {
        if (!moduleKey) return true;
        const user = readStoredUser();
        if (user && isDeveloperRole(user.role)) return true;
        return Array.isArray(enabledModules) && enabledModules.includes(moduleKey);
    }, [enabledModules]);

    const hasPermission = useCallback((masterName, action) => {
        const user = readStoredUser();
        if (user && isDeveloperRole(user.role)) return true;

        // Tenant-level module restriction overrides even tenant admin
        const modKey = getModuleForMaster(masterName);
        if (modKey && !hasModule(modKey)) {
            return false;
        }

        if (isAdmin || user?.role === "admin") return true;

        const perm = permissions[masterName];
        if (!perm) return false;

        return !!perm[action];
    }, [permissions, isAdmin, hasModule]);

    return (
        <PermissionContext.Provider
            value={{
                permissions,
                enabledModules,
                isAdmin,
                loading,
                hasModule,
                hasPermission,
                refreshPermissions: fetchPermissions
            }}
        >
            {children}
        </PermissionContext.Provider>
    );
}

export function usePermission() {
    const context = useContext(PermissionContext);
    if (!context) {
        return defaultPermissionContext;
    }
    return context;
}
