import { apiClient } from "./authApi";

export const getDeveloperStats = async () => {
    return apiClient.get("/superadmin/stats");
};

export const getAvailableModules = async () => {
    return apiClient.get("/superadmin/modules");
};

export const getAllOrganizations = async (status = "all") => {
    return apiClient.get(`/superadmin/organizations${status ? `?status=${status}` : ""}`);
};

export const updateOrganizationStatus = async (id, status) => {
    return apiClient.patch(`/superadmin/organizations/${id}/status`, { status });
};

export const createOrganization = async (payload) => {
    return apiClient.post("/superadmin/organizations", payload, { timeout: 300000 });
};

export const getProvisioningJobStatus = async (jobId) => {
    return apiClient.get(`/superadmin/provisioning-jobs/${encodeURIComponent(jobId)}`, { timeout: 30000 });
};

export const updateOrganizationModules = async (id, modules) => {
    return apiClient.put(`/superadmin/organizations/${id}/modules`, { modules });
};

export const checkSlugAvailability = async (slug) => {
    return apiClient.get(`/superadmin/check-slug?slug=${encodeURIComponent(String(slug || "").trim())}`);
};

export const runTenantMigrations = async (ensureBaseSchema = false) => {
    return apiClient.post("/superadmin/migrations/run", { ensureBaseSchema }, { timeout: 300000 });
};

export const testExternalDb = async (payload) => {
    return apiClient.post("/superadmin/test-external-db", payload, { timeout: 60000 });
};

export const generateCpanelStorageScript = async (payload = {}) => {
    return apiClient.post("/superadmin/generate-cpanel-storage-script", payload, { timeout: 30000 });
};

export const testExternalStorage = async (payload) => {
    return apiClient.post("/superadmin/test-external-storage", payload, { timeout: 60000 });
};

export const updateOrganizationStorage = async (id, payload) => {
    return apiClient.put(`/superadmin/organizations/${id}/storage`, payload, { timeout: 60000 });
};
