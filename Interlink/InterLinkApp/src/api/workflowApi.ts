import { apiRequest, ApiResponse } from './apiClient';

export type WorkflowProcessType =
  | 'EXPENSE_CLAIM'
  | 'TIMESHEET'
  | 'DOCUMENT_REVIEW'
  | 'ACCESS_REQUEST'
  | 'ADMIN_REQUEST'
  | string;

export interface WorkflowUser {
  id: number;
  name: string;
  username?: string;
  email?: string;
  designation?: string;
  user_type?: string | number | null;
  department_id?: number | null;
}

export interface WorkflowDepartment {
  id: number;
  department_name: string;
}

export interface WorkflowUserType {
  id: number;
  type_name?: string;
  user_type?: string;
}

export interface WorkflowMeta {
  allowedProcessTypes: string[];
  permissions?: Record<string, any>;
  users: WorkflowUser[];
  departments: WorkflowDepartment[];
  userTypes: WorkflowUserType[];
}

export interface WorkflowStepAssignee {
  branch_key?: string;
  approver_type: string;
  user_id?: number | string | null;
  user_type_id?: number | string | null;
  fallback_type?: string | null;
  label?: string | null;
  approver_value?: any;
  fallback_user_id?: number | string | null;
}

export interface WorkflowStepConfig {
  step_key?: string;
  step_name: string;
  step_order: number;
  execution_mode: 'SEQUENTIAL' | 'PARALLEL' | string;
  completion_rule?: 'ALL' | 'ANY' | string;
  quorum_type?: 'ALL' | 'ANY' | string;
  approver_type?: string;
  approver_value?: any;
  fallback_user_id?: number | string | null;
  assignees?: WorkflowStepAssignee[];
  sla_hours?: number | null;
  escalation?: {
    enabled?: boolean;
    action?: string;
    target_type?: string;
  } | null;
  escalation_action?: string | null;
  escalation_target_id?: number | string | null;
  max_approval_amount?: number | string | null;
}

export interface WorkflowSodPolicy {
  block_self_approval?: boolean;
  block_repeat_approver_across_steps?: boolean;
  block_conflicted_delegation?: boolean;
}

export interface WorkflowCondition {
  field: string;
  operator: string;
  value: any;
}

export interface WorkflowConditionsGroup {
  match_mode?: 'ALL' | 'ANY' | string;
  rules: WorkflowCondition[];
}

export interface WorkflowDefinition {
  id: number;
  name: string;
  description?: string | null;
  process_type: WorkflowProcessType;
  is_active: number | boolean;
  is_template?: number | boolean;
  active_version_id?: number | null;
  active_version_number?: number | null;
  draft_version_id?: number | null;
  total_versions?: number;
  steps_json?: WorkflowStepConfig[];
  sod_policy_json?: WorkflowSodPolicy;
}

export interface WorkflowVersion {
  id: number;
  definition_id: number;
  version_number: number;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED' | string;
  trigger_event?: string;
  priority_order?: number;
  conditions_json?: WorkflowConditionsGroup | WorkflowCondition[];
  steps_json?: WorkflowStepConfig[];
  outcomes_json?: Record<string, any>;
  sod_policy_json?: WorkflowSodPolicy;
  change_notes?: string | null;
}

export interface WorkflowInboxKpis {
  pending_my_action: number;
  delegated_to_me: number;
  escalated: number;
  my_requests: number;
}

export interface WorkflowInboxItem {
  id: number;
  instance_code: string;
  request_code?: string;
  request_title: string;
  title?: string;
  process_type: WorkflowProcessType;
  source_entity_type?: string | null;
  source_entity_id?: number | null;
  status: string;
  requester_id: number;
  requester_name?: string | null;
  requester_designation?: string | null;
  department_name?: string | null;
  request_amount?: number | null;
  amount?: number | null;
  currency?: string | null;
  request_quantity?: number | null;
  hours?: number | null;
  workflow_name?: string | null;
  version_number?: number | null;
  active_step_name?: string | null;
  current_step_name?: string | null;
  current_step_order?: number | null;
  execution_mode?: string | null;
  completion_rule?: string | null;
  task_id?: number | null;
  task_status?: string | null;
  assigned_user_id?: number | null;
  assigned_role_id?: number | null;
  effective_user_id?: number | null;
  delegated_from_user_id?: number | null;
  delegated_from_name?: string | null;
  step_sla_due_at?: string | null;
  sla_due_at?: string | null;
  step_escalated_at?: string | null;
  escalated_at?: string | null;
  started_at?: string | null;
  submitted_at?: string | null;
  completed_at?: string | null;
  created_at?: string | null;
}

