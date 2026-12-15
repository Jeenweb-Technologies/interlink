import { apiRequest, ApiResponse } from './apiClient';

export interface PerfUser {
  id: number;
  name: string;
  username?: string;
  email?: string;
  designation?: string;
  employee_code?: string;
  department_id?: number | null;
  manager_id?: number | null;
}

export interface PerfDepartment {
  id: number;
  department_name: string;
  head_user_id?: number | null;
}

export interface PerfMeta {
  currentUserId: number;
  permissions: {
    isAdmin?: boolean;
    performance?: Record<string, boolean>;
    performance_reviews?: Record<string, boolean>;
    performance_admin?: Record<string, boolean>;
    performance_reports?: Record<string, boolean>;
  };
  managedUserIds: number[];
  users: PerfUser[];
  departments: PerfDepartment[];
  policy?: PerfPolicy | null;
}

export interface PerfGoal {
  id: number;
  title: string;
  description?: string;
  goal_type: 'OBJECTIVE' | 'KEY_RESULT' | 'KPI_TARGET' | string;
  parent_goal_id?: number | null;
  owner_user_id: number;
  owner_name?: string;
  department_id?: number | null;
  department_name?: string | null;
  kpi_id?: number | null;
  kpi_code?: string | null;
  period_label: string;
  metric_unit: string;
  baseline_value?: number;
  target_value: number;
  current_value: number;
  progress_pct: number;
  weight_pct: number;
  visibility?: 'PUBLIC' | 'DEPARTMENT' | 'PRIVATE' | string;
  status: string;
}

export interface PerfKpi {
  id: number;
  code: string;
  name: string;
  description?: string;
  category: string;
  department_id?: number | null;
  unit_type: string;
  direction: string;
  default_target: number;
  calculation_formula?: string;
}

export interface PerfCheckin {
  id: number;
  employee_id: number;
  employee_name?: string;
  manager_id?: number;
  manager_name?: string;
  scheduled_at: string;
  status: 'SCHEDULED' | 'COMPLETED' | string;
  employee_talking_points_json?: string[];
}

export interface PerfPolicy {
  default_anonymity_mode: string;
  min_anonymous_responses: number;
  default_disclosure_timing: string;
  retention_months: number;
  post_retention_action: string;
  former_employee_access_days: number;
  allow_employee_export: boolean | number;
}

export interface PerfReviewCycle {
  id: number;
  name: string;
  cycle_type: string;
  template_id?: number | null;
  template_name?: string | null;
  status: 'DRAFT' | 'ACTIVE' | 'RELEASED' | 'ARCHIVED' | string;
  start_date: string;
  end_date: string;
  self_review_deadline?: string | null;
  peer_feedback_deadline?: string | null;
  manager_review_deadline?: string | null;
  anonymity_mode: string;
  min_anonymous_responses: number;
  total_participants?: number;
  released_count?: number;
}

export interface PerfTemplateSection {
  key: string;
  title: string;
  weight: number;
  type: 'RATING_AND_COMMENT' | 'COMPETENCY_RATINGS' | string;
  prompt?: string;
}

export interface PerfReviewTemplate {
  id: number;
  name: string;
  description?: string;
  is_active?: boolean | number;
  sections_json?: PerfTemplateSection[];
  rating_scale_json?: Array<{ score: number; label: string }>;
}

export interface PerfReviewItem {
  id: number;
  cycle_id: number;
  cycle_name?: string;
  employee_id: number;
  employee_name?: string;
  employee_designation?: string;
  department_name?: string;
  manager_id?: number | null;
  manager_name?: string | null;
  status: string;
  self_review_deadline?: string | null;
  self_ratings_json?: {
    sections?: Record<string, { score?: number; comment?: string }>;
    competencies?: Array<{ competency_id: number; score: number }>;
  };
  self_summary?: string | null;
  manager_ratings_json?: {
    sections?: Record<string, { score?: number; comment?: string }>;
    competencies?: Array<{ competency_id: number; score: number }>;
  };
  manager_summary?: string | null;
  private_manager_notes?: string | null;
  calculated_score?: number | null;
  final_rating_label?: string | null;
  released_to_employee?: boolean | number;
}

