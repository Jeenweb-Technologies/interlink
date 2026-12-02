import apiClient from "./authApi";

// Metadata, Queues & Summary
export const getTicketMetadata = () => apiClient.get("/tickets/metadata");
export const getTicketQueueSummary = () => apiClient.get("/tickets/queues/summary");

// Ticket CRUD
export const getTickets = (params = {}) => apiClient.get("/tickets", { params });
export const getTicketById = (id) => apiClient.get(`/tickets/${id}`);

export const createTicket = (data) => {
    if (data instanceof FormData) {
        return apiClient.post("/tickets", data, {
            headers: { "Content-Type": "multipart/form-data" }
        });
    }
    return apiClient.post("/tickets", data);
};

export const updateTicket = (id, data) => apiClient.put(`/tickets/${id}`, data);
export const deleteTicket = (id) => apiClient.delete(`/tickets/${id}`);

// Comments & Attachments
export const addTicketComment = (id, data) => {
    if (data instanceof FormData) {
        return apiClient.post(`/tickets/${id}/comments`, data, {
            headers: { "Content-Type": "multipart/form-data" }
        });
    }
    return apiClient.post(`/tickets/${id}/comments`, data);
};

export const uploadTicketAttachments = (id, files) => {
    const fd = new FormData();
    files.forEach((f) => fd.append("attachments", f));
    return apiClient.post(`/tickets/${id}/attachments`, fd, {
        headers: { "Content-Type": "multipart/form-data" }
    });
};

export const deleteTicketAttachment = (id, attachmentId) =>
    apiClient.delete(`/tickets/${id}/attachments/${attachmentId}`);

// Lifecycle Actions
export const escalateTicket = (id, data = {}) => apiClient.post(`/tickets/${id}/escalate`, data);
export const mergeTicket = (id, data) => apiClient.post(`/tickets/${id}/merge`, data);
export const markDuplicateTicket = (id, data) => apiClient.post(`/tickets/${id}/duplicate`, data);
export const reopenTicket = (id, data = {}) => apiClient.post(`/tickets/${id}/reopen`, data);

// Knowledge Base Suggestions & Links
export const getTicketKbSuggestions = (params = {}) =>
    apiClient.get("/tickets/kb-suggestions", { params });
export const recordKbDeflection = (data) =>
    apiClient.post("/tickets/deflection-event", data);
export const linkTicketKbArticle = (id, data) =>
    apiClient.post(`/tickets/${id}/kb-links`, data);
export const unlinkTicketKbArticle = (id, articleId) =>
    apiClient.delete(`/tickets/${id}/kb-links/${articleId}`);

// Ticket <-> Task / Project Links
export const createOrLinkTicketTask = (id, data) =>
    apiClient.post(`/tickets/${id}/tasks`, data);
export const unlinkTicketTask = (id, taskId) =>
    apiClient.delete(`/tickets/${id}/tasks/${taskId}`);

// Reports
export const getTicketReports = (params = {}) => apiClient.get("/tickets/reports", { params });

// Admin Settings: Categories, Queues, SLA Policies, Assignment Rules
export const saveTicketCategory = (data, id = null) =>
    id ? apiClient.put(`/tickets/admin/categories/${id}`, data) : apiClient.post("/tickets/admin/categories", data);
export const deleteTicketCategory = (id) => apiClient.delete(`/tickets/admin/categories/${id}`);

export const saveTicketQueue = (data, id = null) =>
    id ? apiClient.put(`/tickets/admin/queues/${id}`, data) : apiClient.post("/tickets/admin/queues", data);
export const deleteTicketQueue = (id) => apiClient.delete(`/tickets/admin/queues/${id}`);

export const saveTicketSlaPolicy = (data, id = null) =>
    id ? apiClient.put(`/tickets/admin/sla-policies/${id}`, data) : apiClient.post("/tickets/admin/sla-policies", data);
export const deleteTicketSlaPolicy = (id) => apiClient.delete(`/tickets/admin/sla-policies/${id}`);

export const saveTicketAssignmentRule = (data, id = null) =>
    id ? apiClient.put(`/tickets/admin/rules/${id}`, data) : apiClient.post("/tickets/admin/rules", data);
export const deleteTicketAssignmentRule = (id) => apiClient.delete(`/tickets/admin/rules/${id}`);

// Helper to resolve uploaded attachment URL
export const getTicketAttachmentUrl = (filePath) => {
    if (!filePath) return "";
    if (/^https?:\/\//i.test(filePath)) return filePath;
    const baseUrl = apiClient.defaults.baseURL || "http://localhost:5000/api";
    const origin = baseUrl.replace(/\/api\/?$/, "");
    return `${origin}/uploads/${filePath}`;
};
