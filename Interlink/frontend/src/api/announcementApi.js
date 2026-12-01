import { apiClient } from "./authApi";

// ─── Announcements API Client ────────────────────────────────────────────────

export const getAnnouncements = async (params = {}) => {
    return apiClient.get("/announcements", { params });
};

export const getAnnouncementStats = async () => {
    return apiClient.get("/announcements/stats");
};

export const getAnnouncementById = async (id) => {
    return apiClient.get(`/announcements/${id}`);
};

export const createAnnouncement = async (data) => {
    // If FormData (files attached), let axios set multipart/form-data
    if (data instanceof FormData) {
        return apiClient.post("/announcements", data, {
            headers: { "Content-Type": "multipart/form-data" }
        });
    }
    return apiClient.post("/announcements", data);
};

export const updateAnnouncement = async (id, data) => {
    if (data instanceof FormData) {
        return apiClient.put(`/announcements/${id}`, data, {
            headers: { "Content-Type": "multipart/form-data" }
        });
    }
    return apiClient.put(`/announcements/${id}`, data);
};

export const deleteAnnouncement = async (id) => {
    return apiClient.delete(`/announcements/${id}`);
};

export const togglePinAnnouncement = async (id, is_pinned) => {
    return apiClient.patch(`/announcements/${id}/pin`, { is_pinned });
};

export const toggleArchiveAnnouncement = async (id, is_archived) => {
    return apiClient.patch(`/announcements/${id}/archive`, { is_archived });
};

export const recordAnnouncementView = async (id) => {
    return apiClient.post(`/announcements/${id}/view`);
};

export const recordBatchAnnouncementViews = async (ids = []) => {
    return apiClient.post("/announcements/batch-views", { ids });
};

export const acknowledgeAnnouncement = async (id, data = {}) => {
    return apiClient.post(`/announcements/${id}/acknowledge`, data);
};

export const getAcknowledgementReport = async (id) => {
    return apiClient.get(`/announcements/${id}/acknowledgements`);
};

export const getAnnouncementComments = async (id) => {
    return apiClient.get(`/announcements/${id}/comments`);
};

export const addAnnouncementComment = async (id, data) => {
    return apiClient.post(`/announcements/${id}/comments`, data);
};

export const deleteAnnouncementComment = async (commentId) => {
    return apiClient.delete(`/announcements/comments/${commentId}`);
};

export const getAudienceTargets = async () => {
    return apiClient.get("/announcements/targets");
};
