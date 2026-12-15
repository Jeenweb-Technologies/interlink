import { apiRequest, ApiResponse, getApiBaseUrl } from './apiClient';
import { AudienceTargetsResponse } from './announcementApi';

export type PollType = 'poll' | 'survey' | 'form' | string;

export type PollQuestionType =
  | 'single_choice'
  | 'multiple_choice'
  | 'rating'
  | 'likert_scale'
  | 'yes_no'
  | 'short_text'
  | 'long_text'
  | 'dropdown'
  | 'number'
  | 'date';

export interface PollConditionalLogic {
  depends_on_question_id?: number | string;
  operator?: 'equals' | 'not_equals' | 'contains' | string;
  value?: string;
}

export interface PollQuestionItem {
  id: number | string;
  poll_id?: number;
  question_order?: number;
  question_text: string;
  description?: string | null;
  question_type: PollQuestionType;
  is_required: boolean;
  options?: string[];
  rating_scale?: number | null;
  min_value?: number | null;
  max_value?: number | null;
  validation_rules?: Record<string, any>;
  conditional_logic?: PollConditionalLogic | null;
}

export interface PollMyAnswer {
  selected_options?: string[];
  text_value?: string | null;
  number_value?: number | null;
  date_value?: string | null;
}

export interface PollItem {
  id: number;
  organization_id?: number;
  company_id?: number;
  created_by: number;
  creator_name?: string;
  creator_email?: string;
  creator_role?: string;
  type: PollType;
  title: string;
  description?: string | null;
  category: string;
  status: 'draft' | 'published' | 'closed' | 'archived' | string;
  effective_status?: 'draft' | 'published' | 'closed' | 'archived' | string;
  response_mode: 'identified' | 'anonymous' | string;
  anonymity_notice?: string | null;
  target_type: 'company' | 'department' | 'team' | 'users' | string;
  target_ids?: number[];
  start_at?: string | null;
  end_at?: string | null;
  is_response_limit_enabled?: boolean;
  max_responses_per_user?: number;
  max_total_responses?: number | null;
  results_visibility?: 'creator_only' | 'respondents_after_vote' | 'public_immediate' | string;
  allow_comments?: boolean;
  is_pinned?: boolean;
  reminders_enabled?: boolean;
  reminder_frequency_days?: number;
  retention_policy?: string;
  questions_count?: number;
  responses_count?: number;
  has_voted?: boolean;
  is_author?: boolean;
  is_expired?: boolean;
  is_quota_reached?: boolean;
  is_targeted?: boolean;
  questions?: PollQuestionItem[];
  my_answers?: Record<string, PollMyAnswer>;
  created_at?: string;
}

export interface PollStats {
  total_active: number;
  pending_my_response: number;
  my_participations: number;
  my_created: number;
}

export interface PollAnswerPayload {
  question_id: number | string;
  selected_options?: string[];
  text_value?: string | null;
  number_value?: number | null;
  date_value?: string | null;
}

export interface PollResultBreakdownItem {
  label: string;
  count: number;
  percentage: number;
}

export interface PollResultQuestionSummary {
  id: number;
  question_text: string;
  question_type: PollQuestionType;
  total_answers: number;
  average_score?: number | string | null;
  breakdown?: PollResultBreakdownItem[];
  recent_texts?: string[];
}

export interface PollIndividualResponseRow {
  id: number;
  respondent: string;
  email?: string;
  department?: string;
  time_spent_seconds?: number;
  submitted_at: string;
}

export interface PollResultsResponse {
  poll: PollItem;
  total_responses: number;
  avg_time_spent_seconds?: number;
  questions: PollResultQuestionSummary[];
  individual_responses?: PollIndividualResponseRow[];
}

export const getPolls = async (
  params: {
    scope?: string;
    type?: string;
    status?: string;
    category?: string;
    search?: string;
  } = {}
): Promise<ApiResponse<any> & { polls?: PollItem[] }> => {
  const query = new URLSearchParams();
  if (params.scope) query.append('scope', params.scope);
  if (params.type && params.type !== 'all') query.append('type', params.type);
  if (params.status && params.status !== 'all') query.append('status', params.status);
  if (params.category && params.category !== 'all') query.append('category', params.category);
  if (params.search && params.search.trim()) query.append('search', params.search.trim());
  const qs = query.toString();
  return apiRequest(`/polls${qs ? `?${qs}` : ''}`, { method: 'GET' });
};

export const getPollStats = async (): Promise<
  ApiResponse<any> & { stats?: PollStats }
> => {
  return apiRequest('/polls/stats', { method: 'GET' });
};

export const getPollById = async (
  id: number
): Promise<ApiResponse<any> & { poll?: PollItem }> => {
  return apiRequest(`/polls/${id}`, { method: 'GET' });
};

export const createPoll = async (
  data: Record<string, any>
): Promise<ApiResponse<any> & { poll?: PollItem }> => {
  return apiRequest('/polls', {
    method: 'POST',
    body: data,
  });
};

export const updatePoll = async (
  id: number,
  data: Record<string, any>
): Promise<ApiResponse<any> & { poll?: PollItem }> => {
  return apiRequest(`/polls/${id}`, {
    method: 'PUT',
    body: data,
  });
};

export const deletePoll = async (id: number): Promise<ApiResponse> => {
  return apiRequest(`/polls/${id}`, { method: 'DELETE' });
};

export const submitPollResponse = async (
  id: number,
  data: { answers: PollAnswerPayload[]; time_spent_seconds?: number }
): Promise<ApiResponse<any> & { result?: any }> => {
  return apiRequest(`/polls/${id}/submit`, {
    method: 'POST',
    body: data,
  });
};

export const getPollResults = async (
  id: number
): Promise<ApiResponse<any> & { results?: PollResultsResponse }> => {
  return apiRequest(`/polls/${id}/results`, { method: 'GET' });
};

export const exportPollResults = async (
  id: number,
  format: 'json' | 'csv' = 'json'
): Promise<ApiResponse<any> & { export?: any }> => {
  return apiRequest(`/polls/${id}/export?format=${format}`, { method: 'GET' });
};

export const buildPollCsvExportUrl = async (id: number): Promise<string> => {
  const apiBase = await getApiBaseUrl();
  return `${apiBase}/polls/${id}/export?format=csv`;
};

export const togglePollStatus = async (
  id: number,
  status: 'published' | 'closed' | string
): Promise<ApiResponse<any> & { poll?: PollItem }> => {
  return apiRequest(`/polls/${id}/status`, {
    method: 'PATCH',
    body: { status },
  });
};

export const togglePinPoll = async (
  id: number,
  is_pinned: boolean
): Promise<ApiResponse<any> & { poll?: PollItem }> => {
  return apiRequest(`/polls/${id}/pin`, {
    method: 'PATCH',
    body: { is_pinned },
  });
};

export const purgeExpiredResponses = async (id: number): Promise<ApiResponse> => {
  return apiRequest(`/polls/${id}/purge`, { method: 'POST' });
};

export const getAudienceTargets = async (): Promise<
  ApiResponse<any> & { targets?: AudienceTargetsResponse }
> => {
  return apiRequest('/polls/targets', { method: 'GET' });
};
