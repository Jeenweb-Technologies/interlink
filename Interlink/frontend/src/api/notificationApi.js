import { apiClient } from "./authApi";

export const getNotifications = async (limit = 30) => {
    return apiClient.get("/notifications", { params: { limit } });
};

export const markNotificationRead = async (id) => {
    return apiClient.put(`/notifications/${id}/read`);
};

export const markAllNotificationsRead = async () => {
    return apiClient.put("/notifications/read-all");
};

export const deleteNotification = async (id) => {
    return apiClient.delete(`/notifications/${id}`);
};

