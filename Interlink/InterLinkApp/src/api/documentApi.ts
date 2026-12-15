import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiRequest, ApiResponse, getApiBaseUrl } from './apiClient';
import { getDeviceId } from '../utils/device';

export interface DocSpace {
  id: number;
  name: string;
  space_type: 'personal' | 'department' | 'team' | 'project' | string;
  description?: string;
  department_id?: number | null;
  team_id?: number | null;
  project_id?: number | null;
  doc_count?: number;
}

export interface DocFolder {
  id: number;
  space_id: number;
  parent_folder_id?: number | null;
  name: string;
  doc_count?: number;
  subfolder_count?: number;
  created_by_name?: string;
  created_at?: string;
  updated_at?: string;
}

export interface DocBreadcrumb {
  id: number;
  name: string;
}

export interface DocItem {
  id: number;
  doc_code?: string;
  title: string;
  description?: string;
  original_filename?: string;
  extension?: string;
  mime_type?: string;
  size_bytes?: number;
  sha256_hash?: string;
  space_id?: number;
  folder_id?: number | null;
  classification_key?: 'public' | 'internal' | 'confidential' | 'highly_confidential' | 'restricted' | string;
  priority?: 'low' | 'medium' | 'high' | 'urgent' | string;
  scan_status?: 'pending' | 'clean' | 'unsupported' | 'infected' | string;
  scan_detail?: string;
  status?: string;
  is_archived?: boolean | number;
  is_encrypted?: boolean | number;
  is_preview_supported?: boolean | number;
  is_under_legal_hold?: boolean | number;
  current_version?: number;
  current_version_id?: number;
  version_number?: string | number;
  retention_policy_id?: number | null;
  expires_at?: string | null;
  custom_metadata?: Record<string, any>;
  labels?: string[];
  owner_id?: number;
  owner_name?: string;
  owner_email?: string;
  space_name?: string;
  folder_name?: string;
  updated_at?: string;
  created_at?: string;
  deleted_at?: string | null;
}

export interface DocQuotaSummary {
  space_used_bytes?: number;
  tenant_used_bytes?: number;
  space_quota_bytes?: number;
  policy?: {
    max_storage_bytes?: number;
    max_file_size_bytes?: number;
  };
}

export interface DocCounts {
  active_count?: number;
  archived_count?: number;
  trash_count?: number;
}

export interface DocVersionItem {
  id: number;
  version_number: number;
  original_filename?: string;
  size_bytes?: number;
  revision_notes?: string;
  uploaded_by_name?: string;
  scan_status?: string;
  is_current?: boolean | number;
  created_at?: string;
}

export interface DocCommentItem {
  id: number;
  body: string;
  author_name?: string;
  page_number?: number | null;
  is_resolved?: boolean | number;
  created_at?: string;
}

export interface DocShareLinkItem {
  id: number;
  token?: string;
  share_url?: string;
  link_type?: string;
  recipient_email?: string | null;
  view_count?: number;
  max_views?: number | null;
  allow_download?: boolean | number;
  require_otp_mfa?: boolean | number;
  expires_at?: string | null;
  revoked_at?: string | null;
  created_at?: string;
}

export interface DocApprovalStep {
  id: number;
  step_order: number;
  step_label?: string;
  status: string;
  approver_id?: number;
  approver_name?: string;
  decision_note?: string | null;
}

export interface DocApprovalWorkflow {
  id: number;
  document_id: number;
  document_title?: string;
  doc_code?: string;
  classification_key?: string;
  status: 'pending' | 'approved' | 'rejected' | 'changes_requested' | string;
  requester_name?: string;
  submitted_by_name?: string;
  current_step?: number;
  total_steps?: number;
  steps?: DocApprovalStep[];
  created_at?: string;
}

export interface DocPrincipalDirectory {
  users: Array<{ id: number; name: string; email?: string }>;
  departments: Array<{ id: number; name: string }>;
  teams: Array<{ id: number; name: string }>;
  projects: Array<{ id: number; name: string }>;
  userTypes: Array<{ id: number; name: string }>;
}

export interface DocPermissionGrant {
  id: number;
  principal_type: 'user' | 'department' | 'team' | 'project' | 'user_type' | string;
  principal_id: number;
  user_name?: string;
  user_email?: string;
  department_name?: string;
  team_name?: string;
  project_name?: string;
  user_type_name?: string;
  expires_at?: string | null;
  permissions?: Record<string, boolean>;
  [key: string]: any;
}

