import { apiRequest, ApiResponse } from './apiClient';

export interface PortfolioSummary {
  total_projects?: number;
  active_projects?: number;
  in_progress_projects?: number;
  planning_projects?: number;
  on_hold_projects?: number;
  completed_projects?: number;
  archived_projects?: number;
  total_estimated_budget?: number | string;
  total_approved_budget?: number | string;
  total_actual_cost?: number | string;
  currency?: string;
}

export interface PortfolioHealth {
  onTrack: number;
  atRisk: number;
  delayed: number;
  totalActive?: number;
}

export interface UpcomingMilestone {
  id: number;
  title: string;
  due_date: string;
  status: string;
  days_remaining?: number;
  days_overdue?: number;
  phase_name?: string | null;
  project_id: number;
  project_name: string;
  project_code: string;
}

export interface PortfolioMetricsData {
  summary: PortfolioSummary;
  health: PortfolioHealth;
  upcomingMilestones: UpcomingMilestone[];
  upcomingMilestonesCount?: number;
  upcoming30DaysCount?: number;
  overdueMilestones?: UpcomingMilestone[];
  overdueMilestonesCount?: number;
}

export interface ProjectMetadataUser {
  id: number;
  name: string;
  username?: string;
  email?: string;
  role?: string;
  company_id?: number;
  department_id?: number;
  company_name?: string;
  department_name?: string;
}

export interface ProjectMetadataResponse {
  users: ProjectMetadataUser[];
  companies: Array<{ id: number; name: string }>;
  departments: Array<{ id: number; department_name: string; company_id?: number }>;
}

export interface ProjectTemplateItem {
  id: number;
  name: string;
  description?: string;
  category?: string;
  default_phases?: any[];
  default_milestones?: any[];
  default_tasks?: any[];
}

export interface ProjectItem {
  id: number;
  code: string;
  name: string;
  description?: string;
  notes?: string;
  status: 'active' | 'planning' | 'on_hold' | 'completed' | 'archived' | string;
  priority: 'low' | 'medium' | 'high' | 'urgent' | string;
  visibility?: 'public' | 'private' | string;
  progress_percentage: number | string;
  start_date?: string;
  end_date?: string;
  baseline_start_date?: string | null;
  baseline_end_date?: string | null;
  estimated_budget?: number | string;
  approved_budget?: number | string;
  actual_cost?: number | string;
  is_budget_approved?: boolean | number;
  currency?: string;
  owner_id?: number | null;
  owner_name?: string;
  owner_email?: string;
  sponsor_id?: number | null;
  sponsor_name?: string;
  parent_project_id?: number | null;
  parent_project_name?: string | null;
  parent_project_code?: string | null;
  tasks_count?: number;
  completed_tasks_count?: number;
  members_count?: number;
  open_risks_count?: number;
  subprojects_count?: number;
  overdue_milestones_count?: number;
  upcoming_milestones_count?: number;
}

export interface CreateProjectPayload {
  name: string;
  code?: string;
  description?: string;
  notes?: string;
  parent_project_id?: number | string | null;
  status?: string;
  priority?: string;
  visibility?: string;
  owner_id?: number | null;
  sponsor_id?: number | null;
  start_date?: string | null;
  end_date?: string | null;
  currency?: string;
  estimated_budget?: number;
  approved_budget?: number;
  is_budget_approved?: boolean;
  members?: number[];
}

export interface UpdateProjectPayload {
  name?: string;
  code?: string;
  description?: string;
  notes?: string;
  status?: string;
  priority?: string;
  visibility?: string;
  owner_id?: number | null;
  sponsor_id?: number | null;
  start_date?: string | null;
  end_date?: string | null;
  currency?: string;
  estimated_budget?: number;
  approved_budget?: number;
  is_budget_approved?: boolean;
  actual_cost?: number;
  progress_percentage?: number;
  members?: number[];
}

export interface ProjectMember {
  id: number;
  user_id?: number;
  membership_id?: number;
  name: string;
  email: string;
  role: string;
  system_role?: string;
  allocation_percentage?: number;
  hourly_billing_rate?: number;
  joined_at?: string;
}

export interface ProjectPhase {
  id: number;
  project_id: number;
  name: string;
  description?: string;
  status: string;
  start_date?: string | null;
  end_date?: string | null;
  sort_order?: number;
}

