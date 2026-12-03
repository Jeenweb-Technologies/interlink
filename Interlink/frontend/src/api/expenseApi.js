import { apiClient } from "./authApi";

export const getExpenseMetadata = () => apiClient.get("/expenses/metadata");
export const getMyAllowances = () => apiClient.get("/expenses/my-allowances");

export const uploadExpenseReceipt = (file, extra = {}) => {
    const fd = new FormData();
    fd.append("receipt", file);
    if (extra.claim_id) fd.append("claim_id", extra.claim_id);
    if (extra.claim_item_id) fd.append("claim_item_id", extra.claim_item_id);
    return apiClient.post("/expenses/receipts/upload", fd, {
        headers: { "Content-Type": "multipart/form-data" }
    });
};

export const deleteExpenseReceipt = (id) => apiClient.delete(`/expenses/receipts/${id}`);

export const listExpenseClaims = (params = {}) => apiClient.get("/expenses/claims", { params });
export const getExpenseClaimById = (id) => apiClient.get(`/expenses/claims/${id}`);
export const createExpenseClaim = (data) => apiClient.post("/expenses/claims", data);
export const updateExpenseClaim = (id, data) => apiClient.put(`/expenses/claims/${id}`, data);
export const submitExpenseClaim = (id, data = {}) => apiClient.post(`/expenses/claims/${id}/submit`, data);
export const replyExpenseClarification = (id, data) => apiClient.post(`/expenses/claims/${id}/clarify-reply`, data);
export const cancelExpenseClaim = (id, data = {}) => apiClient.delete(`/expenses/claims/${id}`, { data });

// Approval Queue & Decisions
export const getApprovalQueue = (params = {}) => apiClient.get("/expenses/approvals/queue", { params });
export const approveExpenseClaim = (id, data = {}) => apiClient.post(`/expenses/claims/${id}/approve`, data);
export const rejectExpenseClaim = (id, data) => apiClient.post(`/expenses/claims/${id}/reject`, data);
export const requestExpenseClarification = (id, data) => apiClient.post(`/expenses/claims/${id}/request-clarification`, data);

// Finance Review, Reimbursements & Export
export const getFinanceQueue = (params = {}) => apiClient.get("/expenses/finance/queue", { params });
export const financeVerifyClaim = (id, data = {}) => apiClient.post(`/expenses/finance/${id}/verify`, data);
export const exportFinanceExpenses = (params = {}) => {
    const fmt = String(params.format || "CSV").toUpperCase();
    if (fmt === "JSON" || fmt === "XLSX") {
        return apiClient.get("/expenses/finance/export", { params });
    }
    return apiClient.get("/expenses/finance/export", { params, responseType: "blob" });
};

export const getReimbursements = (params = {}) => apiClient.get("/expenses/reimbursements", { params });
export const createReimbursementBatch = (data) => apiClient.post("/expenses/reimbursements/batches", data);
export const markReimbursementPaid = (id, data) => apiClient.post(`/expenses/reimbursements/${id}/mark-paid`, data);
export const markBatchPaid = (batchId, data) => apiClient.post(`/expenses/reimbursements/batches/${batchId}/mark-paid`, data);

// Allowance Settings
export const getExpenseSettingsBundle = () => apiClient.get("/expenses/settings/bundle");
export const updateGeneralExpenseSettings = (data) => apiClient.put("/expenses/settings/general", data);
export const saveExpenseCategory = (data) => apiClient.post("/expenses/settings/categories", data);
export const deleteExpenseCategory = (id) => apiClient.delete(`/expenses/settings/categories/${id}`);
export const saveAllowancePolicy = (data) => apiClient.post("/expenses/settings/policies", data);
export const deleteAllowancePolicy = (id) => apiClient.delete(`/expenses/settings/policies/${id}`);
export const saveApprovalRule = (data) => apiClient.post("/expenses/settings/approval-rules", data);
export const deleteApprovalRule = (id) => apiClient.delete(`/expenses/settings/approval-rules/${id}`);
export const saveFxRate = (data) => apiClient.post("/expenses/settings/fx-rates", data);
export const deleteFxRate = (id) => apiClient.delete(`/expenses/settings/fx-rates/${id}`);

// Reports
export const getExpenseReportsSummary = (params = {}) => apiClient.get("/expenses/reports/summary", { params });