export interface WorkflowTask {
  id: number;
  assigned_user_id?: number | null;
  assigned_role_id?: number | null;
  assigned_user_name?: string | null;
  assigned_user_designation?: string | null;
  assigned_role_name?: string | null;
  assignee_name?: string | null;
  approver_source?: string | null;
  delegated_from_name?: string | null;
  status: string;
  decision?: string | null;
  decision_comment?: string | null;
  sla_due_at?: string | null;
  escalated_at?: string | null;
  acted_at?: string | null;
  acted_by_name?: string | null;
}

export interface WorkflowInstanceStep {
  id: number;
  step_order: number;
  step_name: string;
  execution_mode: 'SEQUENTIAL' | 'PARALLEL' | string;
  completion_rule?: string | null;
  quorum_type?: string | null;
  status: string;
  tasks?: WorkflowTask[];
}

export interface WorkflowAuditLog {
  id: number;
  action_type?: string;
  action?: string;
  actor_name?: string | null;
  on_behalf_of_name?: string | null;
  comment?: string | null;
  created_at?: string | null;
  metadata_json?: any;
}

export interface WorkflowActionGuard {
  hasPendingTask: boolean;
  activeTaskId?: number | null;
  taskId?: number | null;
  canApprove: boolean;
  canReject: boolean;
  canRequestChanges: boolean;
  canReassign: boolean;
  canResubmit: boolean;
  sodBlockReason?: string | null;
  limitBlockReason?: string | null;
}

export interface WorkflowInstance {
  id: number;
  instance_code: string;
  request_code?: string;
  request_title: string;
  title?: string;
  process_type: WorkflowProcessType;
  source_entity_type?: string | null;
  source_entity_id?: number | null;
  status: string;
  requester_id: number;
  requester_name?: string | null;
  requester_designation?: string | null;
  department_name?: string | null;
  request_amount?: number | null;
  amount?: number | null;
  currency?: string | null;
  request_quantity?: number | null;
  hours?: number | null;
  workflow_name?: string | null;
  version_number?: number | null;
  payload_snapshot_json?: Record<string, any> | string | null;
  payload_json?: Record<string, any> | string | null;
  started_at?: string | null;
  submitted_at?: string | null;
  completed_at?: string | null;
  created_at?: string | null;
}

export interface WorkflowDelegation {
  id: number;
  delegator_id: number;
  delegator_name?: string | null;
  delegatee_id: number;
  delegatee_name?: string | null;
  process_type?: string | null;
  start_at: string;
  end_at: string;
  reason?: string | null;
  is_active?: number | boolean;
}

export interface WorkflowApprovalLimit {
  id: number;
  scope_type: 'USER_TYPE' | 'USER' | string;
  scope_id: number;
  scope_label?: string | null;
  process_type: string;
  max_amount?: number | null;
  max_hours?: number | null;
  currency?: string | null;
}

export interface WorkflowReportSummary {
  total_requests?: number;
  sla_compliance_pct?: number;
  avg_turnaround_hours?: number;
  escalated_count?: number;
}

const toQs = (params: Record<string, any> = {}): string => {
  const entries = Object.entries(params).filter(
    ([, v]) => v !== undefined && v !== null && v !== ''
  );
  if (entries.length === 0) return '';
  const search = entries
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  return `?${search}`;
};

export const getWorkflowMeta = (): Promise<ApiResponse<WorkflowMeta>> =>
  apiRequest('/workflows/meta', { method: 'GET' });

export const listWorkflowTemplates = (
  params: Record<string, any> = {}
): Promise<ApiResponse> =>
  apiRequest(`/workflows/templates${toQs(params)}`, { method: 'GET' });

export const cloneWorkflowTemplate = (
  templateId: number,
  data: Record<string, any> = {}
): Promise<ApiResponse> =>
  apiRequest(`/workflows/templates/${templateId}/clone`, { method: 'POST', body: data });

export const listWorkflowDefinitions = (
  params: Record<string, any> = {}
): Promise<ApiResponse> =>
  apiRequest(`/workflows/definitions${toQs(params)}`, { method: 'GET' });

export const getWorkflowDefinitionDetail = (id: number): Promise<ApiResponse> =>
  apiRequest(`/workflows/definitions/${id}`, { method: 'GET' });

export const createWorkflowDefinition = (
  data: Record<string, any>
): Promise<ApiResponse> =>
  apiRequest('/workflows/definitions', { method: 'POST', body: data });

