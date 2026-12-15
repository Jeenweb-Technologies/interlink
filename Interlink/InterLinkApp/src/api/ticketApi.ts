import { apiRequest, ApiResponse } from './apiClient';

export interface TicketCategory {
  id: number;
  name: string;
  slug?: string;
  icon?: string;
  color?: string;
  default_priority?: 'low' | 'medium' | 'high' | 'urgent';
  default_queue_id?: number | null;
  default_sla_policy_id?: number | null;
  default_queue_name?: string;
  default_sla_name?: string;
  is_active?: number | boolean;
}

export interface TicketQueue {
  id: number;
  name: string;
  slug?: string;
  department_id?: number | null;
  department_name?: string;
  assignment_strategy?: string;
  default_assignee_id?: number | null;
  default_assignee_name?: string;
  escalation_user_id?: number | null;
  escalation_user_name?: string;
  is_active?: number | boolean;
  is_default?: number | boolean;
  active_count?: number;
  unassigned_count?: number;
}

export interface TicketSlaPolicy {
  id: number;
  name: string;
  category_id?: number | null;
  category_name?: string;
  priority?: string;
  first_response_minutes: number;
  resolution_minutes: number;
  warning_threshold_pct?: number;
  is_active?: number | boolean;
  is_default?: number | boolean;
}

export interface TicketUser {
  id: number;
  name: string;
  email?: string;
  role?: string;
  designation?: string;
  department_id?: number | null;
  department_name?: string;
}

export interface TicketDepartment {
  id: number;
  department_name: string;
}

export interface TicketLabel {
  id: number;
  name: string;
  color?: string;
}

export interface TicketProject {
  id: number;
  name: string;
  code?: string;
  status?: string;
}

export interface TicketPermissions {
  isAdmin?: boolean;
  isAgent?: boolean;
  canRead?: boolean;
  canWrite?: boolean;
  canUpdate?: boolean;
  canDelete?: boolean;
}

export interface TicketMetadata {
  permissions: TicketPermissions;
  categories: TicketCategory[];
  queues: TicketQueue[];
  slaPolicies: TicketSlaPolicy[];
  assignmentRules?: any[];
  users: TicketUser[];
  departments: TicketDepartment[];
  labels: TicketLabel[];
  projects: TicketProject[];
}

export interface TicketQueueSummaryCounts {
  total?: number;
  active_total?: number;
  unassigned?: number;
  open_count?: number;
  in_progress_count?: number;
  pending_count?: number;
  escalated_count?: number;
  resolved_count?: number;
  sla_breached_count?: number;
  my_requests_count?: number;
  assigned_to_me_count?: number;
}

export interface TicketItem {
  id: number;
  ticket_code: string;
  subject: string;
  description?: string;
  status: string;
  priority: 'low' | 'medium' | 'high' | 'urgent' | string;
  category_id?: number | null;
  category_name?: string;
  category_color?: string;
  queue_id?: number | null;
  queue_name?: string;
  assigned_team_id?: number | null;
  team_name?: string;
  requester_id?: number | null;
  requester_name?: string;
  requester_email?: string;
  assignee_id?: number | null;
  assignee_name?: string;
  assignee_email?: string;
  escalated_to_id?: number | null;
  escalated_to_name?: string;
  escalation_level?: number;
  project_id?: number | null;
  project_name?: string;
  project_code?: string;
  sla_policy_id?: number | null;
  sla_policy_name?: string;
  first_response_due_at?: string | null;
  first_response_at?: string | null;
  resolution_due_at?: string | null;
  resolved_at?: string | null;
  closed_at?: string | null;
  sla_paused_at?: string | null;
  sla_warning_sent_at?: string | null;
  first_response_breached?: number | boolean;
  resolution_breached?: number | boolean;
  reopened_count?: number;
  comment_count?: number;
  linked_task_count?: number;
  labels?: TicketLabel[];
  created_at?: string;
  updated_at?: string;
}

export interface TicketAttachment {
  id: number;
  comment_id?: number | null;
  file_name: string;
  file_path: string;
  file_size?: number;
  mime_type?: string;
  uploaded_by_name?: string;
  created_at?: string;
}

