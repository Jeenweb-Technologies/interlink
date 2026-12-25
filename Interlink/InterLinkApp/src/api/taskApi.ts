import { apiRequest, ApiResponse } from './apiClient';

export interface TaskPriorityItem {
  priority: 'urgent' | 'high' | 'medium' | 'low' | string;
  count: number | string;
}

export interface TaskStatusItem {
  status: 'backlog' | 'todo' | 'in_progress' | 'in_review' | 'done' | 'blocked' | string;
  count: number | string;
}

export interface TaskDashboardMetrics {
  total?: number | string;
  overdue_count?: number | string;
  due_today_count?: number | string;
  in_progress_count?: number | string;
  completed_this_week?: number | string;
  completed_projects_count?: number | string;
  avg_project_duration_days?: string;
  total_project_hours_logged?: string;
}

export interface TeamWorkloadMember {
  user_id: number;
  name: string;
  email: string;
  active_tasks: number | string;
  total_estimated_hours: number | string;
  total_logged_hours: number | string;
}

export interface ProjectDurationItem {
  id: number;
  code: string;
  name: string;
  status: string;
  total_tasks: number | string;
  completed_tasks: number | string;
  start_date?: string;
  end_date?: string;
  completed_at?: string;
  actual_completion_duration_days?: number | string | null;
  total_logged_hours?: number | string;
  total_estimated_hours?: number | string;
}

export interface BlockedTaskStreamItem {
  id: number;
  task_code: string;
  title: string;
  priority: string;
  due_date?: string;
  blocker_id: number;
  blocker_code: string;
  blocker_title: string;
  blocker_status: string;
}

export interface TaskDashboardData {
  metrics: TaskDashboardMetrics;
  priorities: TaskPriorityItem[];
  statuses: TaskStatusItem[];
  workload?: TeamWorkloadMember[];
  blocked_stream?: BlockedTaskStreamItem[];
  project_durations?: ProjectDurationItem[];
}

export interface TaskAssignee {
  id?: number;
  user_id: number;
  name: string;
  email: string;
  username?: string;
  role?: string;
  company_name?: string;
  department_name?: string;
}

export interface TaskLabel {
  id: number;
  name: string;
  color: string;
}

export interface TaskBlocker {
  id?: number;
  dep_id?: number;
  task_code?: string;
  title?: string;
  status?: string;
  priority?: string;
  due_date?: string;
  blocking_task_id?: number;
  blocking_task_code?: string;
  blocking_task_title?: string;
}

export interface TaskChecklistItem {
  id: number;
  task_id: number;
  title: string;
  is_completed: boolean | number;
  assigned_to?: number | null;
  assigned_to_name?: string | null;
  assigned_to_email?: string | null;
  completed_by?: number | null;
  completed_by_name?: string | null;
  sort_order?: number;
}

export interface TaskSubtaskItem {
  id: number;
  task_code?: string;
  title: string;
  status: string;
  priority: string;
  due_date?: string;
  owner_name?: string;
  checklist_total?: number | string;
  checklist_completed?: number | string;
  assignees?: TaskAssignee[];
}

export interface TaskDependencyItem {
  dep_id: number;
  dependency_type?: string;
  lag_days?: number;
  id: number;
  task_code?: string;
  title: string;
  status: string;
  priority?: string;
  due_date?: string;
}

export interface TaskCommentItem {
  id: number;
  task_id: number;
  user_id: number;
  user_name?: string;
  user_email?: string;
  comment_text: string;
  created_at: string;
}

export interface TaskTimeEntryItem {
  id: number;
  task_id: number;
  user_id: number;
  user_name?: string;
  start_time: string;
  end_time?: string | null;
  duration_minutes: number;
}

export interface TaskActivityItem {
  id: number;
  task_id: number;
  user_id?: number | null;
  user_name?: string | null;
  description: string;
  created_at: string;
}

export interface ActiveTimerData {
  id: number;
  taskId: number;
  taskCode?: string;
  taskTitle?: string;
  startTime: string;
  isPaused?: boolean;
  elapsedSeconds?: number;
}

