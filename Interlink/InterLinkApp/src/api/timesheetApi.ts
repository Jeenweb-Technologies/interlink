import { apiRequest, ApiResponse } from './apiClient';

export interface TimeEntryItem {
  id: number;
  organization_id?: number;
  company_id?: number;
  timesheet_id?: number;
  user_id?: number;
  project_id: number;
  project_title?: string;
  project_name?: string;
  project_code?: string;
  task_id?: number | null;
  task_title?: string;
  task_name?: string;
  work_date: string;
  duration_minutes: number;
  duration_hours?: number | string;
  description?: string;
  is_billable: boolean | number;
  category:
    | 'DEVELOPMENT'
    | 'DESIGN'
    | 'MEETING'
    | 'QA'
    | 'SUPPORT'
    | 'DOCUMENTATION'
    | 'OTHER'
    | string;
  created_at?: string;
  updated_at?: string;
}

export interface TimesheetApprovalAction {
  id: number;
  timesheet_id: number;
  actor_id: number;
  actor_name?: string;
  action: 'SUBMIT' | 'APPROVE' | 'REJECT' | 'REQUEST_REVISION' | 'UNLOCK' | string;
  comment?: string;
  created_at?: string;
}

export interface WeeklyTimesheetContainer {
  id: number;
  organization_id?: number;
  company_id?: number;
  user_id?: number;
  period_start_date: string;
  period_end_date: string;
  total_hours: number | string;
  billable_hours: number | string;
  non_billable_hours: number | string;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | string;
  is_locked?: boolean | number;
  submitted_at?: string;
  approved_at?: string;
  rejection_reason?: string;
}

export interface CurrentTimesheetResponse {
  timesheet: WeeklyTimesheetContainer;
  entries: TimeEntryItem[];
  approvals?: TimesheetApprovalAction[];
}

export interface TimesheetApprovalQueueItem {
  id: number;
  organization_id?: number;
  company_id?: number;
  user_id: number;
  user_name?: string;
  user_email?: string;
  user_role?: string;
  department_name?: string;
  period_start_date: string;
  period_end_date: string;
  total_hours?: number | string;
  billable_hours?: number | string;
  non_billable_hours?: number | string;
  total_minutes?: number;
  billable_minutes?: number;
  non_billable_minutes?: number;
  status: string;
  is_locked?: boolean | number;
  submitted_at?: string;
  approved_at?: string;
  entry_count?: number;
}

export interface TimesheetReportEntry {
  id: number;
  work_date: string;
  duration_minutes: number;
  duration_hours: number | string;
  description?: string;
  is_billable: boolean | number;
  category: string;
  project_title?: string;
  project_code?: string;
  task_title?: string;
  user_name?: string;
  user_email?: string;
  department_name?: string;
}

export interface TimesheetReportResponse {
  entries: TimesheetReportEntry[];
  summary: {
    totalHours: string;
    billableHours: string;
    nonBillableHours: string;
    billablePercentage: number;
    projectBreakdown?: Record<string, number>;
  };
}

export const getCurrentTimesheet = async (params: {
  date?: string;
} = {}): Promise<ApiResponse<CurrentTimesheetResponse>> => {
  const query = new URLSearchParams();
  if (params.date) query.append('date', params.date);
  const qs = query.toString();
  return apiRequest(`/timesheets/current${qs ? `?${qs}` : ''}`, {
    method: 'GET',
  });
};

export const saveTimeEntry = async (data: {
  id?: number;
  timesheet_id: number;
  project_id: number;
  task_id?: number | null;
  work_date: string;
  duration_minutes: number;
  description: string;
  is_billable?: boolean;
  category?: string;
}): Promise<ApiResponse<{ entryId?: number }>> => {
  return apiRequest('/timesheets/entries', {
    method: 'POST',
    body: data,
  });
};

export const deleteTimeEntry = async (id: number): Promise<ApiResponse> => {
  return apiRequest(`/timesheets/entries/${id}`, {
    method: 'DELETE',
  });
};

export const submitTimesheet = async (timesheetId: number): Promise<ApiResponse> => {
  return apiRequest(`/timesheets/${timesheetId}/submit`, {
    method: 'POST',
  });
};

export const getTimesheetApprovalsQueue = async (params: {
  status?: string;
} = {}): Promise<ApiResponse<any> & { queue?: TimesheetApprovalQueueItem[] }> => {
  const query = new URLSearchParams();
  if (params.status) query.append('status', params.status);
  const qs = query.toString();
  return apiRequest(`/timesheets/approvals${qs ? `?${qs}` : ''}`, {
    method: 'GET',
  });
};

export const approveTimesheet = async (
  timesheetId: number,
  data: { comment?: string } = {}
): Promise<ApiResponse> => {
  return apiRequest(`/timesheets/${timesheetId}/approve`, {
    method: 'POST',
    body: { comment: data.comment || 'Approved by manager' },
  });
};

export const rejectTimesheet = async (
  timesheetId: number,
  data: { comment: string }
): Promise<ApiResponse> => {
  return apiRequest(`/timesheets/${timesheetId}/reject`, {
    method: 'POST',
    body: { comment: data.comment },
  });
};

export const getTimesheetReports = async (params: {
  startDate?: string;
  endDate?: string;
  projectId?: number | string;
  userId?: number | string;
} = {}): Promise<ApiResponse<any> & { report?: TimesheetReportResponse }> => {
  const query = new URLSearchParams();
  if (params.startDate) query.append('startDate', params.startDate);
  if (params.endDate) query.append('endDate', params.endDate);
  if (params.projectId) query.append('projectId', String(params.projectId));
  if (params.userId) query.append('userId', String(params.userId));
  const qs = query.toString();
  return apiRequest(`/timesheets/reports${qs ? `?${qs}` : ''}`, {
    method: 'GET',
  });
};
