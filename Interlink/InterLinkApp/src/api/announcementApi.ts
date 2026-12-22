import { apiRequest, ApiResponse, getApiBaseUrl, resolveTenantMediaUrl } from './apiClient';

export interface AnnouncementAttachment {
  name: string;
  filename?: string;
  url: string;
  size?: number;
  type?: string;
}

export interface AnnouncementItem {
  id: number;
  organization_id?: number;
  company_id?: number;
  created_by: number;
  title: string;
  content: string;
  summary?: string | null;
  category: 'general' | 'news' | 'policy' | 'emergency' | 'event' | 'maintenance' | string;
  priority: 'low' | 'normal' | 'high' | 'urgent' | string;
  status: 'draft' | 'published' | 'scheduled' | 'archived' | string;
  target_type: 'company' | 'department' | 'team' | 'users' | string;
  target_ids?: number[];
  is_pinned: boolean;
  pinned_at?: string | null;
  requires_acknowledgement: boolean;
  acknowledgement_prompt?: string | null;
  allow_comments: boolean;
  publish_at: string;
  expires_at?: string | null;
  attachments?: AnnouncementAttachment[];
  is_archived: boolean;
  archived_at?: string | null;
  creator_name?: string;
  creator_email?: string;
  creator_role?: string;
  archiver_name?: string | null;
  viewed_by_me?: boolean;
  my_first_viewed_at?: string | null;
  my_view_count?: number;
  acknowledged_by_me?: boolean;
  my_acknowledged_at?: string | null;
  views_count?: number;
  acknowledgements_count?: number;
  comments_count?: number;
  is_author?: boolean;
}

export interface AnnouncementStats {
  total_active: number;
  pinned_count: number;
  unacknowledged_count: number;
  urgent_count: number;
  archived_count: number;
}

export interface AnnouncementComment {
  id: number;
  announcement_id: number;
  user_id: number;
  parent_comment_id?: number | null;
  comment_text: string;
  created_at: string;
  author_name?: string;
  author_email?: string;
  author_role?: string;
  author_department?: string | null;
}

export interface AudienceTargetDepartment {
  id: number;
  name: string;
  user_count?: number;
}

export interface AudienceTargetTeam {
  id: number;
  name: string;
  user_count?: number;
}

export interface AudienceTargetUser {
  id: number;
  name: string;
  email?: string;
  role?: string;
  designation?: string;
  department_name?: string | null;
}

export interface AudienceTargetsResponse {
  departments: AudienceTargetDepartment[];
  teams: AudienceTargetTeam[];
  users: AudienceTargetUser[];
}

export interface AcknowledgementReportSummary {
  total_audience: number;
  total_viewed: number;
  view_rate_percentage: number;
  total_acknowledged: number;
  acknowledgement_rate_percentage: number;
  pending_acknowledgements: number;
}

export interface AcknowledgementReportAudienceItem {
  user_id: number;
  name: string;
  email?: string;
  department_name?: string | null;
  team_name?: string | null;
  status: 'acknowledged' | 'viewed' | 'not_viewed' | string;
  first_viewed_at?: string | null;
  view_count?: number;
  acknowledged_at?: string | null;
  acknowledgement_note?: string | null;
}

export interface AcknowledgementReportResponse {
  announcement: AnnouncementItem;
  summary: AcknowledgementReportSummary;
  audience: AcknowledgementReportAudienceItem[];
}

export const resolveAnnouncementAttachmentUrl = async (url?: string): Promise<string> => {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  const apiBase = await getApiBaseUrl();
  const rootBase = apiBase.replace(/\/api\/?$/, '');
  return resolveTenantMediaUrl(url, rootBase);
};

