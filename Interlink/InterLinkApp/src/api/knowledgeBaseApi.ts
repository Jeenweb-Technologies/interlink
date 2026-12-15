import { apiRequest, ApiResponse } from './apiClient';

export interface KbCategory {
  id: number;
  name: string;
  slug?: string;
  description?: string;
  color?: string;
  icon?: string;
  article_count?: number;
}

export interface KbCollection {
  id: number;
  name: string;
  slug?: string;
  description?: string;
  cover_color?: string;
  icon?: string;
  owner_name?: string;
  article_count?: number;
}

export interface KbTemplate {
  id: number;
  name: string;
  description?: string;
  article_type?: 'article' | 'faq' | string;
  content_html?: string;
  faq_items?: KbFaqItem[] | null;
  default_tags?: string[];
  default_priority?: string;
  default_category_id?: number | null;
}

export interface KbLabel {
  name: string;
  color?: string;
}

export interface KbAclTarget {
  target_type: 'department' | 'user_type' | 'user' | string;
  target_id: number;
  access_level?: string;
}

export interface KbFaqItem {
  question: string;
  answer: string;
}

export interface KbArticleVersion {
  id: number;
  version_number: number;
  title?: string;
  content_html?: string;
  content_text?: string;
  status_snapshot?: string;
  change_summary?: string;
  editor_name?: string;
  created_at?: string;
}

export interface KbFeedbackItem {
  id: number;
  user_id?: number;
  user_name?: string;
  is_helpful: boolean | number;
  reason_code?: string;
  comment?: string;
  is_resolved?: boolean | number;
  created_at?: string;
}

export interface KbStaleAlert {
  id: number;
  article_id: number;
  alert_type: string;
  message?: string;
  status: string;
  title?: string;
  category_name?: string;
  owner_name?: string;
  triggered_at?: string;
}

export interface KbArticle {
  id: number;
  slug?: string;
  title: string;
  summary?: string;
  article_type?: 'article' | 'faq' | string;
  category_id?: number | null;
  category_name?: string;
  category_color?: string;
  owner_id?: number | null;
  owner_name?: string;
  owner_email?: string;
  priority?: 'low' | 'medium' | 'high' | 'urgent' | string;
  status?: 'draft' | 'in_review' | 'changes_requested' | 'published' | 'archived' | string;
  visibility?: 'organization' | 'company' | 'department' | 'user_types' | 'restricted' | string;
  is_pinned?: boolean | number;
  is_stale?: boolean | number;
  is_review_due_soon?: boolean | number;
  tags?: string[];
  labels?: Array<KbLabel | string>;
  faq_items?: KbFaqItem[] | null;
  content_html?: string;
  content_text?: string;
  current_version?: number;
  published_version?: number;
  displayed_version?: number;
  view_count?: number;
  helpful_count?: number;
  not_helpful_count?: number;
  review_interval_days?: number;
  next_review_date?: string | null;
  updated_at?: string;
  published_at?: string;
}

export interface KbHomeStats {
  openStaleAlerts?: number;
  pendingReviews?: number;
  canWrite?: boolean;
  canReview?: boolean;
  canManageTaxonomy?: boolean;
}

export interface KbHomeResponse {
  success: boolean;
  stats?: KbHomeStats;
  categories?: KbCategory[];
  collections?: KbCollection[];
  pinned?: KbArticle[];
  popular?: KbArticle[];
  recent?: KbArticle[];
  faqs?: KbArticle[];
}

export interface KbArticleDetailResponse {
  success: boolean;
  message?: string;
  article?: KbArticle;
  collections?: KbCollection[];
  permissions?: KbAclTarget[];
  feedback?: KbFeedbackItem[];
  versions?: KbArticleVersion[];
  stale_alerts?: KbStaleAlert[];
  my_feedback?: {
    is_helpful: boolean | number;
    reason_code?: string;
    comment?: string;
  } | null;
  capabilities?: {
    canEdit?: boolean;
    canReview?: boolean;
    canDelete?: boolean;
  };
}

export interface KbReviewItem {
  id: number;
  article_id: number;
  article_title?: string;
  title?: string;
  priority?: string;
  category_name?: string;
  version_number?: number;
  submission_note?: string;
  status: string;
  submitter_name?: string;
  submitted_by_name?: string;
  requester_name?: string;
  comments_count?: number;
  created_at?: string;
}

