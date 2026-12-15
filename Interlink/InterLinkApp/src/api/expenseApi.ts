import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { apiRequest, ApiResponse, getApiBaseUrl } from './apiClient';

export type ExpenseClaimStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'IN_REVIEW'
  | 'CLARIFICATION_REQUESTED'
  | 'FINANCE_REVIEW'
  | 'APPROVED'
  | 'REIMBURSEMENT_PROCESSING'
  | 'PAID'
  | 'REJECTED'
  | 'CANCELLED'
  | string;

export interface ExpenseReceipt {
  id: number;
  claim_id?: number | null;
  claim_item_id?: number | null;
  file_name: string;
  file_path: string;
  mime_type?: string;
  file_size?: number;
  sha256_hash?: string;
  uploader_name?: string;
  created_at?: string;
}

export interface ExpenseLineItem {
  id?: number;
  line_number?: number;
  line_type: 'STANDARD' | 'MILEAGE' | 'PER_DIEM' | string;
  expense_date: string;
  category_id: number;
  category_name?: string;
  project_id?: number | null;
  project_code?: string | null;
  project_name?: string | null;
  task_id?: number | null;
  task_code?: string | null;
  task_title?: string | null;
  is_billable?: boolean | number;
  merchant_name?: string;
  description?: string;
  currency: string;
  amount: number;
  fx_rate?: number;
  base_amount?: number;
  distance_units?: number | null;
  distance_unit?: string | null;
  per_diem_days?: number | null;
  rate_applied?: number | null;
  origin_location?: string | null;
  destination_location?: string | null;
  policy_warning?: string | null;
  duplicate_flag?: string | null;
  receipt_ids?: number[];
  receipts?: ExpenseReceipt[];
  duplicate_details_json?: any[];
}

export interface ExpenseApprovalStep {
  id: number;
  step_order: number;
  approver_type: string;
  step_label?: string | null;
  assigned_user_id?: number | null;
  assigned_user_name?: string | null;
  assigned_user_type_id?: number | null;
  assigned_user_type_name?: string | null;
  acted_by_name?: string | null;
  status: 'PENDING' | 'ACTIVE' | 'APPROVED' | 'REJECTED' | 'SKIPPED' | 'CLARIFICATION_REQUESTED' | string;
  comment?: string | null;
  acted_at?: string | null;
}

export interface ExpenseAuditEntry {
  id: number;
  actor_id?: number | null;
  actor_name?: string | null;
  action_type: string;
  comment?: string | null;
  created_at: string;
}

