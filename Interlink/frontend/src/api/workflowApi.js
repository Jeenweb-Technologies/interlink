import { apiClient } from "./authApi";

export const getWorkflowMeta = () => apiClient.get("/workflows/meta");

// Templates (WF-04)
export const listWorkflowTemplates = (params = {}) => apiClient.get("/workflows/templates", { params });
export const cloneWorkflowTemplate = (id, data = {}) => apiClient.post(`/workflows/templates/${id}/clone`, data);

// Definitions & Immutable Versions (WF-02)
export const listWorkflowDefinitions = (params = {}) => apiClient.get("/workflows/definitions", { params });
export const getWorkflowDefinitionDetail = (id) => apiClient.get(`/workflows/definitions/${id}`);
export const createWorkflowDefinition = (data) => apiClient.post("/workflows/definitions", data);
export const updateWorkflowDefinitionMeta = (id, data) => apiClient.patch(`/workflows/definitions/${id}`, data);
export const createWorkflowDraftVersion = (definitionId, data = {}) =>
    apiClient.post(`/workflows/definitions/${definitionId}/versions`, data);
export const updateWorkflowDraftVersion = (versionId, data) =>
    apiClient.put(`/workflows/versions/${versionId}`, data);
export const publishWorkflowVersion = (versionId, data = {}) =>
    apiClient.post(`/workflows/versions/${versionId}/publish`, data);

// Approval Inbox & Request Detail (WF-01, WF-03)
export const getWorkflowInbox = (params = {}) => apiClient.get("/workflows/inbox", { params });
export const getWorkflowInstanceDetail = (id) => apiClient.get(`/workflows/instances/${id}`);
export const startWorkflowInstance = (data) => apiClient.post("/workflows/instances/start", data);
export const approveWorkflowTask = (instanceId, taskId, comment = "") =>
    apiClient.post(`/workflows/instances/${instanceId}/tasks/${taskId}/approve`, { comment });
export const rejectWorkflowTask = (instanceId, taskId, comment) =>
    apiClient.post(`/workflows/instances/${instanceId}/tasks/${taskId}/reject`, { comment });
export const requestWorkflowChanges = (instanceId, taskId, comment) =>
    apiClient.post(`/workflows/instances/${instanceId}/tasks/${taskId}/request-changes`, { comment });
export const reassignWorkflowTask = (instanceId, taskId, targetUserId, comment = "") =>
    apiClient.post(`/workflows/instances/${instanceId}/tasks/${taskId}/reassign`, {
        target_user_id: targetUserId,
        comment
    });
export const resubmitWorkflowInstance = (instanceId, data = {}) =>
    apiClient.post(`/workflows/instances/${instanceId}/resubmit`, data);

// Delegation Settings & Approval Limits (WF-05)
export const listWorkflowDelegations = (params = {}) => apiClient.get("/workflows/delegations", { params });
export const createWorkflowDelegation = (data) => apiClient.post("/workflows/delegations", data);
export const updateWorkflowDelegation = (id, data) => apiClient.patch(`/workflows/delegations/${id}`, data);
export const deleteWorkflowDelegation = (id) => apiClient.delete(`/workflows/delegations/${id}`);
export const listWorkflowLimits = () => apiClient.get("/workflows/limits");
export const upsertWorkflowLimit = (data) => apiClient.put("/workflows/limits", data);

// History & Reports (WF-06)
export const getWorkflowHistory = (params = {}) => apiClient.get("/workflows/history", { params });
export const getWorkflowReportsSummary = (params = {}) => apiClient.get("/workflows/reports/summary", { params });