export interface ProjectMilestone {
  id: number;
  project_id: number;
  phase_id?: number | null;
  title: string;
  name?: string;
  description?: string | null;
  status: string;
  due_date?: string;
  achieved_date?: string | null;
  phase_name?: string | null;
  sort_order?: number;
  is_overdue?: boolean;
  is_before_project_start?: boolean;
  is_after_project_end?: boolean;
}

export interface ProjectMetrics {
  total_tasks?: number;
  completed_tasks?: number;
  open_risks?: number;
  total_documents?: number;
  subprojects_count?: number;
}

export interface ProjectRisk {
  id: number;
  title: string;
  description?: string;
  probability?: number;
  impact?: number;
  severity_score?: number;
  status: string;
  category?: string;
  mitigation_plan?: string | null;
  mitigation_strategy?: string | null;
  contingency_plan?: string | null;
  owner_id?: number | null;
  owner_name?: string;
  owner_email?: string;
}

export interface ProjectDocument {
  id: number;
  title?: string;
  file_name: string;
  file_path?: string;
  file_url?: string;
  file_size?: number;
  mime_type?: string;
  category?: string;
  uploader_name?: string;
  created_at?: string;
}

export interface ProjectWorkloadMember {
  user_id: number;
  name: string;
  email?: string;
  role?: string;
  allocation_percentage?: number;
  weeklyCapacityHours?: number;
  assigned_tasks?: number;
  active_tasks_count?: number;
  total_estimated_hours?: number;
  total_actual_hours?: number;
  utilizationPercentage?: number;
  isOverAllocated?: boolean;
  load_status?: 'balanced' | 'over_capacity' | 'high' | 'available' | string;
}

export interface ProjectGanttData {
  project: ProjectItem;
  phases: ProjectPhase[];
  milestones: ProjectMilestone[];
  tasks: any[];
  latestBaseline?: {
    id: number;
    name: string;
    created_at?: string;
  } | null;
}

export interface ProjectReportData {
  project?: ProjectItem;
  budgetSummary?: {
    approved: number;
    actual: number;
    variance: number;
    burnRate: number;
  };
  expenseSummary?: {
    claim_count: number;
    total_approved_expenses: number;
    billable_expenses: number;
  };
  taskBreakdown?: Array<{
    status: string;
    count: number;
    total_est?: number;
    total_act?: number;
  }>;
  milestoneBreakdown?: Array<{ status: string; count: number }>;
  topRisks?: ProjectRisk[];
  summary?: string;
  progress_percentage?: number;
  budget_variance?: number;
  schedule_status?: string;
  [key: string]: any;
}

export interface ProjectDetailData extends ProjectItem {
  calculatedProgress?: number;
  members?: ProjectMember[];
  phases?: ProjectPhase[];
  milestones?: ProjectMilestone[];
  metrics?: ProjectMetrics;
}

const companyHeaders = (companyId?: number) =>
  companyId
    ? { 'x-company-id': String(companyId), 'company-id': String(companyId) }
    : undefined;

export const fetchPortfolioMetrics = async (
  companyId?: number
): Promise<ApiResponse<PortfolioMetricsData>> =>
  apiRequest('/projects/portfolio', {
    method: 'GET',
    headers: companyHeaders(companyId),
  });

export const fetchProjectMetadata = async (
  companyId?: number
): Promise<ApiResponse<ProjectMetadataResponse>> =>
  apiRequest('/projects/metadata', {
    method: 'GET',
    headers: companyHeaders(companyId),
  });

export const fetchProjectTemplates = async (
  companyId?: number
): Promise<ApiResponse<ProjectTemplateItem[]>> =>
  apiRequest('/projects/templates', {
    method: 'GET',
    headers: companyHeaders(companyId),
  });

export const createProjectFromTemplateApi = async (
  data: {
    template_id: number;
    name: string;
    code?: string;
    start_date?: string | null;
    end_date?: string | null;
    owner_id?: number | null;
    sponsor_id?: number | null;
    estimated_budget?: number;
    members?: any[];
  },
  companyId?: number
): Promise<ApiResponse<{ id: number; code: string }>> =>
  apiRequest('/projects/from-template', {
    method: 'POST',
    body: data,
    headers: companyHeaders(companyId),
  });

