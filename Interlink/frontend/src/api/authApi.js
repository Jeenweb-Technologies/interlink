import axios from "axios";
import { getDeviceId } from "../utils/device";
import { resolveBackendOrigin } from "../utils/socketConfig";

const getBaseURL = () => {
    const rawApi = (import.meta.env.VITE_API_URL || "").trim();
    if (rawApi && rawApi.startsWith("/")) return rawApi;
    return `${resolveBackendOrigin()}/api`;
};

export const apiClient = axios.create({
    baseURL: getBaseURL(),
    withCredentials: true
});

apiClient.interceptors.request.use(async (config) => {
    const token = localStorage.getItem("token");
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }

    const activeCompanyId = localStorage.getItem("active_company_id");
    if (activeCompanyId) {
        config.headers["x-company-id"] = activeCompanyId;
        config.headers["company-id"] = activeCompanyId;
    }

    try {
        const deviceId = await getDeviceId();
        if (deviceId) {
            config.headers["x-device-id"] = deviceId;
            config.headers["device-id"] = deviceId;
        }
    } catch (error) {
        console.error("Failed to resolve device id for request headers", error);
    }

    // Method tunneling fallback for live environments where firewalls or web servers block PUT/DELETE/PATCH requests
    const methodLower = config.method ? config.method.toLowerCase() : "";
    if (methodLower === "put" || methodLower === "delete" || methodLower === "patch") {
        config.headers["X-HTTP-Method-Override"] = methodLower.toUpperCase();
        config.method = "post";
    }

    return config;
}, (error) => {
    return Promise.reject(error);
});

let lastModuleSyncAt = 0;
apiClient.interceptors.response.use(
    (response) => response,
    (error) => {
        if (
            error?.response?.status === 403 &&
            error?.response?.data?.code === "MODULE_NOT_ENABLED"
        ) {
            const disabledMod = error?.response?.data?.module;
            let alreadyDisabledLocally = false;
            try {
                const u = JSON.parse(localStorage.getItem("user") || "null");
                if (disabledMod && Array.isArray(u?.enabledModules) && !u.enabledModules.includes(disabledMod)) {
                    alreadyDisabledLocally = true;
                }
            } catch {
                // Ignore invalid stored user JSON
            }

            const now = Date.now();
            if (!alreadyDisabledLocally && now - lastModuleSyncAt > 15000) {
                lastModuleSyncAt = now;
                window.dispatchEvent(new Event("auth-change"));
            }
        }
        return Promise.reject(error);
    }
);

export const getTenantInfo = async () => {
    return apiClient.get("/auth/tenant-info");
};

export const findWorkspace = async (slug) => {
    return apiClient.get(`/auth/find-workspace?slug=${encodeURIComponent(String(slug || "").trim())}`);
};

export const loginUser = async (data) => {
    return apiClient.post("/auth/login", data);
};

export const registerOrganization = async (data) => {
    return apiClient.post("/auth/register-org", data);
};

export const getCompanies = async () => {
    return apiClient.get("/companies");
};

export const createCompany = async (data) => {
    return apiClient.post("/companies", data);
};

export const requestDeviceRegistration = async (data) => {
    return apiClient.post("/auth/request-device", data);
};

export const logoutUser = async () => {
    return apiClient.post("/auth/logout");
};

export const getAllUsers = async (includeInactive = false) => {
    return apiClient.get(`/admin/users${includeInactive ? '?includeInactive=true' : ''}`);
};

export const toggleUserActive = async (id, active) => {
    return apiClient.patch(`/admin/user/${id}/toggle-active`, { active });
};

export const getPendingDevices = async () => {
    return apiClient.get("/admin/pending-devices");
};

export const approveDevice = async (deviceRowId) => {
    return apiClient.put(`/admin/approve-device/${deviceRowId}`);
};

export const rejectDevice = async (deviceRowId) => {
    return apiClient.put(`/admin/reject-device/${deviceRowId}`);
};

export const revokeDevice = async (userId) => {
    return apiClient.put(`/admin/revoke-device/${userId}`);
};


export const createUserByAdmin = async (data) => {
    return apiClient.post("/admin/create-user", data);
};

export const updateUserByAdmin = async (id, data) => {
    return apiClient.put(`/admin/user/${id}`, data);
};

export const fetchAuditLogs = async (userId = null) => {
    if (userId) {
        return apiClient.get(`/admin/audit-logs/${userId}`);
    }
    return apiClient.get("/admin/audit-logs");
};

export const fetchActivityLogs = async () => {
    return apiClient.get("/admin/activity-logs");
};

export const getMyProfile = async () => {
    return apiClient.get("/auth/profile");
};

export const updateProfile = async (data) => {
    return apiClient.put("/auth/update-profile", data);
};

export const changePassword = async (data) => {
    return apiClient.put("/auth/change-password", data);
};

export const getMyPermissions = async () => {
    return apiClient.get("/auth/my-permissions");
};

export const getSidebarPreferences = async () => {
    return apiClient.get("/auth/sidebar-preferences");
};

export const updateSidebarPreferences = async (preferences) => {
    return apiClient.put("/auth/sidebar-preferences", preferences);
};

export default apiClient;
