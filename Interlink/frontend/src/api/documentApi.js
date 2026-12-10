import { apiClient } from "./authApi";

export const getDocumentOverview = () => apiClient.get("/documents/overview");
export const getSharedWithMe = () => apiClient.get("/documents/shared-with-me");
export const searchDocuments = (params = {}) => apiClient.get("/documents/search", { params });
export const getPrincipalDirectory = () => apiClient.get("/documents/principals");

export const getDocumentTeams = () => apiClient.get("/documents/teams");
export const createDocumentTeam = (data) => apiClient.post("/documents/teams", data);

export const getStoragePolicies = () => apiClient.get("/documents/policies/storage");
export const upsertStoragePolicy = (data) => apiClient.put("/documents/policies/storage", data);
export const getClassificationPolicies = () => apiClient.get("/documents/policies/classifications");
export const updateClassificationPolicy = (levelKey, data) =>
    apiClient.put(`/documents/policies/classifications/${levelKey}`, data);

export const browseSpace = (spaceId, params = {}) =>
    spaceId
        ? apiClient.get(`/documents/spaces/${spaceId}/browse`, { params })
        : apiClient.get("/documents/browse", { params });

export const createFolder = (data) => apiClient.post("/documents/folders", data);
export const renameFolder = (folderId, name) => apiClient.put(`/documents/folders/${folderId}/rename`, { name });
export const moveFolder = (folderId, targetParentFolderId) =>
    apiClient.put(`/documents/folders/${folderId}/move`, { targetParentFolderId });
export const deleteFolder = (folderId) => apiClient.delete(`/documents/folders/${folderId}`);

export const uploadDocumentsBatch = (formData, onUploadProgress) =>
    apiClient.post("/documents/upload-batch", formData, {
        headers: { "Content-Type": "multipart/form-data" },
        onUploadProgress
    });

export const getDocumentDetail = (id) => apiClient.get(`/documents/${id}`);
export const updateDocumentMetadata = (id, data) => apiClient.put(`/documents/${id}`, data);
export const moveDocument = (id, data) => apiClient.put(`/documents/${id}/move`, data);
export const archiveDocument = (id, archived = true) => apiClient.post(`/documents/${id}/archive`, { archived });
export const trashDocument = (id) => apiClient.delete(`/documents/${id}`);
export const restoreDocument = (id) => apiClient.post(`/documents/${id}/restore`);
export const purgeDocument = (id) => apiClient.delete(`/documents/${id}/purge`);

// Phase 2: Permissions Matrix, MFA, Share Links, Access Requests & Periodic Reviews
export const getDocumentPermissions = (id) => apiClient.get(`/documents/${id}/permissions`);
export const upsertDocumentPermission = (id, data) => apiClient.post(`/documents/${id}/permissions`, data);
export const revokeDocumentPermission = (id, permId) => apiClient.delete(`/documents/${id}/permissions/${permId}`);

export const requestDocumentMfa = (id, purpose = "doc_view") =>
    apiClient.post(`/documents/${id}/mfa/request`, { purpose });
export const verifyDocumentMfa = (id, otp) => apiClient.post(`/documents/${id}/mfa/verify`, { otp });

export const getDocumentShareLinks = (id) => apiClient.get(`/documents/${id}/shares`);
export const createDocumentShareLink = (id, data) => apiClient.post(`/documents/${id}/shares`, data);
export const revokeShareLink = (id, linkId) => apiClient.delete(`/documents/${id}/shares/${linkId}`);
export const accessSharedLink = (token, data = {}) => apiClient.post(`/documents/shared/${token}/access`, data);

export const submitAccessRequest = (id, data) => apiClient.post(`/documents/${id}/access-requests`, data);
export const listAccessRequests = () => apiClient.get("/documents/access-requests");
export const decideAccessRequest = (reqId, data) => apiClient.post(`/documents/access-requests/${reqId}/decide`, data);

export const listAccessReviews = () => apiClient.get("/documents/access-reviews");
export const createAccessReviewCampaign = (data) => apiClient.post("/documents/access-reviews", data);
export const getAccessReviewItems = (reviewId) => apiClient.get(`/documents/access-reviews/${reviewId}/items`);
export const decideAccessReviewItem = (itemId, data) =>
    apiClient.post(`/documents/access-reviews/items/${itemId}/decide`, data);

// Phase 3: Secure Viewer & Dynamic Watermark Policies (DOC-04, DOC-08)
export const getWatermarkPolicy = () => apiClient.get("/documents/policies/watermark");
export const updateWatermarkPolicy = (data) => apiClient.put("/documents/policies/watermark", data);

