import { apiClient } from "./authApi";

// ─── Polls, Forms & Surveys API Client ───────────────────────────────────────

export const getPolls = async (params = {}, config = {}) => {
    return apiClient.get("/polls", { timeout: 15000, ...config, params });
};

export const getPollStats = async (config = {}) => {
    return apiClient.get("/polls/stats", { timeout: 15000, ...config });
};

export const getPollById = async (id) => {
    return apiClient.get(`/polls/${id}`);
};

export const createPoll = async (data) => {
    return apiClient.post("/polls", data);
};

export const updatePoll = async (id, data) => {
    return apiClient.put(`/polls/${id}`, data);
};

export const deletePoll = async (id) => {
    return apiClient.delete(`/polls/${id}`);
};

export const submitPollResponse = async (id, data) => {
    return apiClient.post(`/polls/${id}/submit`, data);
};

export const getPollResults = async (id) => {
    return apiClient.get(`/polls/${id}/results`);
};

export const exportPollResults = async (id, format = "csv") => {
    if (format === "csv") {
        return apiClient.get(`/polls/${id}/export?format=csv`, {
            responseType: "blob"
        });
    }
    return apiClient.get(`/polls/${id}/export?format=json`);
};

export const togglePollStatus = async (id, status) => {
    return apiClient.patch(`/polls/${id}/status`, { status });
};

export const togglePinPoll = async (id, is_pinned) => {
    return apiClient.patch(`/polls/${id}/pin`, { is_pinned });
};

export const purgeExpiredResponses = async (id) => {
    return apiClient.post(`/polls/${id}/purge`);
};

export const getAudienceTargets = async () => {
    return apiClient.get("/polls/targets");
};