export interface TaskItem {
  id: number;
  task_code?: string;
  title: string;
  description?: string;
  status: string;
  priority: 'urgent' | 'high' | 'medium' | 'low' | string;
  project_id?: number | null;
  project_name?: string;
  project_code?: string;
  project_total_logged_hours?: number | string;
  parent_task_id?: number | null;
  parent_task_code?: string | null;
  parent_task_title?: string | null;
  subtasks_count?: number | string;
  completed_subtasks_count?: number | string;
  owner_id?: number;
  owner_name?: string;
  owner_email?: string;
  ticket_id?: number | null;
  due_date?: string;
  start_date?: string;
  created_at?: string;
  estimated_hours?: number;
  actual_hours?: number;
  logged_hours?: number;
  checklist_total?: number;
  checklist_completed?: number;
  total_checklists?: number;
  completed_checklists?: number;
  comment_count?: number;
  attachment_count?: number;
  assignees?: TaskAssignee[];
  watchers?: Array<{ id: number; name: string; email?: string; username?: string }>;
  labels?: TaskLabel[];
  is_blocked?: boolean;
  blockers?: TaskBlocker[];
  active_blockers?: TaskBlocker[];
  checklists?: TaskChecklistItem[];
  subtasks?: TaskSubtaskItem[];
  predecessors?: TaskDependencyItem[];
  successors?: TaskDependencyItem[];
  comments?: TaskCommentItem[];
  attachments?: any[];
  time_entries?: TaskTimeEntryItem[];
  activities?: TaskActivityItem[];
}

export interface TaskMetadata {
  projects: Array<{ id: number; name: string; code: string; status: string }>;
  users: Array<{ id: number; name: string; username: string; email: string; role: string }>;
  labels: Array<{ id: number; name: string; color: string }>;
  companies?: Array<{ id: number; name: string }>;
  departments?: Array<{ id: number; department_name: string }>;
  statuses: string[];
  priorities: string[];
}

export interface CreateTaskPayload {
  title: string;
  description?: string;
  status?: string;
  priority?: string;
  project_id?: number | null;
  parent_task_id?: number | null;
  due_date?: string | null;
  start_date?: string | null;
  estimated_hours?: number;
  assignees?: number[];
  watchers?: number[];
  labels?: number[];
  checklists?: Array<string | { title: string; assigned_to?: number | null }>;
  blocked_by_ids?: number[];
}

/**
 * Fetch task dashboard metrics including priority distribution, project durations, and team workload
 */