export const createViewerSession = (id) => apiClient.post(`/documents/${id}/viewer-session`);
export const fetchViewerPage = (sessionId, pageNum, viewerToken, { sheet = "", responseType = "arraybuffer" } = {}) =>
    apiClient.get(`/documents/viewer/${sessionId}/page/${pageNum}`, {
        params: sheet ? { sheet } : undefined,
        headers: { "x-viewer-token": viewerToken },
        responseType
    });
export const heartbeatViewerSession = (sessionId, viewerToken) =>
    apiClient.post(`/documents/viewer/${sessionId}/heartbeat`, {}, { headers: { "x-viewer-token": viewerToken } });
export const closeViewerSession = (sessionId) => apiClient.post(`/documents/viewer/${sessionId}/close`);
export const sendViewerTelemetry = (sessionId, viewerToken, eventType, detail = {}) =>
    apiClient.post(
        `/documents/viewer/${sessionId}/telemetry`,
        { eventType, detail },
        { headers: { "x-viewer-token": viewerToken } }
    );

// Phase 4: Version History, Comments, Approvals & Retention/Legal Hold (DOC-09, DOC-10, DOC-15)
export const getDocumentVersions = (id) => apiClient.get(`/documents/${id}/versions`);
export const uploadNewDocumentVersion = (id, formData) =>
    apiClient.post(`/documents/${id}/versions`, formData, {
        headers: { "Content-Type": "multipart/form-data" }
    });
export const compareDocumentVersions = (id, v1, v2) =>
    apiClient.get(`/documents/${id}/versions/compare`, { params: { v1, v2 } });
export const restoreDocumentVersion = (id, versionId) =>
    apiClient.post(`/documents/${id}/versions/${versionId}/restore`);

export const getDocumentComments = (id) => apiClient.get(`/documents/${id}/comments`);
export const addDocumentComment = (id, data) => apiClient.post(`/documents/${id}/comments`, data);
export const resolveDocumentComment = (commentId, resolved = true) =>
    apiClient.patch(`/documents/comments/${commentId}/resolve`, { resolved });

export const submitDocumentApproval = (id, data) => apiClient.post(`/documents/${id}/approvals/submit`, data);
export const listDocumentApprovals = () => apiClient.get("/documents/approvals");
export const decideDocumentApproval = (workflowId, data) =>
    apiClient.post(`/documents/approvals/${workflowId}/decide`, data);

export const listRetentionPolicies = () => apiClient.get("/documents/retention/policies");
export const createRetentionPolicy = (data) => apiClient.post("/documents/retention/policies", data);
export const assignDocumentRetention = (id, data) => apiClient.put(`/documents/${id}/retention`, data);
export const getRetentionDashboard = () => apiClient.get("/documents/retention/dashboard");
export const createLegalHold = (data) => apiClient.post("/documents/legal-holds", data);
export const releaseLegalHold = (holdId) => apiClient.post(`/documents/legal-holds/${holdId}/release`);
export const triggerGovernanceSweep = () => apiClient.post("/documents/retention/sweep");

// Phase 5: Audit Center (DOC-13), DLP & Security Alerts (DOC-14), Reports
export const getDocAuditLogs = (params = {}) => apiClient.get("/documents/audit", { params });
export const getDlpDashboard = () => apiClient.get("/documents/security/dlp");
export const updateDlpPolicy = (policyId, data) =>
    apiClient.put(`/documents/security/dlp/policies/${policyId}`, data);
export const updateSecurityAlertStatus = (alertId, data) =>
    apiClient.patch(`/documents/security/alerts/${alertId}/status`, data);
export const revokeUserDocSessions = (userId) =>
    apiClient.post(`/documents/security/users/${userId}/revoke-sessions`);
export const syncMdmDevice = (data) => apiClient.post("/documents/security/mdm/sync", data);
export const getDocumentReport = (reportType) => apiClient.get(`/documents/reports/${reportType}`);

/**
 * Fetch authenticated binary content into an in-memory Blob (zero public URLs).
 */
export const fetchDocumentStreamBlob = async (id, mode = "preview", { shareToken = "" } = {}) => {
    try {
        return await apiClient.get(`/documents/${id}/stream`, {
            params: { mode },
            headers: shareToken ? { "x-share-token": shareToken } : undefined,
            responseType: "blob"
        });
    } catch (err) {
        if (err?.response?.data instanceof Blob && err.response.data.type?.includes("application/json")) {
            try {
                const text = await err.response.data.text();
                err.response.data = JSON.parse(text);
            } catch {
                // keep original blob if JSON parse fails
            }
        }
        throw err;
    }
};