export interface ExpenseClaim {
  id: number;
  claim_code: string;
  user_id: number;
  claimant_name?: string;
  claimant_email?: string;
  claimant_employee_code?: string;
  claimant_designation?: string;
  department_id?: number | null;
  department_name?: string | null;
  cost_center_code?: string | null;
  title: string;
  description?: string | null;
  status: ExpenseClaimStatus;
  reimbursement_status?: 'UNPAID' | 'SCHEDULED' | 'PROCESSING' | 'PAID' | 'FAILED' | string;
  base_currency: string;
  total_base_amount: number | string;
  approved_base_amount?: number | string | null;
  payment_method?: string | null;
  payment_reference?: string | null;
  paid_at?: string | null;
  paid_by_name?: string | null;
  batch_code?: string | null;
  line_count?: number;
  receipt_count?: number;
  has_duplicate_flags?: boolean | number;
  has_policy_warnings?: boolean | number;
  policy_summary_json?: any[];
  items?: ExpenseLineItem[];
  receipts?: ExpenseReceipt[];
  approval_steps?: ExpenseApprovalStep[];
  audit_history?: ExpenseAuditEntry[];
  history?: ExpenseAuditEntry[];
  current_step_order?: number;
  my_step_order?: number;
  my_step_label?: string | null;
  my_approver_type?: string | null;
  matched_rule_name?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface AllowancePolicySummary {
  id: number;
  name: string;
  period_type: string;
  category_id?: number | null;
  category_name?: string;
  matched_by?: string;
  currency: string;
  limit_amount: number;
  per_transaction_limit?: number | null;
  require_receipt_above?: number | null;
  utilized_amount: number;
  remaining_amount: number;
}

export interface AllowanceProfile {
  base_currency: string;
  allow_mileage?: boolean;
  mileage_rate_per_unit?: number;
  mileage_unit?: string;
  allow_per_diem?: boolean;
  per_diem_daily_rate?: number;
  policies?: AllowancePolicySummary[];
}

export interface ExpenseCategoryMeta {
  id: number;
  name: string;
  code?: string;
  gl_account_code?: string | null;
  description?: string | null;
  category_type?: 'STANDARD' | 'MILEAGE' | 'PER_DIEM' | string;
  requires_receipt?: boolean | number;
  receipt_threshold_amount?: number | string | null;
  default_per_transaction_limit?: number | string | null;
  is_active: boolean | number;
}

export interface ExpenseMetadata {
  categories: ExpenseCategoryMeta[];
  projects: Array<{ id: number; code?: string; name: string; status?: string }>;
  tasks: Array<{ id: number; task_code?: string; title: string; project_id?: number }>;
  departments: Array<{ id: number; department_name: string; cost_center_code?: string | null }>;
  users?: Array<{
    id: number;
    name: string;
    username?: string;
    email?: string;
    designation?: string;
    department_id?: number | null;
    user_type_id?: number | null;
  }>;
  userTypes?: Array<{ id: number; type_name: string }>;
  currencies?: string[];
  fxRates?: Array<{ id?: number; from_currency: string; to_currency: string; rate: number }>;
  baseCurrency: string;
  allowanceProfile?: AllowanceProfile | null;
  settings?: Record<string, any>;
}

export interface ReimbursementBatch {
  id: number;
  batch_code: string;
  status: string;
  payment_method?: string;
  payment_reference?: string;
  total_amount?: number | string;
  currency?: string;
  claim_count?: number;
  claims_count?: number;
  notes?: string;
  created_at?: string;
}

export interface PolicyEligibilityTarget {
  target_type: 'ALL' | 'DEPARTMENT' | 'USER_TYPE' | 'DESIGNATION' | 'USER' | string;
  target_id?: number | string | null;
  target_text?: string;
  override_limit_amount?: number | string | null;
}

export interface AllowancePolicyAdminItem {
  id?: number;
  name: string;
  description?: string;
  category_id?: number | string | null;
  category_name?: string | null;
  currency: string;
  period_type: 'PER_CLAIM' | 'DAILY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY' | string;
  limit_amount: number | string;
  per_transaction_limit?: number | string | null;
  allow_mileage?: boolean | number;
  mileage_rate_per_unit?: number | string | null;
  mileage_unit?: string;
  allow_per_diem?: boolean | number;
  per_diem_daily_rate?: number | string | null;
  require_receipt_above?: number | string | null;
  is_active?: boolean | number;
  eligibility?: PolicyEligibilityTarget[];
}

export interface ApprovalChainStepConfig {
  step_order: number;
  approver_type:
    | 'REPORTING_MANAGER'
    | 'DEPARTMENT_HEAD'
    | 'PROJECT_MANAGER'
    | 'FINANCE_REVIEWER'
    | 'USER_TYPE'
    | 'SPECIFIC_USER'
    | string;
  label?: string;
  user_id?: number | null;
  user_type_id?: number | null;
  fallback_to_dept_head?: boolean;
}

export interface ApprovalChainRuleItem {
  id?: number;
  name: string;
  description?: string;
  priority_order: number | string;
  is_active?: boolean | number;
  conditions_json: {
    min_amount?: number | null;
    max_amount?: number | null;
    department_ids?: number[];
    project_linked?: boolean;
    out_of_policy_only?: boolean;
  };
  steps_json: ApprovalChainStepConfig[];
}

export interface FxRateItem {
  id: number;
  from_currency: string;
  to_currency: string;
  rate: number | string;
}

export interface ExpenseSettingsBundle {
  settings: Record<string, any>;
  categories: ExpenseCategoryMeta[];
  policies: AllowancePolicyAdminItem[];
  approvalRules: ApprovalChainRuleItem[];
  fxRates: FxRateItem[];
}

export const resolveExpenseReceiptUrl = async (filePath?: string): Promise<string> => {
  if (!filePath) return '';
  if (/^https?:\/\//i.test(filePath)) return filePath;
  const apiBase = await getApiBaseUrl();
  const rootBase = apiBase.replace(/\/api\/?$/, '');
  return `${rootBase}${filePath.startsWith('/') ? filePath : `/${filePath}`}`;
};

export const formatExpenseMoney = (amount?: number | string | null, currency = 'INR'): string => {
  const num = Number(amount || 0);
  if (String(currency).toUpperCase() === 'INR') {
    return `₹${num.toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  return `${currency} ${num.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

export const getExpenseMetadata = async (): Promise<
  ApiResponse<ExpenseMetadata>
> => {
  return apiRequest('/expenses/metadata', { method: 'GET' });
};

export const getMyAllowances = async (): Promise<
  ApiResponse<AllowanceProfile>
> => {
  return apiRequest('/expenses/my-allowances', { method: 'GET' });
};

export const uploadExpenseReceipt = async (
  file: { uri: string; name: string; type: string },
  extra: { claim_id?: number; claim_item_id?: number } = {}
): Promise<
  ApiResponse<any> & {
    receipt?: ExpenseReceipt;
    duplicateCheck?: { isDuplicate: boolean; matches: any[] };
  }
> => {
  const fd = new FormData();
  fd.append('receipt', file as any);
  if (extra.claim_id) fd.append('claim_id', String(extra.claim_id));
  if (extra.claim_item_id) fd.append('claim_item_id', String(extra.claim_item_id));
  return apiRequest('/expenses/receipts/upload', {
    method: 'POST',
    body: fd,
  });
};

export const deleteExpenseReceipt = async (id: number): Promise<ApiResponse> => {
  return apiRequest(`/expenses/receipts/${id}`, { method: 'DELETE' });
};

export const listExpenseClaims = async (
  params: { scope?: string; status?: string; search?: string } = {}
): Promise<ApiResponse<any> & { claims?: ExpenseClaim[] }> => {
  const query = new URLSearchParams();
  if (params.scope) query.append('scope', params.scope);
  if (params.status) query.append('status', params.status);
  if (params.search) query.append('search', params.search);
  const qs = query.toString();
  return apiRequest(`/expenses/claims${qs ? `?${qs}` : ''}`, { method: 'GET' });
};

export const getExpenseClaimById = async (
  id: number
): Promise<ApiResponse<any> & { claim?: ExpenseClaim }> => {
  return apiRequest(`/expenses/claims/${id}`, { method: 'GET' });
};

export const createExpenseClaim = async (
  data: Record<string, any>
): Promise<ApiResponse<any> & { claim?: ExpenseClaim }> => {
  return apiRequest('/expenses/claims', { method: 'POST', body: data });
};

export const updateExpenseClaim = async (
  id: number,
  data: Record<string, any>
): Promise<ApiResponse<any> & { claim?: ExpenseClaim }> => {
  return apiRequest(`/expenses/claims/${id}`, { method: 'PUT', body: data });
};

export const submitExpenseClaim = async (
  id: number,
  data: Record<string, any> = {}
): Promise<ApiResponse> => {
  return apiRequest(`/expenses/claims/${id}/submit`, { method: 'POST', body: data });
};

export const replyExpenseClarification = async (
  id: number,
  data: { comment: string }
): Promise<ApiResponse> => {
  return apiRequest(`/expenses/claims/${id}/clarify-reply`, { method: 'POST', body: data });
};

export const cancelExpenseClaim = async (
  id: number,
  data: Record<string, any> = {}
): Promise<ApiResponse> => {
  return apiRequest(`/expenses/claims/${id}`, { method: 'DELETE', body: data });
};

export const getApprovalQueue = async (
  params: { view?: 'pending' | 'acted' | string } = {}
): Promise<ApiResponse<any> & { claims?: ExpenseClaim[] }> => {
  const query = new URLSearchParams();
  if (params.view) query.append('view', params.view);
  const qs = query.toString();
  return apiRequest(`/expenses/approvals/queue${qs ? `?${qs}` : ''}`, { method: 'GET' });
};

export const approveExpenseClaim = async (
  id: number,
  data: { comment?: string | null } = {}
): Promise<ApiResponse> => {
  return apiRequest(`/expenses/claims/${id}/approve`, { method: 'POST', body: data });
};

export const rejectExpenseClaim = async (
  id: number,
  data: { comment: string }
): Promise<ApiResponse> => {
  return apiRequest(`/expenses/claims/${id}/reject`, { method: 'POST', body: data });
};

export const requestExpenseClarification = async (
  id: number,
  data: { comment: string }
): Promise<ApiResponse> => {
  return apiRequest(`/expenses/claims/${id}/request-clarification`, {
    method: 'POST',
    body: data,
  });
};

export const getFinanceQueue = async (
  params: { status?: string } = {}
): Promise<ApiResponse<any> & { claims?: ExpenseClaim[]; exports?: any[] }> => {
  const query = new URLSearchParams();
  if (params.status) query.append('status', params.status);
  const qs = query.toString();
  return apiRequest(`/expenses/finance/queue${qs ? `?${qs}` : ''}`, { method: 'GET' });
};

export const financeVerifyClaim = async (
  id: number,
  data: {
    comment?: string | null;
    approved_base_amount?: number | null;
    override_duplicate?: boolean;
    override_reason?: string | null;
  } = {}
): Promise<ApiResponse> => {
  return apiRequest(`/expenses/finance/${id}/verify`, { method: 'POST', body: data });
};

export const exportFinanceExpenses = async (
  params: Record<string, any> = {}
): Promise<ApiResponse<any> & { rows?: any[] }> => {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') query.append(k, String(v));
  });
  const qs = query.toString();
  return apiRequest(`/expenses/finance/export${qs ? `?${qs}` : ''}`, { method: 'GET' });
};

export const exportFinanceExpensesText = async (
  params: Record<string, any> = {}
): Promise<{ success: boolean; csvText?: string; message?: string }> => {
  try {
    const baseUrl = await getApiBaseUrl();
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') query.append(k, String(v));
    });
    query.append('_t', String(Date.now()));
    const url = `${baseUrl}/expenses/finance/export?${query.toString()}`;

    const token = await AsyncStorage.getItem('@interlink_token');
    const activeCompanyId = await AsyncStorage.getItem('@interlink_active_company_id');
    const headers: Record<string, string> = {
      Accept: 'text/csv, application/json',
      'Cache-Control': 'no-cache',
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (activeCompanyId) {
      headers['x-company-id'] = activeCompanyId;
      headers['company-id'] = activeCompanyId;
    }

    const res = await fetch(url, { method: 'GET', headers });
    const text = await res.text();
    if (!res.ok) {
      try {
        const parsed = JSON.parse(text);
        return { success: false, message: parsed.message || 'Export failed' };
      } catch {
        return { success: false, message: `Export failed (${res.status})` };
      }
    }
    return { success: true, csvText: text };
  } catch (err: any) {
    if (Platform.OS === 'android') {
      return { success: false, message: err?.message || 'Unable to export CSV.' };
    }
    return { success: false, message: err?.message || 'Unable to export CSV.' };
  }
};

export const getReimbursements = async (): Promise<
  ApiResponse<any> & {
    claims?: ExpenseClaim[];
    batches?: ReimbursementBatch[];
    canManagePayouts?: boolean;
  }
> => {
  return apiRequest('/expenses/reimbursements', { method: 'GET' });
};

export const createReimbursementBatch = async (data: {
  claim_ids: number[];
  payment_method: string;
  notes?: string;
}): Promise<ApiResponse> => {
  return apiRequest('/expenses/reimbursements/batches', { method: 'POST', body: data });
};

export const markReimbursementPaid = async (
  id: number,
  data: { payment_method: string; payment_reference: string }
): Promise<ApiResponse> => {
  return apiRequest(`/expenses/reimbursements/${id}/mark-paid`, { method: 'POST', body: data });
};

export const markBatchPaid = async (
  batchId: number,
  data: { payment_reference: string }
): Promise<ApiResponse> => {
  return apiRequest(`/expenses/reimbursements/batches/${batchId}/mark-paid`, {
    method: 'POST',
    body: data,
  });
};

// Allowance & Policy Settings APIs (mirrors AllowanceSettingsPage.jsx)
export const getExpenseSettingsBundle = async (): Promise<
  ApiResponse<ExpenseSettingsBundle>
> => {
  return apiRequest('/expenses/settings/bundle', { method: 'GET' });
};

export const updateGeneralExpenseSettings = async (
  data: Record<string, any>
): Promise<ApiResponse> => {
  return apiRequest('/expenses/settings/general', { method: 'PUT', body: data });
};

export const saveExpenseCategory = async (
  data: Record<string, any>
): Promise<ApiResponse> => {
  return apiRequest('/expenses/settings/categories', { method: 'POST', body: data });
};

export const deleteExpenseCategory = async (id: number): Promise<ApiResponse> => {
  return apiRequest(`/expenses/settings/categories/${id}`, { method: 'DELETE' });
};

export const saveAllowancePolicy = async (
  data: Record<string, any>
): Promise<ApiResponse> => {
  return apiRequest('/expenses/settings/policies', { method: 'POST', body: data });
};

export const deleteAllowancePolicy = async (id: number): Promise<ApiResponse> => {
  return apiRequest(`/expenses/settings/policies/${id}`, { method: 'DELETE' });
};

export const saveApprovalRule = async (
  data: Record<string, any>
): Promise<ApiResponse> => {
  return apiRequest('/expenses/settings/approval-rules', { method: 'POST', body: data });
};

export const deleteApprovalRule = async (id: number): Promise<ApiResponse> => {
  return apiRequest(`/expenses/settings/approval-rules/${id}`, { method: 'DELETE' });
};

export const saveFxRate = async (
  data: { from_currency: string; to_currency: string; rate: number | string }
): Promise<ApiResponse> => {
  return apiRequest('/expenses/settings/fx-rates', { method: 'POST', body: data });
};

export const deleteFxRate = async (id: number): Promise<ApiResponse> => {
  return apiRequest(`/expenses/settings/fx-rates/${id}`, { method: 'DELETE' });
};

export const getExpenseReportsSummary = async (
  params: {
    date_from?: string;
    date_to?: string;
    department_id?: string;
    category_id?: string;
    project_id?: string;
  } = {}
): Promise<ApiResponse<any>> => {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') query.append(k, String(v));
  });
  const qs = query.toString();
  return apiRequest(`/expenses/reports/summary${qs ? `?${qs}` : ''}`, { method: 'GET' });
};