export interface DocClassificationPolicy {
  level_key: string;
  display_name: string;
  description?: string;
  require_watermark?: boolean | number;
  allow_download_default?: boolean | number;
  allow_print_default?: boolean | number;
  allow_copy_default?: boolean | number;
  allow_external_share?: boolean | number;
  require_mfa_view?: boolean | number;
  require_mfa_download?: boolean | number;
  force_rendered_preview_only?: boolean | number;
  require_managed_device?: boolean | number;
}

export interface DocWatermarkPolicy {
  enabled: boolean | number;
  template_text: string;
  privacy_mask_email?: boolean | number;
  privacy_mask_ip?: boolean | number;
  privacy_hide_employee_id?: boolean | number;
  opacity_percent?: number;
  rotation_deg?: number;
  font_size_px?: number;
  color_hex?: string;
  density?: string;
}

export interface DocAccessRequestItem {
  id: number;
  document_id: number;
  document_title?: string;
  doc_code?: string;
  classification_key?: string;
  requester_name?: string;
  requester_email?: string;
  owner_name?: string;
  justification?: string;
  status: string;
  created_at?: string;
}

export interface DocRetentionPolicy {
  id: number;
  name: string;
  scope_type?: string;
  scope_value?: string;
  retention_days: number;
  post_retention_action?: string;
}

export interface DocLegalHold {
  id: number;
  matter_name: string;
  case_reference?: string;
  reason?: string;
  status: string;
  created_at?: string;
}

export interface DocAuditLogItem {
  id: number;
  actor_name?: string;
  action: string;
  outcome: string;
  doc_code?: string;
  document_title?: string;
  classification_key?: string;
  device_trust_status?: string;
  ip_address?: string;
  metadata?: any;
  created_at?: string;
}

export interface DocSecurityAlert {
  id: number;
  severity: string;
  status: string;
  rule_type?: string;
  summary?: string;
  actor_name?: string;
  user_id?: number;
  document_title?: string;
  created_at?: string;
}

export interface DocDlpPolicy {
  id: number;
  rule_key?: string;
  display_name?: string;
  description?: string;
  is_enabled?: boolean | number;
  severity?: string;
  action_mode?: string;
}

const buildHeaders = (companyId?: number): Record<string, string> | undefined =>
  companyId ? { 'x-company-id': String(companyId), 'company-id': String(companyId) } : undefined;

export const fetchDocumentOverview = async (
  companyId?: number
): Promise<
  ApiResponse & {
    spaces?: DocSpace[];
    quota?: DocQuotaSummary;
    counts?: DocCounts;
  }
