import apiClient from "./authApi";

// Home, Search & Contextual Suggestions
export const getKbHome = () => apiClient.get("/kb/home");
export const searchKbArticles = (params = {}) => apiClient.get("/kb/search", { params });
export const suggestKbArticles = (params = {}) => apiClient.get("/kb/suggestions", { params });

// Categories
export const getKbCategories = () => apiClient.get("/kb/categories");
export const createKbCategory = (data) => apiClient.post("/kb/categories", data);
export const updateKbCategory = (id, data) => apiClient.put(`/kb/categories/${id}`, data);
export const deleteKbCategory = (id) => apiClient.delete(`/kb/categories/${id}`);

// Collections
export const getKbCollections = () => apiClient.get("/kb/collections");
export const createKbCollection = (data) => apiClient.post("/kb/collections", data);
export const updateKbCollection = (id, data) => apiClient.put(`/kb/collections/${id}`, data);
export const deleteKbCollection = (id) => apiClient.delete(`/kb/collections/${id}`);

// Templates
export const getKbTemplates = () => apiClient.get("/kb/templates");
export const createKbTemplate = (data) => apiClient.post("/kb/templates", data);

// Articles & Versions
export const getKbArticles = (params = {}) => apiClient.get("/kb/articles", { params });
export const getKbArticleById = (id, params = {}) => apiClient.get(`/kb/articles/${id}`, { params });
export const getKbArticleCard = (id) => apiClient.get(`/kb/articles/${id}/card`);
export const createKbArticle = (data) => apiClient.post("/kb/articles", data);
export const updateKbArticle = (id, data) => apiClient.put(`/kb/articles/${id}`, data);
export const deleteKbArticle = (id) => apiClient.delete(`/kb/articles/${id}`);
export const archiveKbArticle = (id) => apiClient.post(`/kb/articles/${id}/archive`);
export const restoreKbArticle = (id) => apiClient.post(`/kb/articles/${id}/restore`);
export const submitKbArticleForReview = (id, data = {}) => apiClient.post(`/kb/articles/${id}/submit-review`, data);

export const getKbArticleVersion = (id, versionNumber) =>
    apiClient.get(`/kb/articles/${id}/versions/${versionNumber}`);
export const restoreKbArticleVersion = (id, versionNumber) =>
    apiClient.post(`/kb/articles/${id}/versions/${versionNumber}/restore`);

// Review Queue & Comments
export const getKbReviewQueue = (params = {}) => apiClient.get("/kb/reviews", { params });
export const getKbReviewDetail = (reviewId) => apiClient.get(`/kb/reviews/${reviewId}`);
export const approveKbReview = (reviewId, data = {}) => apiClient.post(`/kb/reviews/${reviewId}/approve`, data);
export const requestKbReviewChanges = (reviewId, data = {}) =>
    apiClient.post(`/kb/reviews/${reviewId}/request-changes`, data);
export const addKbReviewComment = (reviewId, data) => apiClient.post(`/kb/reviews/${reviewId}/comments`, data);
export const resolveKbReviewComment = (commentId) => apiClient.patch(`/kb/reviews/comments/${commentId}/resolve`);

// Feedback & Stale Content Alerts
export const submitKbFeedback = (id, data) => apiClient.post(`/kb/articles/${id}/feedback`, data);
export const resolveKbFeedback = (feedbackId) => apiClient.patch(`/kb/feedback/${feedbackId}/resolve`);
export const getKbStaleAlerts = (params = {}) => apiClient.get("/kb/stale-alerts", { params });
export const triggerKbStaleScan = () => apiClient.post("/kb/stale-alerts/scan");
export const snoozeKbStaleAlert = (id, days = 7) => apiClient.post(`/kb/stale-alerts/${id}/snooze`, { days });
export const resolveKbStaleAlert = (id, data = {}) => apiClient.post(`/kb/stale-alerts/${id}/resolve`, data);

// Sharing (Link & Email)
export const generateKbShareLink = (id, data = {}) =>
    apiClient.post(`/kb/articles/${id}/share-link`, {
        origin: typeof window !== "undefined" ? window.location.origin : undefined,
        ...data
    });

export const shareKbArticleEmail = (id, data) =>
    apiClient.post(`/kb/articles/${id}/email-share`, {
        origin: typeof window !== "undefined" ? window.location.origin : undefined,
        ...data
    });