export const updateWorkflowDefinitionMeta = (
  id: number,
  data: Record<string, any>
): Promise<ApiResponse> =>
  apiRequest(`/workflows/definitions/${id}`, { method: 'PATCH', body: data });

export const createWorkflowDraftVersion = (
  definitionId: number,
  data: Record<string, any> = {}
): Promise<ApiResponse> =>
  apiRequest(`/workflows/definitions/${definitionId}/versions`, {
    method: 'POST',
    body: data,
  });

export const updateWorkflowDraftVersion = (
  versionId: number,
  data: Record<string, any>
): Promise<ApiResponse> =>
  apiRequest(`/workflows/versions/${versionId}`, { method: 'PUT', body: data });

export const publishWorkflowVersion = (
  versionId: number,
  data: Record<string, any> = {}
): Promise<ApiResponse> =>
  apiRequest(`/workflows/versions/${versionId}/publish`, { method: 'POST', body: data });

export const getWorkflowInbox = (
  params: Record<string, any> = {}
): Promise<ApiResponse> =>
  apiRequest(`/workflows/inbox${toQs(params)}`, { method: 'GET' });

export const getWorkflowInstanceDetail = (id: number): Promise<ApiResponse> =>
  apiRequest(`/workflows/instances/${id}`, { method: 'GET' });

export const startWorkflowInstance = (
  data: Record<string, any>
): Promise<ApiResponse> =>
  apiRequest('/workflows/instances/start', { method: 'POST', body: data });

export const approveWorkflowTask = (
  instanceId: number,
  taskId: number,
  data: Record<string, any> = {}
): Promise<ApiResponse> =>
  apiRequest(`/workflows/instances/${instanceId}/tasks/${taskId}/approve`, {
    method: 'POST',
    body: data,
  });

export const rejectWorkflowTask = (
  instanceId: number,
  taskId: number,
  data: Record<string, any> = {}
): Promise<ApiResponse> =>
  apiRequest(`/workflows/instances/${instanceId}/tasks/${taskId}/reject`, {
    method: 'POST',
    body: data,
  });

export const requestChangesWorkflowTask = (
  instanceId: number,
  taskId: number,
  data: Record<string, any> = {}
): Promise<ApiResponse> =>
  apiRequest(`/workflows/instances/${instanceId}/tasks/${taskId}/request-changes`, {
    method: 'POST',
    body: data,
  });

export const reassignWorkflowTask = (
  instanceId: number,
  taskId: number,
  data: Record<string, any> = {}
): Promise<ApiResponse> =>
  apiRequest(`/workflows/instances/${instanceId}/tasks/${taskId}/reassign`, {
    method: 'POST',
    body: data,
  });

export const resubmitWorkflowInstance = (
  instanceId: number,
  data: Record<string, any> = {}
): Promise<ApiResponse> =>
  apiRequest(`/workflows/instances/${instanceId}/resubmit`, {
    method: 'POST',
    body: data,
  });

export const listWorkflowDelegations = (
  params: Record<string, any> = {}
): Promise<ApiResponse> =>
  apiRequest(`/workflows/delegations${toQs(params)}`, { method: 'GET' });

export const createWorkflowDelegation = (
  data: Record<string, any>
): Promise<ApiResponse> =>
  apiRequest('/workflows/delegations', { method: 'POST', body: data });

export const updateWorkflowDelegation = (
  id: number,
  data: Record<string, any>
): Promise<ApiResponse> =>
  apiRequest(`/workflows/delegations/${id}`, { method: 'PATCH', body: data });

export const deleteWorkflowDelegation = (id: number): Promise<ApiResponse> =>
  apiRequest(`/workflows/delegations/${id}`, { method: 'DELETE' });

export const listWorkflowApprovalLimits = (): Promise<ApiResponse> =>
  apiRequest('/workflows/limits', { method: 'GET' });

export const upsertWorkflowApprovalLimit = (
  data: Record<string, any>
): Promise<ApiResponse> =>
  apiRequest('/workflows/limits', { method: 'PUT', body: data });

export const getWorkflowHistory = (
  params: Record<string, any> = {}
): Promise<ApiResponse> =>
  apiRequest(`/workflows/history${toQs(params)}`, { method: 'GET' });

export const getWorkflowReportsSummary = (
  params: Record<string, any> = {}
): Promise<ApiResponse> =>
  apiRequest(`/workflows/reports/summary${toQs(params)}`, { method: 'GET' });