export interface TicketComment {
  id: number;
  ticket_id: number;
  user_id: number;
  author_name?: string;
  author_email?: string;
  author_role?: string;
  body: string;
  visibility: 'public_reply' | 'internal_note' | string;
  is_resolution?: number | boolean;
  attachments?: TicketAttachment[];
  created_at?: string;
}

export interface TicketLinkedTask {
  id: number;
  task_code: string;
  title: string;
  status: string;
  priority: string;
  due_date?: string | null;
  project_id?: number | null;
  project_name?: string;
  project_code?: string;
}

export interface TicketLinkedKbArticle {
  link_id: number;
  article_id: number;
  title: string;
  summary?: string;
  article_type?: string;
  category_name?: string;
  link_type?: string;
}

export interface TicketAuditLog {
  id: number;
  action: string;
  actor_name?: string;
  description?: string;
  created_at?: string;
}

export interface TicketDetailItem extends TicketItem {
  watchers?: Array<{ user_id: number; name: string; email?: string }>;
  attachments?: TicketAttachment[];
  allAttachments?: TicketAttachment[];
  comments?: TicketComment[];
  linkedTasks?: TicketLinkedTask[];
  linkedKbArticles?: TicketLinkedKbArticle[];
  auditLogs?: TicketAuditLog[];
  viewerCanInternal?: boolean;
}

export interface TicketKbSuggestion {
  id: number;
  title: string;
  summary?: string;
  article_type?: string;
  category_name?: string;
  category_color?: string;
  helpful_count?: number;
}

export interface TicketReportData {
  days?: number;
  kpi?: {
    total_tickets?: number;
    resolved_tickets?: number;
    active_tickets?: number;
    sla_compliant_count?: number;
    sla_breached_count?: number;
    reopened_tickets?: number;
    escalated_tickets?: number;
    merged_tickets?: number;
    avg_first_response_mins?: number | null;
    avg_resolution_mins?: number | null;
    sla_compliance_pct?: number | null;
    reopen_rate_pct?: number;
    escalation_rate_pct?: number;
    deflected_count?: number;
    deflection_rate_pct?: number;
  };
  byStatus?: Array<{ status: string; count: number }>;
  byPriority?: Array<{ priority: string; count: number }>;
  byCategory?: Array<{ name: string; color?: string; total: number; breached: number }>;
  byQueue?: Array<{ name: string; total: number; resolved: number; breached: number }>;
  dailyTrend?: Array<{ day: string; created_count: number; resolved_count: number }>;
  agentLeaderboard?: Array<{
    id: number;
    name: string;
    assigned_count: number;
    resolved_count: number;
    breached_count: number;
    avg_resolution_mins?: number | null;
  }>;
}

const buildCompanyHeaders = (companyId?: number): Record<string, string> | undefined =>
  companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined;

export const fetchTicketMetadata = async (
  companyId?: number
): Promise<ApiResponse<TicketMetadata>> => {
  return apiRequest<TicketMetadata>('/tickets/metadata', {
    method: 'GET',
    headers: buildCompanyHeaders(companyId),
  });
};

export const fetchTicketQueueSummary = async (
  companyId?: number
): Promise<
  ApiResponse<{ summary?: TicketQueueSummaryCounts; queues?: TicketQueue[] }> & {
    summary?: TicketQueueSummaryCounts;
    queues?: TicketQueue[];
  }
> => {
  return apiRequest('/tickets/queues/summary', {
    method: 'GET',
    headers: buildCompanyHeaders(companyId),
  });
};

export const fetchTickets = async (
  params?: {
    scope?: string;
    queue_id?: string | number;
    category_id?: string | number;
    status?: string;
    priority?: string;
    search?: string;
    page?: number;
    limit?: number;
  },
  companyId?: number
): Promise<
  ApiResponse<{ tickets?: TicketItem[]; pagination?: { total: number; page: number; totalPages: number } }> & {
    tickets?: TicketItem[];
    pagination?: { total: number; page: number; totalPages: number };
  }