export const fetchTaskDashboard = async (
  companyId?: number
): Promise<ApiResponse<TaskDashboardData>> => {
  return apiRequest('/tasks/dashboard', {
    method: 'GET',
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};

/**
 * Fetch task list with optional filters
 */
export const fetchTasks = async (
  params?: Record<string, any>,
  companyId?: number
): Promise<ApiResponse<TaskItem[]>> => {
  let queryStr = '';
  if (params && Object.keys(params).length > 0) {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, val]) => {
      if (val !== undefined && val !== null && val !== '') {
        searchParams.append(key, String(val));
      }
    });
    const qs = searchParams.toString();
    if (qs) {
      queryStr = `?${qs}`;
    }
  }
  return apiRequest(`/tasks${queryStr}`, {
    method: 'GET',
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};

/**
 * Fetch task metadata (projects, users, labels, statuses, priorities)
 */
export const fetchTaskMetadataApi = async (
  companyId?: number
): Promise<ApiResponse<TaskMetadata>> => {
  return apiRequest('/tasks/metadata', {
    method: 'GET',
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};

/**
 * Create a new task
 */
export const createTaskApi = async (
  data: CreateTaskPayload,
  companyId?: number
): Promise<ApiResponse<{ id: number; task_code: string }>> => {
  return apiRequest('/tasks', {
    method: 'POST',
    body: data,
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};

/**
 * Update an existing task
 */
export const updateTaskApi = async (
  id: number,
  data: Record<string, any>,
  companyId?: number
): Promise<ApiResponse<void>> => {
  return apiRequest(`/tasks/${id}`, {
    method: 'PUT',
    body: data,
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};

/**
 * Fetch single task full details (subtasks, checklists, assignees, dependencies, time entries, comments, activities)
 */
export const fetchTaskByIdApi = async (
  id: number,
  companyId?: number
): Promise<ApiResponse<TaskItem>> => {
  return apiRequest(`/tasks/${id}`, {
    method: 'GET',
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};

/**
 * Fetch subtasks for a task
 */
export const getSubtasksApi = async (
  taskId: number,
  companyId?: number
): Promise<ApiResponse<TaskSubtaskItem[]>> => {
  return apiRequest(`/tasks/${taskId}/subtasks`, {
    method: 'GET',
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};

/**
 * Add a checklist item to a task
 */
export const addChecklistItemApi = async (
  taskId: number,
  titleOrData: string | { title: string; assigned_to?: number | null },
  companyId?: number
): Promise<ApiResponse<TaskChecklistItem>> => {
  const payload =
    typeof titleOrData === 'string' ? { title: titleOrData } : titleOrData;
  return apiRequest(`/tasks/${taskId}/checklists`, {
    method: 'POST',
    body: payload,
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};

/**
 * Toggle checklist item completion
 */
export const toggleChecklistItemApi = async (
  itemId: number,
  is_completed: boolean,
  companyId?: number
): Promise<ApiResponse<void>> => {
  return apiRequest(`/tasks/checklists/${itemId}/toggle`, {
    method: 'PUT',
    body: { is_completed },
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};

/**
 * Update checklist item (title / assigned_to)
 */
export const updateChecklistItemApi = async (
  itemId: number,
  data: { title?: string; assigned_to?: number | null },
  companyId?: number
): Promise<ApiResponse<void>> => {
  return apiRequest(`/tasks/checklists/${itemId}`, {
    method: 'PUT',
    body: data,
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};

/**
 * Delete checklist item
 */
export const deleteChecklistItemApi = async (
  itemId: number,
  companyId?: number
): Promise<ApiResponse<void>> => {
  return apiRequest(`/tasks/checklists/${itemId}`, {
    method: 'DELETE',
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};

/**
 * Add comment to task
 */
export const addTaskCommentApi = async (
  taskId: number,
  comment_text: string,
  companyId?: number
): Promise<ApiResponse<TaskCommentItem>> => {
  return apiRequest(`/tasks/${taskId}/comments`, {
    method: 'POST',
    body: { comment_text },
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};

/**
 * Add finish-to-start dependency
 */
export const addDependencyApi = async (
  data: {
    predecessor_id: number;
    successor_id: number;
    dependency_type?: string;
    lag_days?: number;
  },
  companyId?: number
): Promise<ApiResponse<any>> => {
  return apiRequest('/tasks/dependencies', {
    method: 'POST',
    body: data,
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};

/**
 * Delete dependency link
 */
export const deleteDependencyApi = async (
  depId: number,
  companyId?: number
): Promise<ApiResponse<void>> => {
  return apiRequest(`/tasks/dependencies/${depId}`, {
    method: 'DELETE',
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};

/**
 * Time Tracking APIs
 */
export const getActiveTimerApi = async (
  companyId?: number
): Promise<ApiResponse<any>> => {
  return apiRequest('/tasks/time/active', {
    method: 'GET',
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};

export const startTimerApi = async (
  taskId: number,
  companyId?: number
): Promise<ApiResponse<any>> => {
  return apiRequest(`/tasks/${taskId}/time/start`, {
    method: 'POST',
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};

export const stopTimerApi = async (
  data: Record<string, any> = {},
  companyId?: number
): Promise<ApiResponse<any>> => {
  return apiRequest('/tasks/time/stop', {
    method: 'POST',
    body: data,
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};

export const logManualTimeApi = async (
  taskId: number,
  data: { start_time: string; end_time: string },
  companyId?: number
): Promise<ApiResponse<any>> => {
  return apiRequest(`/tasks/${taskId}/time/manual`, {
    method: 'POST',
    body: data,
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};

export const deleteTimeEntryApi = async (
  entryId: number,
  companyId?: number
): Promise<ApiResponse<void>> => {
  return apiRequest(`/tasks/time-entries/${entryId}`, {
    method: 'DELETE',
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};

/**
 * Delete a task
 */
export const deleteTaskApi = async (
  id: number,
  companyId?: number
): Promise<ApiResponse<void>> => {
  return apiRequest(`/tasks/${id}`, {
    method: 'DELETE',
    headers: companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined,
  });
};
