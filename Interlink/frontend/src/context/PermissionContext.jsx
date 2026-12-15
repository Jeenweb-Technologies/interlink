import React, { createContext, useState, useEffect, useContext, useCallback, useRef } from "react";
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
    deviceInfo: {
        deviceId: null,
        deviceStatus: undefined
    },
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
    const [deviceInfo, setDeviceInfo] = useState(() => {
        const u = readStoredUser();
        return {
            deviceId: u?.device_id ?? null,
            deviceStatus: u?.device_status
        };
    });
    const loadedTokenRef = useRef(null);
    const inFlightRef = useRef(false);

    const fetchPermissions = useCallback(async ({ showLoaderIfUnloaded = true } = {}) => {
        const token = localStorage.getItem("token");
        const user = readStoredUser();

        if (!token || !user) {
            loadedTokenRef.current = null;
            setPermissions({});
            setEnabledModules(ALL_MODULE_KEYS);
            setIsAdmin(false);
            setDeviceInfo({ deviceId: null, deviceStatus: null });
            setLoading(false);
            return;
        }

        if (isDeveloperRole(user.role)) {
            loadedTokenRef.current = token;
            setIsAdmin(true);
            setPermissions({});
            setEnabledModules(ALL_MODULE_KEYS);
            setLoading(false);
            // Still sync developer device info in background without blocking
            getMyPermissions()
                .then((res) => {
                    if (res.data?.success) {
                        const devId = res.data.device_id ?? null;
                        const devStatus = res.data.device_status ?? null;
                        setDeviceInfo({ deviceId: devId, deviceStatus: devStatus });
                        try {
                            const latest = readStoredUser();
                            if (latest && (latest.device_id !== devId || latest.device_status !== devStatus)) {
                                localStorage.setItem("user", JSON.stringify({ ...latest, device_id: devId, device_status: devStatus }));
                                window.dispatchEvent(new Event("user-profile-synced"));
                            }
                        } catch {
                            // Ignore localStorage write errors
                        }
                    }
                })
                .catch(() => {});
            return;
        }

        if (inFlightRef.current) return;
        inFlightRef.current = true;

        const isInitialForToken = loadedTokenRef.current !== token;
        if (showLoaderIfUnloaded && isInitialForToken) {
            setLoading(true);
        }

        try {
            const response = await getMyPermissions();
            if (response.data && response.data.success) {
                loadedTokenRef.current = token;
                setPermissions(response.data.permissions || {});
                setIsAdmin(!!response.data.isAdmin || user.role === "admin");
                const freshModules = Array.isArray(response.data.enabledModules)
                    ? response.data.enabledModules
                    : (Array.isArray(user.enabledModules) ? user.enabledModules : ALL_MODULE_KEYS);
                setEnabledModules(freshModules);
                const freshDeviceId = response.data.device_id ?? null;
                const freshDeviceStatus = response.data.device_status ?? null;
                setDeviceInfo({ deviceId: freshDeviceId, deviceStatus: freshDeviceStatus });
                // Keep localStorage user snapshot synced when modules or device info changed
                try {
                    const latest = readStoredUser();
                    if (
                        latest &&
                        (JSON.stringify(latest.enabledModules) !== JSON.stringify(freshModules) ||
                            latest.device_id !== freshDeviceId ||
                            latest.device_status !== freshDeviceStatus)
                    ) {
                        localStorage.setItem(
                            "user",
                            JSON.stringify({
                                ...latest,
                                enabledModules: freshModules,
                                device_id: freshDeviceId,
                                device_status: freshDeviceStatus,
                                ...(response.data.sidebar_preferences !== undefined
                                    ? { sidebar_preferences: response.data.sidebar_preferences }
                                    : {})
                            })
                        );
                        window.dispatchEvent(new Event("user-profile-synced"));
                    } else if (
                        latest &&
                        response.data.sidebar_preferences !== undefined &&
                        JSON.stringify(latest.sidebar_preferences ?? null) !==
                            JSON.stringify(response.data.sidebar_preferences ?? null)
                    ) {
                        localStorage.setItem(
                            "user",
                            JSON.stringify({
                                ...latest,
                                sidebar_preferences: response.data.sidebar_preferences
                            })
                        );
                        window.dispatchEvent(new Event("user-profile-synced"));
                    }
                } catch {
                    // Ignore localStorage write errors
                }
            } else {
                loadedTokenRef.current = token;
                setPermissions({});
                setIsAdmin(user.role === "admin");
            }
        } catch (error) {
            console.error("Failed to fetch user permissions:", error);
            if (isInitialForToken) {
                setPermissions({});
                setIsAdmin(user.role === "admin");
            }
        } finally {
            inFlightRef.current = false;
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const initTimer = setTimeout(() => {
            fetchPermissions({ showLoaderIfUnloaded: true });
        }, 0);

        const handleAuthChange = () => {
            // Silent background sync when already initialized for this token so active pages never unmount
            fetchPermissions({ showLoaderIfUnloaded: true });
        };
        window.addEventListener("storage", handleAuthChange);
        window.addEventListener("auth-change", handleAuthChange);

        return () => {
            clearTimeout(initTimer);
            window.removeEventListener("storage", handleAuthChange);
            window.removeEventListener("auth-change", handleAuthChange);
        };
    }, [fetchPermissions]);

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
                deviceInfo,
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