export const fetchProjects = async (
  params?: {
    search?: string;
    status?: string;
    priority?: string;
  },
  companyId?: number
): Promise<ApiResponse<ProjectItem[]>> => {
  const queryParts: string[] = [];
  if (params?.search) queryParts.push(`search=${encodeURIComponent(params.search)}`);
  if (params?.status && params.status !== 'all') queryParts.push(`status=${encodeURIComponent(params.status)}`);
  if (params?.priority && params.priority !== 'all') queryParts.push(`priority=${encodeURIComponent(params.priority)}`);
  const queryString = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';

  return apiRequest(`/projects${queryString}`, {
    method: 'GET',
    headers: companyHeaders(companyId),
  });
};

export const fetchProjectById = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse<ProjectDetailData>> =>
  apiRequest(`/projects/${id}`, {
    method: 'GET',
    headers: companyHeaders(companyId),
  });

export const createProjectApi = async (
  data: CreateProjectPayload,
  companyId?: number
): Promise<ApiResponse<ProjectItem>> =>
  apiRequest('/projects', {
    method: 'POST',
    body: data,
    headers: companyHeaders(companyId),
  });

export const updateProjectApi = async (
  id: number | string,
  data: UpdateProjectPayload,
  companyId?: number
): Promise<ApiResponse<ProjectItem>> =>
  apiRequest(`/projects/${id}`, {
    method: 'PUT',
    body: data,
    headers: companyHeaders(companyId),
  });

export const deleteProjectApi = async (
  id: number | string,
  archive = false,
  companyId?: number
): Promise<ApiResponse> =>
  apiRequest(`/projects/${id}?archive=${archive ? 'true' : 'false'}`, {
    method: 'DELETE',
    headers: companyHeaders(companyId),
  });

export const fetchProjectSubprojects = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse<ProjectItem[]>> =>
  apiRequest(`/projects/${id}/subprojects`, {
    method: 'GET',
    headers: companyHeaders(companyId),
  });

export const fetchProjectMembers = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse<ProjectMember[]>> =>
  apiRequest(`/projects/${id}/members`, {
    method: 'GET',
    headers: companyHeaders(companyId),
  });

export const addProjectMemberApi = async (
  id: number | string,
  data: { user_id: number; role?: string; allocation_percentage?: number; hourly_billing_rate?: number },
  companyId?: number
): Promise<ApiResponse> =>
  apiRequest(`/projects/${id}/members`, {
    method: 'POST',
    body: data,
    headers: companyHeaders(companyId),
  });

export const removeProjectMemberApi = async (
  id: number | string,
  userId: number | string,
  companyId?: number
): Promise<ApiResponse> =>
  apiRequest(`/projects/${id}/members/${userId}`, {
    method: 'DELETE',
    headers: companyHeaders(companyId),
  });

export const emailProjectMembersApi = async (
  id: number | string,
  data: { subject: string; message: string },
  companyId?: number
): Promise<ApiResponse> =>
  apiRequest(`/projects/${id}/email`, {
    method: 'POST',
    body: data,
    headers: companyHeaders(companyId),
  });

export const fetchProjectPhases = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse<ProjectPhase[]>> =>
  apiRequest(`/projects/${id}/phases`, {
    method: 'GET',
    headers: companyHeaders(companyId),
  });

export const createProjectPhaseApi = async (
  id: number | string,
  data: { name: string; description?: string; start_date?: string | null; end_date?: string | null; sort_order?: number },
  companyId?: number
): Promise<ApiResponse> =>
  apiRequest(`/projects/${id}/phases`, {
    method: 'POST',
    body: data,
    headers: companyHeaders(companyId),
  });

export const updateProjectPhaseApi = async (
  phaseId: number | string,
  data: { name?: string; description?: string; start_date?: string | null; end_date?: string | null; status?: string },
  companyId?: number
): Promise<ApiResponse> =>
  apiRequest(`/projects/phases/${phaseId}`, {
    method: 'PUT',
    body: data,
    headers: companyHeaders(companyId),
  });

export const deleteProjectPhaseApi = async (
  phaseId: number | string,
  companyId?: number
): Promise<ApiResponse> =>
  apiRequest(`/projects/phases/${phaseId}`, {
    method: 'DELETE',
    headers: companyHeaders(companyId),
  });