export interface KbReviewComment {
  id: number;
  author_name?: string;
  section_ref?: string | null;
  comment_text: string;
  is_resolved?: boolean | number;
  created_at?: string;
}

export interface KbReviewDetailResponse {
  success?: boolean;
  review?: KbReviewItem & { current_title?: string };
  submittedVersion?: KbArticleVersion;
  publishedVersion?: KbArticleVersion | null;
  comments?: KbReviewComment[];
}

const buildHeaders = (companyId?: number): Record<string, string> | undefined =>
  companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined;

export const fetchKbHome = async (
  companyId?: number
): Promise<ApiResponse & KbHomeResponse> => {
  return apiRequest('/kb/home', {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const searchKbArticlesApi = async (
  params?: {
    q?: string;
    categoryId?: string | number;
    collectionId?: string | number;
    articleType?: string;
    priority?: string;
    status?: string;
    includeDrafts?: string;
    tag?: string;
    ownerId?: string | number;
    staleOnly?: string;
    sort?: string;
    limit?: number;
  },
  companyId?: number
): Promise<ApiResponse & { articles?: KbArticle[]; total?: number }> => {
  const qp: string[] = [];
  if (params?.q) qp.push(`q=${encodeURIComponent(params.q)}`);
  if (params?.categoryId) qp.push(`categoryId=${encodeURIComponent(String(params.categoryId))}`);
  if (params?.collectionId) qp.push(`collectionId=${encodeURIComponent(String(params.collectionId))}`);
  if (params?.articleType && params.articleType !== 'all') {
    qp.push(`articleType=${encodeURIComponent(params.articleType)}`);
  }
  if (params?.priority && params.priority !== 'all') {
    qp.push(`priority=${encodeURIComponent(params.priority)}`);
  }
  if (params?.status) qp.push(`status=${encodeURIComponent(params.status)}`);
  if (params?.includeDrafts) qp.push(`includeDrafts=${encodeURIComponent(params.includeDrafts)}`);
  if (params?.tag) qp.push(`tag=${encodeURIComponent(params.tag)}`);
  if (params?.ownerId) qp.push(`ownerId=${encodeURIComponent(String(params.ownerId))}`);
  if (params?.staleOnly) qp.push(`staleOnly=${encodeURIComponent(params.staleOnly)}`);
  if (params?.sort) qp.push(`sort=${encodeURIComponent(params.sort)}`);
  if (params?.limit) qp.push(`limit=${encodeURIComponent(String(params.limit))}`);
  const query = qp.length > 0 ? `?${qp.join('&')}` : '';

  return apiRequest(`/kb/search${query}`, {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const fetchKbTemplatesApi = async (
  companyId?: number
): Promise<ApiResponse & { templates?: KbTemplate[] }> => {
  return apiRequest('/kb/templates', {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const fetchKbArticleById = async (
  id: number | string,
  trackView: boolean = true,
  companyId?: number
): Promise<ApiResponse & KbArticleDetailResponse> => {
  const query = trackView ? '' : '?trackView=false';
  return apiRequest(`/kb/articles/${id}${query}`, {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const fetchKbArticleVersionApi = async (
  id: number | string,
  versionNumber: number | string,
  companyId?: number
): Promise<ApiResponse & { version?: KbArticleVersion }> => {
  return apiRequest(`/kb/articles/${id}/versions/${versionNumber}`, {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const restoreKbArticleVersionApi = async (
  id: number | string,
  versionNumber: number | string,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/kb/articles/${id}/versions/${versionNumber}/restore`, {
    method: 'POST',
    body: {},
    headers: buildHeaders(companyId),
  });
};

export const createKbCategoryApi = async (
  payload: { name: string; description?: string; color?: string; icon?: string },
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest('/kb/categories', {
    method: 'POST',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const createKbCollectionApi = async (
  payload: { name: string; description?: string; cover_color?: string },
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest('/kb/collections', {
    method: 'POST',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const createKbArticleApi = async (
  payload: Record<string, any>,
  companyId?: number
): Promise<ApiResponse & { id?: number }> => {
  return apiRequest('/kb/articles', {
    method: 'POST',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const updateKbArticleApi = async (
  id: number | string,
  payload: Record<string, any>,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/kb/articles/${id}`, {
    method: 'PUT',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const archiveKbArticleApi = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/kb/articles/${id}/archive`, {
    method: 'POST',
    body: {},
    headers: buildHeaders(companyId),
  });
};

export const restoreKbArticleApi = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/kb/articles/${id}/restore`, {
    method: 'POST',
    body: {},
    headers: buildHeaders(companyId),
  });
};

export const submitKbFeedbackApi = async (
  id: number | string,
  payload: { is_helpful: boolean; reason_code?: string; comment?: string },
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/kb/articles/${id}/feedback`, {
    method: 'POST',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const resolveKbFeedbackApi = async (
  feedbackId: number | string,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/kb/feedback/${feedbackId}/resolve`, {
    method: 'PATCH',
    body: {},
    headers: buildHeaders(companyId),
  });
};

export const generateKbShareLinkApi = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse & { shareUrl?: string; warning?: string }> => {
  return apiRequest(`/kb/articles/${id}/share-link`, {
    method: 'POST',
    body: { channel: 'copy_link' },
    headers: buildHeaders(companyId),
  });
};

export const shareKbArticleEmailApi = async (
  id: number | string,
  payload: {
    recipients: string[];
    subject?: string;
    note?: string;
    include_excerpt?: boolean;
  },
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/kb/articles/${id}/email-share`, {
    method: 'POST',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const fetchKbReviewQueueApi = async (
  params: { status?: string } | number = {},
  maybeCompanyId?: number
): Promise<ApiResponse & { reviews?: KbReviewItem[]; canReview?: boolean }> => {
  const companyId = typeof params === 'number' ? params : maybeCompanyId;
  const status = typeof params === 'object' ? params.status : undefined;
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  return apiRequest(`/kb/reviews${qs}`, {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const fetchKbReviewDetailApi = async (
  reviewId: number | string,
  companyId?: number
): Promise<ApiResponse & KbReviewDetailResponse> => {
  return apiRequest(`/kb/reviews/${reviewId}`, {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const approveKbReviewApi = async (
  reviewId: number | string,
  decisionNote?: string | number,
  maybeCompanyId?: number
): Promise<ApiResponse> => {
  const companyId = typeof decisionNote === 'number' ? decisionNote : maybeCompanyId;
  const note = typeof decisionNote === 'string' && decisionNote.trim() ? decisionNote.trim() : 'Approved and published';
  return apiRequest(`/kb/reviews/${reviewId}/approve`, {
    method: 'POST',
    body: { decision_note: note },
    headers: buildHeaders(companyId),
  });
};

export const requestKbReviewChangesApi = async (
  reviewId: number | string,
  decisionNote: string,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/kb/reviews/${reviewId}/request-changes`, {
    method: 'POST',
    body: { decision_note: decisionNote },
    headers: buildHeaders(companyId),
  });
};

export const addKbReviewCommentApi = async (
  reviewId: number | string,
  payload: { comment_text: string; section_ref?: string | null },
  companyId?: number
): Promise<ApiResponse & { comment?: KbReviewComment }> => {
  return apiRequest(`/kb/reviews/${reviewId}/comments`, {
    method: 'POST',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const resolveKbReviewCommentApi = async (
  commentId: number | string,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/kb/reviews/comments/${commentId}/resolve`, {
    method: 'PATCH',
    body: {},
    headers: buildHeaders(companyId),
  });
};

export const fetchKbStaleAlertsApi = async (
  companyId?: number
): Promise<ApiResponse & { alerts?: KbStaleAlert[] }> => {
  return apiRequest('/kb/stale-alerts?scope=all', {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const triggerKbStaleScanApi = async (
  companyId?: number
): Promise<ApiResponse & { alertsCreated?: number }> => {
  return apiRequest('/kb/stale-alerts/scan', {
    method: 'POST',
    body: {},
    headers: buildHeaders(companyId),
  });
};

export const snoozeKbStaleAlertApi = async (
  id: number | string,
  days: number = 7,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/kb/stale-alerts/${id}/snooze`, {
    method: 'POST',
    body: { days },
    headers: buildHeaders(companyId),
  });
};

export const resolveKbStaleAlertApi = async (
  id: number | string,
  data: Record<string, any> = {},
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/kb/stale-alerts/${id}/resolve`, {
    method: 'POST',
    body: data,
    headers: buildHeaders(companyId),
  });
};
