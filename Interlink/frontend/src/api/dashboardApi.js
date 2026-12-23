import apiClient from "./authApi";

export const getDashboardPreferences = () => apiClient.get("/dashboard/preferences");

export const saveDashboardPreferences = (layout) => apiClient.put("/dashboard/preferences", layout);

export const resetDashboardPreferences = () => apiClient.delete("/dashboard/preferences");

export const getDashboardActivity = (params = {}) =>
    apiClient.get("/dashboard/activity", { params });

export const uploadDashboardBackground = (file) => {
    const formData = new FormData();
    formData.append("background", file);
    return apiClient.post("/dashboard/background", formData);
};

export const resetDashboardBackground = () => apiClient.delete("/dashboard/background");
