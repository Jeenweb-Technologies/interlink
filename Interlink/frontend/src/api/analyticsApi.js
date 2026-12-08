import { apiClient } from "./authApi";

export const getAnalyticsMeta = () => apiClient.get("/analytics/meta");

export const getAnalyticsDashboard = (dashboardKey, params = {}) =>
    apiClient.get(`/analytics/dashboards/${dashboardKey}`, { params });

export const exportAnalyticsReport = ({ dashboard_key, format, filters }) =>
    apiClient.post(
        "/analytics/export",
        { dashboard_key, format, filters },
        { responseType: "blob" }
    );

export const getAnalyticsExportLogs = () => apiClient.get("/analytics/export-logs");

export const getApprovedRecipients = (dashboardKey) =>
    apiClient.get("/analytics/approved-recipients", { params: { dashboard_key: dashboardKey } });

export const listScheduledReports = () => apiClient.get("/analytics/schedules");

export const createScheduledReport = (data) => apiClient.post("/analytics/schedules", data);

export const updateScheduledReport = (id, data) => apiClient.put(`/analytics/schedules/${id}`, data);

export const deleteScheduledReport = (id) => apiClient.delete(`/analytics/schedules/${id}`);

export const listScheduleRuns = (id) => apiClient.get(`/analytics/schedules/${id}/runs`);
