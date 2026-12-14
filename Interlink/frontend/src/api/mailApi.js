import apiClient from "./authApi";

// Provider Catalog & Policy
export const getMailProviders = () => apiClient.get("/mail/providers");

// Connections (MAIL-04)
export const getMailConnections = () => apiClient.get("/mail/connections");
export const startMailOAuth = (provider, data = {}) =>
    apiClient.post(`/mail/connections/oauth/${provider}/start`, data);
export const createImapConnection = (data) => apiClient.post("/mail/connections/imap", data);
export const validateMailConnection = (id) => apiClient.post(`/mail/connections/${id}/validate`);
export const renewMailConnectionToken = (id) => apiClient.post(`/mail/connections/${id}/renew-token`);
export const updateMailConnection = (id, data) => apiClient.patch(`/mail/connections/${id}`, data);
export const syncMailConnection = (id) => apiClient.post(`/mail/connections/${id}/sync`);
export const disconnectMailConnection = (id) => apiClient.delete(`/mail/connections/${id}`);
export const updateMailConnectionMembers = (id, members) =>
    apiClient.put(`/mail/connections/${id}/members`, { members });

// Unified Mailbox, Compose & Detail (MAIL-01..03)
export const getMailFolders = (connectionId) =>
    apiClient.get("/mail/folders", { params: { connectionId } });
export const getMailMessages = (params = {}) => apiClient.get("/mail/messages", { params });
export const getMailMessageDetail = (connectionId, messageId) =>
    apiClient.get(`/mail/messages/${connectionId}/${encodeURIComponent(messageId)}`);
export const getMailAttachmentBlob = (connectionId, messageId, attachmentId) =>
    apiClient.get(`/mail/attachments/${connectionId}/${messageId}/${attachmentId}`, {
        responseType: "blob"
    });
export const sendMailMessage = (data) => apiClient.post("/mail/messages/send", data);
export const saveMailDraft = (data) => apiClient.post("/mail/messages/drafts", data);
export const updateMailMessageState = (connectionId, messageId, data) =>
    apiClient.patch(`/mail/messages/${connectionId}/${encodeURIComponent(messageId)}/state`, data);

// Cross-Module Confirmed Actions & KB Suggestions
export const getMailKbSuggestions = (connectionId, messageId) =>
    apiClient.get(`/mail/messages/${connectionId}/${encodeURIComponent(messageId)}/kb-suggestions`);
export const confirmMailAction = (connectionId, messageId, actionType, payload) =>
    apiClient.post(`/mail/messages/${connectionId}/${encodeURIComponent(messageId)}/confirm-action`, {
        actionType,
        payload
    });

// Automation Rules & Automatic CC/BCC (MAIL-05)
export const getMailRules = () => apiClient.get("/mail/rules");
export const createMailRule = (data) => apiClient.post("/mail/rules", data);
export const updateMailRule = (id, data) => apiClient.put(`/mail/rules/${id}`, data);
export const approveMailRule = (id, approved = true) =>
    apiClient.post(`/mail/rules/${id}/approve`, { approved });
export const deleteMailRule = (id) => apiClient.delete(`/mail/rules/${id}`);
export const previewMailCcBccRules = (data) => apiClient.post("/mail/rules/preview", data);
export const getMailRuleExecutions = () => apiClient.get("/mail/rules/executions");

// Auto-Reply Settings (MAIL-08)
export const getMailAutoReply = (connectionId) => apiClient.get(`/mail/auto-reply/${connectionId}`);
export const saveMailAutoReply = (connectionId, data) =>
    apiClient.put(`/mail/auto-reply/${connectionId}`, data);

// Company Mail Directory (MAIL-06)
export const getMailDirectory = (params = {}) => apiClient.get("/mail/directory", { params });
export const createMailDirectoryEntry = (data) => apiClient.post("/mail/directory", data);
export const deleteMailDirectoryEntry = (id) => apiClient.delete(`/mail/directory/${id}`);
export const syncMailDirectory = () => apiClient.post("/mail/directory/sync");

// Activity, Sync Health & Governance Policy (MAIL-07)
export const getMailActivityAndHealth = (params = {}) => apiClient.get("/mail/activity", { params });
export const getMailTenantPolicy = () => apiClient.get("/mail/policy");
export const updateMailTenantPolicy = (data) => apiClient.put("/mail/policy", data);