export interface PerfFeedbackItem {
  id: number;
  subject_id?: number;
  subject_name?: string;
  requester_name?: string;
  author_name?: string;
  reviewer_user_id?: number;
  cycle_id?: number | null;
  cycle_name?: string | null;
  relationship_type?: string;
  anonymity_mode?: string;
  min_anonymous_responses?: number;
  due_date?: string | null;
  status?: string;
  strengths?: string;
  growth_areas?: string;
  created_at?: string;
}

export interface PerfUserSkill {
  competency_id: number;
  name: string;
  category: string;
  description?: string;
  self_level?: number;
  manager_level?: number | null;
  target_level?: number;
  evidence_notes?: string;
  verified_by_name?: string | null;
}

export interface PerfLearningGoal {
  id: number;
  plan_id: number;
  title: string;
  description?: string;
  competency_id?: number | null;
  competency_name?: string | null;
  activity_type: string;
  resource_url?: string | null;
  target_date?: string | null;
  progress_pct: number;
  status?: string;
}

export interface PerfDevelopmentPlan {
  id: number;
  user_id: number;
  title: string;
  period_label: string;
  career_aspiration?: string;
  status: string;
  overall_progress_pct: number;
  learning_goals?: PerfLearningGoal[];
}

const toQs = (params: Record<string, any> = {}): string => {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') q.append(k, String(v));
  });
  const s = q.toString();
  return s ? `?${s}` : '';
};

// Metadata & Dashboard
export const getPerformanceMeta = (): Promise<ApiResponse<PerfMeta>> =>
  apiRequest('/performance/meta', { method: 'GET' });

export const getPerformanceDashboard = (): Promise<ApiResponse<any>> =>
  apiRequest('/performance/dashboard', { method: 'GET' });

// 1:1 Check-ins
export const listOneOnOneCheckins = (params: Record<string, any> = {}): Promise<ApiResponse<PerfCheckin[]>> =>
  apiRequest(`/performance/checkins${toQs(params)}`, { method: 'GET' });