> => {
  return apiRequest('/documents/overview', {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const fetchSharedWithMe = async (
  companyId?: number
): Promise<ApiResponse & { documents?: DocItem[] }> => {
  return apiRequest('/documents/shared-with-me', {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const fetchPrincipalDirectoryApi = async (
  companyId?: number
): Promise<ApiResponse & { directory?: DocPrincipalDirectory }> => {
  return apiRequest('/documents/principals', {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const browseDocSpace = async (
  spaceId: number | null,
  params?: {
    folderId?: number | null;
    viewMode?: 'active' | 'archived' | 'trash';
    q?: string;
    classification?: string;
    priority?: string;
    label?: string;
    mimeGroup?: string;
  },
  companyId?: number
): Promise<
  ApiResponse & {
    folders?: DocFolder[];
    documents?: DocItem[];
    breadcrumbs?: DocBreadcrumb[];
    quota?: DocQuotaSummary;
  }
> => {
  const qp: string[] = [];
  if (params?.folderId) qp.push(`folderId=${params.folderId}`);
  if (params?.viewMode) qp.push(`viewMode=${encodeURIComponent(params.viewMode)}`);
  if (params?.q) qp.push(`q=${encodeURIComponent(params.q)}`);
  if (params?.classification) qp.push(`classification=${encodeURIComponent(params.classification)}`);
  if (params?.priority) qp.push(`priority=${encodeURIComponent(params.priority)}`);
  if (params?.label) qp.push(`label=${encodeURIComponent(params.label)}`);
  if (params?.mimeGroup) qp.push(`mimeGroup=${encodeURIComponent(params.mimeGroup)}`);
  const query = qp.length > 0 ? `?${qp.join('&')}` : '';
  const path = spaceId ? `/documents/spaces/${spaceId}/browse${query}` : `/documents/browse${query}`;

  return apiRequest(path, {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const searchDocumentsApi = async (
  params?: {
    q?: string;
    classification?: string;
    priority?: string;
    label?: string;
    mimeGroup?: string;
    viewMode?: string;
    dateFrom?: string;
    dateTo?: string;
  },
  companyId?: number
): Promise<ApiResponse & { documents?: DocItem[] }> => {
  const qp: string[] = [];
  if (params?.q) qp.push(`q=${encodeURIComponent(params.q)}`);
  if (params?.classification) qp.push(`classification=${encodeURIComponent(params.classification)}`);
  if (params?.priority) qp.push(`priority=${encodeURIComponent(params.priority)}`);
  if (params?.label) qp.push(`label=${encodeURIComponent(params.label)}`);
  if (params?.mimeGroup) qp.push(`mimeGroup=${encodeURIComponent(params.mimeGroup)}`);
  if (params?.viewMode) qp.push(`viewMode=${encodeURIComponent(params.viewMode)}`);
  if (params?.dateFrom) qp.push(`dateFrom=${encodeURIComponent(params.dateFrom)}`);
  if (params?.dateTo) qp.push(`dateTo=${encodeURIComponent(params.dateTo)}`);
  const query = qp.length > 0 ? `?${qp.join('&')}` : '';

  return apiRequest(`/documents/search${query}`, {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const createDocFolderApi = async (
  payload: { spaceId: number; parentFolderId?: number | null; name: string },
  companyId?: number
): Promise<ApiResponse & { folder?: DocFolder }> => {
  return apiRequest('/documents/folders', {
    method: 'POST',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const renameDocFolderApi = async (
  folderId: number,
  name: string,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/folders/${folderId}/rename`, {
    method: 'PUT',
    body: { name },
    headers: buildHeaders(companyId),
  });
};

export const moveDocFolderApi = async (
  folderId: number,
  targetParentFolderId: number | null,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/folders/${folderId}/move`, {
    method: 'PUT',
    body: { targetParentFolderId },
    headers: buildHeaders(companyId),
  });
};

export const deleteDocFolderApi = async (
  folderId: number,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/folders/${folderId}`, {
    method: 'DELETE',
    headers: buildHeaders(companyId),
  });
};

export const createDocumentTeamApi = async (
  payload: { name: string; description?: string },
  companyId?: number
): Promise<ApiResponse & { spaceId?: number }> => {
  return apiRequest('/documents/teams', {
    method: 'POST',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const fetchStoragePoliciesApi = async (
  companyId?: number
): Promise<ApiResponse & { policies?: any[] }> => {
  return apiRequest('/documents/policies/storage', {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const upsertStoragePolicyApi = async (
  payload: {
    scopeType: string;
    maxStorageBytes: number;
    maxFileSizeBytes: number;
    blockedExtensions: string[];
    allowedExtensions: string[];
    unsupportedHandlingMode: string;
  },
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest('/documents/policies/storage', {
    method: 'PUT',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const fetchClassificationPoliciesApi = async (
  companyId?: number
): Promise<ApiResponse & { policies?: DocClassificationPolicy[] }> => {
  return apiRequest('/documents/policies/classifications', {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const updateClassificationPolicyApi = async (
  levelKey: string,
  payload: Partial<DocClassificationPolicy>,
  companyId?: number
): Promise<ApiResponse & { policies?: DocClassificationPolicy[] }> => {
  return apiRequest(`/documents/policies/classifications/${encodeURIComponent(levelKey)}`, {
    method: 'PUT',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const fetchWatermarkPolicyApi = async (
  companyId?: number
): Promise<ApiResponse & { policy?: DocWatermarkPolicy }> => {
  return apiRequest('/documents/policies/watermark', {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const updateWatermarkPolicyApi = async (
  payload: Partial<DocWatermarkPolicy>,
  companyId?: number
): Promise<ApiResponse & { policy?: DocWatermarkPolicy }> => {
  return apiRequest('/documents/policies/watermark', {
    method: 'PUT',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const uploadDocumentsBatchApi = async (
  formData: FormData,
  companyId?: number
): Promise<ApiResponse & { uploaded?: any[]; rejected?: Array<{ filename: string; message: string }> }> => {
  return apiRequest('/documents/upload-batch', {
    method: 'POST',
    body: formData,
    headers: buildHeaders(companyId),
  });
};

export const fetchDocumentDetail = async (
  id: number | string,
  companyId?: number
): Promise<
  ApiResponse & {
    document?: DocItem;
    permissions?: Record<string, boolean>;
    policy?: DocClassificationPolicy;
    code?: string;
    documentPreviewMeta?: { id: number; doc_code?: string; title?: string; owner_name?: string };
  }
> => {
  return apiRequest(`/documents/${id}`, {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const updateDocumentMetadataApi = async (
  id: number | string,
  payload: {
    title?: string;
    description?: string;
    classificationKey?: string;
    priority?: string;
    labels?: string[];
  },
  companyId?: number
): Promise<ApiResponse & { document?: DocItem }> => {
  return apiRequest(`/documents/${id}`, {
    method: 'PUT',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const moveDocumentApi = async (
  id: number | string,
  payload: { targetSpaceId?: number | null; targetFolderId?: number | null },
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/${id}/move`, {
    method: 'PUT',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const archiveDocumentApi = async (
  id: number | string,
  archived: boolean = true,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/${id}/archive`, {
    method: 'POST',
    body: { archived },
    headers: buildHeaders(companyId),
  });
};

export const trashDocumentApi = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/${id}`, {
    method: 'DELETE',
    headers: buildHeaders(companyId),
  });
};

export const restoreDocumentApi = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/${id}/restore`, {
    method: 'POST',
    body: {},
    headers: buildHeaders(companyId),
  });
};

export const purgeDocumentApi = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/${id}/purge`, {
    method: 'DELETE',
    headers: buildHeaders(companyId),
  });
};

export const fetchDocumentPermissionsApi = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse & { grants?: DocPermissionGrant[]; policy?: DocClassificationPolicy }> => {
  return apiRequest(`/documents/${id}/permissions`, {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const upsertDocumentPermissionApi = async (
  id: number | string,
  payload: {
    principalType: string;
    principalId: number;
    permissions: Record<string, boolean>;
    expiresAt?: string | null;
  },
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/${id}/permissions`, {
    method: 'POST',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const revokeDocumentPermissionApi = async (
  id: number | string,
  permId: number | string,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/${id}/permissions/${permId}`, {
    method: 'DELETE',
    headers: buildHeaders(companyId),
  });
};

export const fetchDocumentVersions = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse & { versions?: DocVersionItem[] }> => {
  return apiRequest(`/documents/${id}/versions`, {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const uploadNewDocumentVersionApi = async (
  id: number | string,
  formData: FormData,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/${id}/versions`, {
    method: 'POST',
    body: formData,
    headers: buildHeaders(companyId),
  });
};

export const compareDocumentVersionsApi = async (
  id: number | string,
  v1: number | string,
  v2: number | string,
  companyId?: number
): Promise<ApiResponse & { left?: any; right?: any }> => {
  return apiRequest(`/documents/${id}/versions/compare?v1=${v1}&v2=${v2}`, {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const restoreDocumentVersionApi = async (
  id: number | string,
  versionId: number | string,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/${id}/versions/${versionId}/restore`, {
    method: 'POST',
    body: {},
    headers: buildHeaders(companyId),
  });
};

export const fetchDocumentComments = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse & { comments?: DocCommentItem[] }> => {
  return apiRequest(`/documents/${id}/comments`, {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const addDocumentCommentApi = async (
  id: number | string,
  bodyOrPayload: string | { body: string; pageNumber?: number | null },
  companyId?: number
): Promise<ApiResponse> => {
  const payload =
    typeof bodyOrPayload === 'string' ? { body: bodyOrPayload } : bodyOrPayload;
  return apiRequest(`/documents/${id}/comments`, {
    method: 'POST',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const resolveDocumentCommentApi = async (
  commentId: number | string,
  resolved: boolean = true,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/comments/${commentId}/resolve`, {
    method: 'PATCH',
    body: { resolved },
    headers: buildHeaders(companyId),
  });
};

export const fetchDocumentShareLinks = async (
  id: number | string,
  companyId?: number
): Promise<ApiResponse & { links?: DocShareLinkItem[] }> => {
  return apiRequest(`/documents/${id}/shares`, {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const createDocumentShareLinkApi = async (
  id: number | string,
  payload: {
    linkType?: 'internal' | 'external_authenticated' | string;
    isPublicEnabled?: boolean;
    recipientEmail?: string | null;
    expiresAt?: string;
    requireOtpMfa?: boolean;
    password?: string | null;
    allowDownload?: boolean;
    maxViews?: number | null;
  },
  companyId?: number
): Promise<ApiResponse & { linkId?: number; sharePath?: string; shareToken?: string }> => {
  return apiRequest(`/documents/${id}/shares`, {
    method: 'POST',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const revokeDocumentShareLinkApi = async (
  id: number | string,
  linkId: number | string,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/${id}/shares/${linkId}`, {
    method: 'DELETE',
    headers: buildHeaders(companyId),
  });
};

export const requestDocumentMfaApi = async (
  id: number | string,
  purpose: string = 'doc_view',
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/${id}/mfa/request`, {
    method: 'POST',
    body: { purpose },
    headers: buildHeaders(companyId),
  });
};

export const verifyDocumentMfaApi = async (
  id: number | string,
  otp: string,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/${id}/mfa/verify`, {
    method: 'POST',
    body: { otp },
    headers: buildHeaders(companyId),
  });
};

export const submitDocumentAccessRequestApi = async (
  id: number | string,
  payload: { requestedPermissions?: string[]; justification?: string },
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/${id}/access-requests`, {
    method: 'POST',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const fetchAccessRequestsApi = async (
  companyId?: number
): Promise<ApiResponse & { incoming?: DocAccessRequestItem[]; outgoing?: DocAccessRequestItem[] }> => {
  return apiRequest('/documents/access-requests', {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const decideAccessRequestApi = async (
  reqId: number | string,
  decision: 'approve' | 'deny',
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/access-requests/${reqId}/decide`, {
    method: 'POST',
    body: { decision },
    headers: buildHeaders(companyId),
  });
};

export const fetchAccessReviewsApi = async (
  companyId?: number
): Promise<ApiResponse & { campaigns?: any[] }> => {
  return apiRequest('/documents/access-reviews', {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const createAccessReviewCampaignApi = async (
  campaignName: string,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest('/documents/access-reviews', {
    method: 'POST',
    body: { campaignName },
    headers: buildHeaders(companyId),
  });
};

export const fetchAccessReviewItemsApi = async (
  reviewId: number | string,
  companyId?: number
): Promise<ApiResponse & { items?: any[] }> => {
  return apiRequest(`/documents/access-reviews/${reviewId}/items`, {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const decideAccessReviewItemApi = async (
  itemId: number | string,
  decision: 'confirm' | 'revoke',
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/access-reviews/items/${itemId}/decide`, {
    method: 'POST',
    body: { decision },
    headers: buildHeaders(companyId),
  });
};

export const submitDocumentApprovalApi = async (
  id: number | string,
  payload: { approverIds: number[]; notes?: string },
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/${id}/approvals/submit`, {
    method: 'POST',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const fetchDocumentApprovalsApi = async (
  companyId?: number
): Promise<ApiResponse & { workflows?: DocApprovalWorkflow[] }> => {
  return apiRequest('/documents/approvals', {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const decideDocumentApprovalApi = async (
  workflowId: number | string,
  decision: 'approved' | 'rejected' | 'changes_requested',
  decisionNote?: string,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/approvals/${workflowId}/decide`, {
    method: 'POST',
    body: { decision, decisionNote: decisionNote || '' },
    headers: buildHeaders(companyId),
  });
};

export const fetchRetentionPoliciesApi = async (
  companyId?: number
): Promise<ApiResponse & { policies?: DocRetentionPolicy[] }> => {
  return apiRequest('/documents/retention/policies', {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const createRetentionPolicyApi = async (
  payload: {
    name: string;
    scopeType: string;
    scopeValue: string;
    retentionDays: number;
    postRetentionAction: string;
  },
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest('/documents/retention/policies', {
    method: 'POST',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const assignDocumentRetentionApi = async (
  id: number | string,
  retentionPolicyId: number | null,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/${id}/retention`, {
    method: 'PUT',
    body: { retentionPolicyId },
    headers: buildHeaders(companyId),
  });
};

export const fetchRetentionDashboardApi = async (
  companyId?: number
): Promise<
  ApiResponse & {
    policies?: DocRetentionPolicy[];
    expiring?: DocItem[];
    holds?: DocLegalHold[];
  }
> => {
  return apiRequest('/documents/retention/dashboard', {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const createLegalHoldApi = async (
  payload: {
    matterName: string;
    caseReference?: string;
    reason?: string;
    documentIds: number[];
  },
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest('/documents/legal-holds', {
    method: 'POST',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const releaseLegalHoldApi = async (
  holdId: number | string,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/legal-holds/${holdId}/release`, {
    method: 'POST',
    body: {},
    headers: buildHeaders(companyId),
  });
};

export const triggerGovernanceSweepApi = async (companyId?: number): Promise<ApiResponse> => {
  return apiRequest('/documents/retention/sweep', {
    method: 'POST',
    body: {},
    headers: buildHeaders(companyId),
  });
};

export const fetchDocAuditLogsApi = async (
  params?: { action?: string; outcome?: string; q?: string; dateFrom?: string; dateTo?: string },
  companyId?: number
): Promise<ApiResponse & { logs?: DocAuditLogItem[]; governanceNotice?: any }> => {
  const qp: string[] = [];
  if (params?.action) qp.push(`action=${encodeURIComponent(params.action)}`);
  if (params?.outcome) qp.push(`outcome=${encodeURIComponent(params.outcome)}`);
  if (params?.q) qp.push(`q=${encodeURIComponent(params.q)}`);
  if (params?.dateFrom) qp.push(`dateFrom=${encodeURIComponent(params.dateFrom)}`);
  if (params?.dateTo) qp.push(`dateTo=${encodeURIComponent(params.dateTo)}`);
  const query = qp.length > 0 ? `?${qp.join('&')}` : '';
  return apiRequest(`/documents/audit${query}`, {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const fetchDlpDashboardApi = async (
  companyId?: number
): Promise<
  ApiResponse & { alerts?: DocSecurityAlert[]; policies?: DocDlpPolicy[]; mdmDevices?: any[] }
> => {
  return apiRequest('/documents/security/dlp', {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

export const updateDlpPolicyApi = async (
  policyId: number | string,
  payload: Partial<DocDlpPolicy>,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/security/dlp/policies/${policyId}`, {
    method: 'PUT',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const updateSecurityAlertStatusApi = async (
  alertId: number | string,
  status: string,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/security/alerts/${alertId}/status`, {
    method: 'PATCH',
    body: { status },
    headers: buildHeaders(companyId),
  });
};

export const revokeUserDocSessionsApi = async (
  userId: number | string,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest(`/documents/security/users/${userId}/revoke-sessions`, {
    method: 'POST',
    body: {},
    headers: buildHeaders(companyId),
  });
};

export const syncMdmDeviceApi = async (
  payload: any,
  companyId?: number
): Promise<ApiResponse> => {
  return apiRequest('/documents/security/mdm/sync', {
    method: 'POST',
    body: payload,
    headers: buildHeaders(companyId),
  });
};

export const fetchDocumentReportApi = async (
  reportType: string,
  companyId?: number
): Promise<ApiResponse & { rows?: any[]; summary?: Record<string, any> }> => {
  return apiRequest(`/documents/reports/${encodeURIComponent(reportType)}`, {
    method: 'GET',
    headers: buildHeaders(companyId),
  });
};

/**
 * Fetches authenticated text or base64 data URI from `/documents/:id/stream`
 * cleanly inside React Native without leaking public URLs.
 */
export const fetchDocumentPreviewContent = async (
  docId: number | string,
  kind: 'text' | 'image',
  mimeType: string = 'image/png',
  companyId?: number
): Promise<{ success: boolean; text?: string; dataUri?: string; message?: string }> => {
  try {
    const baseUrl = await getApiBaseUrl();
    const token = await AsyncStorage.getItem('@interlink_token');
    const deviceId = await getDeviceId();
    const headers: Record<string, string> = {
      'x-device-id': deviceId,
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (companyId) {
      headers['x-company-id'] = String(companyId);
      headers['company-id'] = String(companyId);
    }
    const url = `${baseUrl}/documents/${docId}/stream?mode=preview&_t=${Date.now()}`;
    const res = await fetch(url, { method: 'GET', headers });
    if (!res.ok) {
      return { success: false, message: `Preview blocked or unavailable (${res.status}).` };
    }
    if (kind === 'text') {
      const text = await res.text();
      return { success: true, text: text.slice(0, 80000) };
    }
    const blob = await res.blob();
    const dataUri = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to decode preview image'));
      reader.readAsDataURL(blob);
    });
    if (!dataUri) {
      return { success: false, message: `Empty preview stream (${mimeType}).` };
    }
    return { success: true, dataUri };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Unable to load preview.' };
  }
};