export const fetchProjectMilestones = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse<ProjectMilestone[]>> =>
  apiRequest(`/projects/${id}/milestones`, {
    method: 'GET',
    headers: companyHeaders(companyId),
  });

export const createProjectMilestoneApi = async (
  id: number | string,
  data: { title: string; due_date: string; phase_id?: number | string | null; description?: string; sort_order?: number },
  companyId?: number
): Promise<ApiResponse> =>
  apiRequest(`/projects/${id}/milestones`, {
    method: 'POST',
    body: data,
    headers: companyHeaders(companyId),
  });

export const updateProjectMilestoneApi = async (
  milestoneId: number | string,
  data: { title?: string; due_date?: string; achieved_date?: string | null; status?: string; phase_id?: number | string | null; description?: string },
  companyId?: number
): Promise<ApiResponse> =>
  apiRequest(`/projects/milestones/${milestoneId}`, {
    method: 'PUT',
    body: data,
    headers: companyHeaders(companyId),
  });

export const deleteProjectMilestoneApi = async (
  milestoneId: number | string,
  companyId?: number
): Promise<ApiResponse> =>
  apiRequest(`/projects/milestones/${milestoneId}`, {
    method: 'DELETE',
    headers: companyHeaders(companyId),
  });

export const fetchProjectRisks = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse<{ risks: ProjectRisk[]; matrix?: Record<string, any>; [key: string]: any } | ProjectRisk[]>> =>
  apiRequest(`/projects/${id}/risks`, {
    method: 'GET',
    headers: companyHeaders(companyId),
  });

export const createProjectRiskApi = async (
  id: number | string,
  data: {
    title: string;
    category?: string;
    probability?: number;
    impact?: number;
    status?: string;
    owner_id?: number | null;
    mitigation_plan?: string;
    contingency_plan?: string;
  },
  companyId?: number
): Promise<ApiResponse> =>
  apiRequest(`/projects/${id}/risks`, {
    method: 'POST',
    body: data,
    headers: companyHeaders(companyId),
  });

export const updateProjectRiskApi = async (
  riskId: number | string,
  data: {
    title?: string;
    category?: string;
    probability?: number;
    impact?: number;
    status?: string;
    owner_id?: number | null;
    mitigation_plan?: string;
    contingency_plan?: string;
  },
  companyId?: number
): Promise<ApiResponse> =>
  apiRequest(`/projects/risks/${riskId}`, {
    method: 'PUT',
    body: data,
    headers: companyHeaders(companyId),
  });

export const deleteProjectRiskApi = async (
  riskId: number | string,
  companyId?: number
): Promise<ApiResponse> =>
  apiRequest(`/projects/risks/${riskId}`, {
    method: 'DELETE',
    headers: companyHeaders(companyId),
  });

export const fetchProjectGantt = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse<ProjectGanttData>> =>
  apiRequest(`/projects/${id}/gantt`, {
    method: 'GET',
    headers: companyHeaders(companyId),
  });

export const createProjectBaselineApi = async (
  id: number | string,
  data: { name?: string } = {},
  companyId?: number
): Promise<ApiResponse> =>
  apiRequest(`/projects/${id}/baseline`, {
    method: 'POST',
    body: data,
    headers: companyHeaders(companyId),
  });

export const fetchProjectWorkload = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse<ProjectWorkloadMember[]>> =>
  apiRequest(`/projects/${id}/workload`, {
    method: 'GET',
    headers: companyHeaders(companyId),
  });

export const fetchProjectDocuments = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse<ProjectDocument[]>> =>
  apiRequest(`/projects/${id}/documents`, {
    method: 'GET',
    headers: companyHeaders(companyId),
  });

export const uploadProjectDocumentApi = async (
  id: number | string,
  formData: FormData,
  companyId?: number
): Promise<ApiResponse> =>
  apiRequest(`/projects/${id}/documents`, {
    method: 'POST',
    body: formData,
    headers: companyHeaders(companyId),
  });

export const deleteProjectDocumentApi = async (
  docId: number | string,
  companyId?: number
): Promise<ApiResponse> =>
  apiRequest(`/projects/documents/${docId}`, {
    method: 'DELETE',
    headers: companyHeaders(companyId),
  });

export const fetchProjectReport = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse<ProjectReportData>> =>
  apiRequest(`/projects/${id}/report`, {
    method: 'GET',
    headers: companyHeaders(companyId),
  });