export const createOneOnOneCheckin = (data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest('/performance/checkins', { method: 'POST', body: data });

export const updateOneOnOneCheckin = (id: number, data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest(`/performance/checkins/${id}`, { method: 'PUT', body: data });

// KPI Library
export const listKpis = (params: Record<string, any> = {}): Promise<ApiResponse<PerfKpi[]>> =>
  apiRequest(`/performance/kpis${toQs(params)}`, { method: 'GET' });

export const createKpi = (data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest('/performance/kpis', { method: 'POST', body: data });

export const updateKpi = (id: number, data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest(`/performance/kpis/${id}`, { method: 'PUT', body: data });

export const deleteKpi = (id: number): Promise<ApiResponse> =>
  apiRequest(`/performance/kpis/${id}`, { method: 'DELETE' });

// Goals & OKRs
export const listGoals = (params: Record<string, any> = {}): Promise<ApiResponse<PerfGoal[]>> =>
  apiRequest(`/performance/goals${toQs(params)}`, { method: 'GET' });

export const createGoal = (data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest('/performance/goals', { method: 'POST', body: data });

export const updateGoal = (id: number, data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest(`/performance/goals/${id}`, { method: 'PUT', body: data });

export const deleteGoal = (id: number): Promise<ApiResponse> =>
  apiRequest(`/performance/goals/${id}`, { method: 'DELETE' });

export const getGoalCheckins = (id: number): Promise<ApiResponse<any[]>> =>
  apiRequest(`/performance/goals/${id}/checkins`, { method: 'GET' });

export const addGoalCheckin = (id: number, data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest(`/performance/goals/${id}/checkins`, { method: 'POST', body: data });

// Policies, Templates & Review Cycles
export const getPerformancePolicy = (): Promise<ApiResponse<PerfPolicy>> =>
  apiRequest('/performance/policies', { method: 'GET' });

export const updatePerformancePolicy = (data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest('/performance/policies', { method: 'PUT', body: data });

export const listReviewTemplates = (): Promise<ApiResponse<PerfReviewTemplate[]>> =>
  apiRequest('/performance/templates', { method: 'GET' });

export const createReviewTemplate = (data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest('/performance/templates', { method: 'POST', body: data });

export const updateReviewTemplate = (id: number, data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest(`/performance/templates/${id}`, { method: 'PUT', body: data });

export const listReviewCycles = (): Promise<ApiResponse<PerfReviewCycle[]>> =>
  apiRequest('/performance/cycles', { method: 'GET' });

export const createReviewCycle = (data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest('/performance/cycles', { method: 'POST', body: data });

export const updateReviewCycle = (id: number, data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest(`/performance/cycles/${id}`, { method: 'PUT', body: data });

export const launchReviewCycle = (id: number): Promise<ApiResponse> =>
  apiRequest(`/performance/cycles/${id}/launch`, { method: 'POST' });

export const releaseReviewCycle = (id: number): Promise<ApiResponse> =>
  apiRequest(`/performance/cycles/${id}/release`, { method: 'POST' });

// Reviews: Self-Assessment & Manager Review
export const listMyReviews = (): Promise<ApiResponse<PerfReviewItem[]>> =>
  apiRequest('/performance/reviews/my', { method: 'GET' });

export const listTeamReviews = (params: Record<string, any> = {}): Promise<ApiResponse<PerfReviewItem[]>> =>
  apiRequest(`/performance/reviews/team${toQs(params)}`, { method: 'GET' });

export const getReviewDetail = (id: number | string): Promise<ApiResponse<any>> =>
  apiRequest(`/performance/reviews/${id}`, { method: 'GET' });

export const saveSelfAssessment = (id: number | string, data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest(`/performance/reviews/${id}/self`, { method: 'PUT', body: data });

export const saveManagerReview = (id: number | string, data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest(`/performance/reviews/${id}/manager`, { method: 'PUT', body: data });

// Peer Feedback (360 Requests & History)
export const listFeedbackRequests = (): Promise<
  ApiResponse<{ incoming: PerfFeedbackItem[]; outgoing: PerfFeedbackItem[] }>
> => apiRequest('/performance/feedback/requests', { method: 'GET' });

export const createFeedbackRequest = (data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest('/performance/feedback/requests', { method: 'POST', body: data });

export const submitFeedbackRequest = (id: number, data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest(`/performance/feedback/requests/${id}/submit`, { method: 'POST', body: data });

export const declineFeedbackRequest = (id: number): Promise<ApiResponse> =>
  apiRequest(`/performance/feedback/requests/${id}/decline`, { method: 'POST' });

export const getFeedbackHistory = (params: Record<string, any> = {}): Promise<ApiResponse<any>> =>
  apiRequest(`/performance/feedback/history${toQs(params)}`, { method: 'GET' });

// Competencies, Skills Profile & Development Plans
export const listCompetencies = (): Promise<ApiResponse<Array<{ id: number; name: string; category: string }>>> =>
  apiRequest('/performance/competencies', { method: 'GET' });

export const createCompetency = (data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest('/performance/competencies', { method: 'POST', body: data });

export const getUserSkills = (userId?: number | string | null): Promise<ApiResponse<PerfUserSkill[]>> =>
  apiRequest(userId ? `/performance/skills/${userId}` : '/performance/skills', { method: 'GET' });

export const upsertUserSkills = (
  userId: number | string | null | undefined,
  skills: any[]
): Promise<ApiResponse> =>
  apiRequest(userId ? `/performance/skills/${userId}` : '/performance/skills', {
    method: 'PUT',
    body: { skills },
  });

export const listDevelopmentPlans = (
  userId?: number | string | null
): Promise<ApiResponse<PerfDevelopmentPlan[]>> =>
  apiRequest(
    userId ? `/performance/development-plans/${userId}` : '/performance/development-plans',
    { method: 'GET' }
  );

export const createDevelopmentPlan = (
  data: Record<string, any>
): Promise<ApiResponse & { id?: number }> =>
  apiRequest('/performance/development-plans', { method: 'POST', body: data });

export const updateDevelopmentPlan = (id: number, data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest(`/performance/development-plans/${id}`, { method: 'PUT', body: data });

export const addLearningGoal = (planId: number, data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest(`/performance/development-plans/${planId}/learning-goals`, {
    method: 'POST',
    body: data,
  });

export const updateLearningGoal = (goalId: number, data: Record<string, any>): Promise<ApiResponse> =>
  apiRequest(`/performance/learning-goals/${goalId}`, { method: 'PUT', body: data });

export const deleteLearningGoal = (goalId: number): Promise<ApiResponse> =>
  apiRequest(`/performance/learning-goals/${goalId}`, { method: 'DELETE' });

// Reports
export const getPerformanceReportsSummary = (
  params: Record<string, any> = {}
): Promise<ApiResponse<any>> =>
  apiRequest(`/performance/reports/summary${toQs(params)}`, { method: 'GET' });