export const getAnnouncements = async (
  params: {
    is_archived?: boolean;
    only_pinned?: boolean;
    only_unacknowledged?: boolean;
    category?: string;
    priority?: string;
    search?: string;
    status?: string;
  } = {}
): Promise<ApiResponse<any> & { announcements?: AnnouncementItem[] }> => {
  const query = new URLSearchParams();
  if (params.is_archived !== undefined) query.append('is_archived', String(params.is_archived));
  if (params.only_pinned !== undefined) query.append('only_pinned', String(params.only_pinned));
  if (params.only_unacknowledged !== undefined) {
    query.append('only_unacknowledged', String(params.only_unacknowledged));
  }
  if (params.category && params.category !== 'all') query.append('category', params.category);
  if (params.priority && params.priority !== 'all') query.append('priority', params.priority);
  if (params.search && params.search.trim()) query.append('search', params.search.trim());
  if (params.status) query.append('status', params.status);

  const qs = query.toString();
  return apiRequest(`/announcements${qs ? `?${qs}` : ''}`, { method: 'GET' });
};

export const getAnnouncementStats = async (): Promise<
  ApiResponse<any> & { stats?: AnnouncementStats }
> => {
  return apiRequest('/announcements/stats', { method: 'GET' });
};

export const getAnnouncementById = async (
  id: number
): Promise<ApiResponse<any> & { announcement?: AnnouncementItem }> => {
  return apiRequest(`/announcements/${id}`, { method: 'GET' });
};

export const createAnnouncement = async (
  data: FormData | Record<string, any>
): Promise<ApiResponse<any> & { announcement?: AnnouncementItem }> => {
  return apiRequest('/announcements', {
    method: 'POST',
    body: data,
  });
};

export const updateAnnouncement = async (
  id: number,
  data: FormData | Record<string, any>
): Promise<ApiResponse<any> & { announcement?: AnnouncementItem }> => {
  return apiRequest(`/announcements/${id}`, {
    method: 'PUT',
    body: data,
  });
};

export const deleteAnnouncement = async (id: number): Promise<ApiResponse> => {
  return apiRequest(`/announcements/${id}`, { method: 'DELETE' });
};

export const togglePinAnnouncement = async (
  id: number,
  is_pinned: boolean
): Promise<ApiResponse<any> & { announcement?: AnnouncementItem }> => {
  return apiRequest(`/announcements/${id}/pin`, {
    method: 'PATCH',
    body: { is_pinned },
  });
};

export const toggleArchiveAnnouncement = async (
  id: number,
  is_archived: boolean
): Promise<ApiResponse<any> & { announcement?: AnnouncementItem }> => {
  return apiRequest(`/announcements/${id}/archive`, {
    method: 'PATCH',
    body: { is_archived },
  });
};

export const recordAnnouncementView = async (
  id: number
): Promise<ApiResponse<any> & { views_count?: number }> => {
  return apiRequest(`/announcements/${id}/view`, { method: 'POST' });
};

export const recordBatchAnnouncementViews = async (
  ids: number[]
): Promise<ApiResponse<any> & { count?: number }> => {
  return apiRequest('/announcements/batch-views', {
    method: 'POST',
    body: { ids },
  });
};

export const acknowledgeAnnouncement = async (
  id: number,
  data: { note?: string } = {}
): Promise<ApiResponse> => {
  return apiRequest(`/announcements/${id}/acknowledge`, {
    method: 'POST',
    body: data,
  });
};

export const getAcknowledgementReport = async (
  id: number
): Promise<ApiResponse<any> & { report?: AcknowledgementReportResponse }> => {
  return apiRequest(`/announcements/${id}/acknowledgements`, { method: 'GET' });
};

export const getAnnouncementComments = async (
  id: number
): Promise<ApiResponse<any> & { comments?: AnnouncementComment[] }> => {
  return apiRequest(`/announcements/${id}/comments`, { method: 'GET' });
};

export const addAnnouncementComment = async (
  id: number,
  data: { comment_text: string; parent_comment_id?: number | null }
): Promise<ApiResponse<any> & { comment?: AnnouncementComment }> => {
  return apiRequest(`/announcements/${id}/comments`, {
    method: 'POST',
    body: data,
  });
};

export const deleteAnnouncementComment = async (commentId: number): Promise<ApiResponse> => {
  return apiRequest(`/announcements/comments/${commentId}`, { method: 'DELETE' });
};

export const getAudienceTargets = async (): Promise<
  ApiResponse<any> & { targets?: AudienceTargetsResponse }
> => {
  return apiRequest('/announcements/targets', { method: 'GET' });
};