> => {
  const qp: string[] = [];
  if (params?.scope) qp.push(`scope=${encodeURIComponent(params.scope)}`);
  if (params?.queue_id) qp.push(`queue_id=${encodeURIComponent(String(params.queue_id))}`);
  if (params?.category_id) qp.push(`category_id=${encodeURIComponent(String(params.category_id))}`);
  if (params?.status) qp.push(`status=${encodeURIComponent(params.status)}`);
  if (params?.priority) qp.push(`priority=${encodeURIComponent(params.priority)}`);
  if (params?.search) qp.push(`search=${encodeURIComponent(params.search)}`);
  if (params?.page) qp.push(`page=${encodeURIComponent(String(params.page))}`);
  if (params?.limit) qp.push(`limit=${encodeURIComponent(String(params.limit))}`);
  const query = qp.length > 0 ? `?${qp.join('&')}` : '';

  return apiRequest(`/tickets${query}`, {
    method: 'GET',
    headers: buildCompanyHeaders(companyId),
  });
};

export const fetchTicketById = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse & { ticket?: TicketDetailItem }> => {
  return apiRequest(`/tickets/${id}`, {
    method: 'GET',
    headers: buildCompanyHeaders(companyId),
  });
};

export const createTicketApi = async (
  payload: Record<string, any> | FormData,
  companyId?: number
): Promise<ApiResponse & { ticket?: TicketItem }> => {
  return apiRequest('/tickets', {
    method: 'POST',
    body: payload,
    headers: buildCompanyHeaders(companyId),
  });
};

export const updateTicketApi = async (
  id: number | string,
  patch: Record<string, any>,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/tickets/${id}`, {
    method: 'PUT',
    body: patch,
    headers: buildCompanyHeaders(companyId),
  });
};

export const addTicketCommentApi = async (
  id: number | string,
  payload: Record<string, any> | FormData,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/tickets/${id}/comments`, {
    method: 'POST',
    body: payload,
    headers: buildCompanyHeaders(companyId),
  });
};

export const escalateTicketApi = async (
  id: number | string,
  payload: { escalate_to_id?: number; reason?: string },
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/tickets/${id}/escalate`, {
    method: 'POST',
    body: payload,
    headers: buildCompanyHeaders(companyId),
  });
};

export const reopenTicketApi = async (
  id: number | string,
  payload: { reason?: string },
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/tickets/${id}/reopen`, {
    method: 'POST',
    body: payload,
    headers: buildCompanyHeaders(companyId),
  });
};

export const createOrLinkTicketTaskApi = async (
  id: number | string,
  payload: { title?: string; project_id?: number | null; priority?: string },
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/tickets/${id}/tasks`, {
    method: 'POST',
    body: payload,
    headers: buildCompanyHeaders(companyId),
  });
};

export const fetchTicketKbSuggestions = async (
  params: { subject?: string; description?: string; category_name?: string },
  companyId?: number
): Promise<ApiResponse & { suggestions?: TicketKbSuggestion[] }> => {
  const qp: string[] = [];
  if (params.subject) qp.push(`subject=${encodeURIComponent(params.subject)}`);
  if (params.description) qp.push(`description=${encodeURIComponent(params.description)}`);
  if (params.category_name) qp.push(`category_name=${encodeURIComponent(params.category_name)}`);
  const query = qp.length > 0 ? `?${qp.join('&')}` : '';

  return apiRequest(`/tickets/kb-suggestions${query}`, {
    method: 'GET',
    headers: buildCompanyHeaders(companyId),
  });
};

export const recordTicketKbDeflectionApi = async (
  payload: { article_id: number; category_id?: number | null; search_query?: string; outcome?: string },
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest('/tickets/deflection-event', {
    method: 'POST',
    body: payload,
    headers: buildCompanyHeaders(companyId),
  });
};

export const fetchTicketReportsApi = async (
  paramsOrDays:
    | number
    | { days?: number; queue_id?: string | number; category_id?: string | number } = 30,
  companyId?: number
): Promise<ApiResponse & { reports?: TicketReportData; data?: TicketReportData }> => {
  const opts = typeof paramsOrDays === 'number' ? { days: paramsOrDays } : paramsOrDays;
  const qp: string[] = [`days=${opts.days ?? 30}`];
  if (opts.queue_id) qp.push(`queue_id=${encodeURIComponent(String(opts.queue_id))}`);
  if (opts.category_id) qp.push(`category_id=${encodeURIComponent(String(opts.category_id))}`);
  return apiRequest(`/tickets/reports?${qp.join('&')}`, {
    method: 'GET',
    headers: buildCompanyHeaders(companyId),
  });
};
