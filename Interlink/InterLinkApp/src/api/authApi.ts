import {
  apiRequest,
  ApiResponse,
  TenantInfo,
  getRootOrigin,
  setRootOrigin,
  getApiBaseUrl,
  normalizeOrigin,
  normalizeTenantSlug,
  ROOT_DOMAIN,
} from './apiClient';

export interface LoginPayload {
  username: string;
  password: string;
  deviceId?: string;
  portal?: 'developer';
}

export interface UserCompany {
  id: number;
  name: string;
  email?: string;
  default_currency?: string;
}

export interface UserData {
  id: number;
  name: string;
  username: string;
  email: string;
  role: string;
  scope?: string;
  mob_no?: string;
  designation?: string;
  employee_code?: string;
  date_of_join?: string | null;
  user_type_id?: number | null;
  user_type_name?: string | null;
  department_name?: string | null;
  manager_name?: string | null;
  organization_name?: string | null;
  company_name?: string | null;
  organization_id?: number;
  tenant_id?: number;
  tenant_slug?: string | null;
  tenant_url?: string | null;
  company_id?: number;
  companies?: UserCompany[];
  modules?: string[];
  enabledModules?: string[];
  device_verification_required?: boolean;
}

export interface WorkspaceSummary {
  id: number;
  name: string;
  slug: string;
  status: string;
  logo_url?: string | null;
  url?: string | null;
}

export interface FindWorkspaceResponse extends ApiResponse {
  workspace?: WorkspaceSummary;
}

export interface TenantInfoResponse extends ApiResponse {
  isRootDomain?: boolean;
  tenant?: TenantInfo | null;
  slug?: string | null;
  resolvedOrigin?: string;
}

export interface ProfileDetails {
  id: number;
  name: string;
  username: string;
  email: string;
  mob_no?: string;
  role: string;
  designation?: string;
  employee_code?: string;
  date_of_join?: string | null;
  active?: boolean;
  user_type_id?: number | null;
  user_type_name?: string | null;
  department_name?: string | null;
  manager_name?: string | null;
  organization_name?: string | null;
  company_name?: string | null;
  device_verification_required?: boolean;
}

export interface ProfileResponseData {
  success: boolean;
  profile?: ProfileDetails;
  permissions?: {
    userTypeName?: string | null;
    [key: string]: any;
  };
  device?: {
    device_id?: string | null;
    device_status?: string | null;
    device_verification_required?: boolean;
  };
}

export interface LoginResponseData {
  success: boolean;
  message?: string;
  token?: string;
  user?: UserData;
  status?:
    | 'DEVICE_REGISTRATION_REQUIRED'
    | 'PENDING_APPROVAL'
    | 'ORG_PENDING_APPROVAL'
    | 'ORG_REJECTED'
    | 'ORG_SUSPENDED'
    | 'DEVICE_MISMATCH';
}

/**
 * Look up a workspace by subdomain slug on the root domain (`myinterlink.in`).
 * Automatically falls back to http:// if https:// fails with a network/TLS error.
 */
export const findWorkspace = async (slug: string): Promise<FindWorkspaceResponse> => {
  const cleanSlug = normalizeTenantSlug(slug);
  const endpoint = `/auth/find-workspace?slug=${encodeURIComponent(cleanSlug)}`;
  const res = await apiRequest(endpoint, {
    method: 'GET',
    useRoot: true,
    skipWorkspaceErrorInterceptor: true,
  });

  if (res.status === 'NETWORK_ERROR') {
    const currentRoot = await getRootOrigin();
    if (currentRoot.startsWith('https://')) {
      const fallbackRoot = `http://${ROOT_DOMAIN}`;
      const fallbackRes = await apiRequest(endpoint, {
        method: 'GET',
        useRoot: true,
        baseUrlOverride: `${fallbackRoot}/api`,
        skipWorkspaceErrorInterceptor: true,
      });
      if (fallbackRes.status !== 'NETWORK_ERROR') {
        await setRootOrigin(fallbackRoot);
      }
      return fallbackRes;
    }
  }

  return res;
};

/**
 * Fetch branding & status metadata for the active subdomain (or explicit origin override).
 */
export const getTenantInfo = async (
  originOverride?: string | null,
  slugHeader?: string | null
): Promise<TenantInfoResponse> => {
  const cleanOverride = originOverride ? normalizeOrigin(originOverride) : null;
  const activeBase = cleanOverride
    ? `${cleanOverride}/api`
    : await getApiBaseUrl();
  const activeOrigin = normalizeOrigin(activeBase);
  const cleanSlugHeader = slugHeader ? normalizeTenantSlug(slugHeader) : null;
  const reqHeaders = cleanSlugHeader ? { 'x-tenant-slug': cleanSlugHeader } : undefined;

  const res = await apiRequest('/auth/tenant-info', {
    method: 'GET',
    baseUrlOverride: activeBase,
    headers: reqHeaders,
    skipWorkspaceErrorInterceptor: true,
  });

  if (res.status === 'NETWORK_ERROR' && activeOrigin.startsWith('https://')) {
    const fallbackOrigin = activeOrigin.replace(/^https:\/\//i, 'http://');
    const fallbackRes = await apiRequest('/auth/tenant-info', {
      method: 'GET',
      baseUrlOverride: `${fallbackOrigin}/api`,
      headers: reqHeaders,
      skipWorkspaceErrorInterceptor: true,
    });
    if (fallbackRes.status !== 'NETWORK_ERROR') {
      return { ...fallbackRes, resolvedOrigin: fallbackOrigin };
    }
    return fallbackRes;
  }

  return { ...res, resolvedOrigin: activeOrigin };
};

/**
 * Login user with username, password, deviceId, and optional platform developer flag
 */
export const loginUser = async (data: LoginPayload): Promise<ApiResponse<LoginResponseData>> => {
  const isDeveloperLogin = data.portal === 'developer';
  const res = await apiRequest('/auth/login', {
    method: 'POST',
    body: data,
    useRoot: isDeveloperLogin,
    skipWorkspaceErrorInterceptor: true,
  });

  if (res.status === 'NETWORK_ERROR') {
    const currentBase = await getApiBaseUrl({ useRoot: isDeveloperLogin });
    if (currentBase.startsWith('https://')) {
      const fallbackBase = currentBase.replace(/^https:\/\//i, 'http://');
      const fallbackRes = await apiRequest('/auth/login', {
        method: 'POST',
        body: data,
        useRoot: isDeveloperLogin,
        baseUrlOverride: fallbackBase,
        skipWorkspaceErrorInterceptor: true,
      });
      if (fallbackRes.status !== 'NETWORK_ERROR' && isDeveloperLogin) {
        await setRootOrigin(normalizeOrigin(fallbackBase));
      }
      return fallbackRes;
    }
  }

  return res;
};

/**
 * Request device authorization for pending approval
 */
export const requestDeviceRegistration = async (data: {
  username: string;
  password: string;
  deviceId: string;
}): Promise<ApiResponse> => {
  return apiRequest('/auth/request-device', {
    method: 'POST',
    body: data,
  });
};

/**
 * Register a new organization
 */
export const registerOrganization = async (data: {
  orgName: string;
  companyName?: string;
  name: string;
  username?: string;
  email: string;
  password: string;
  mob_no?: string;
}): Promise<ApiResponse> => {
  return apiRequest('/auth/register-org', {
    method: 'POST',
    body: data,
  });
};

/**
 * Logout current user
 */
export const logoutUser = async (): Promise<ApiResponse> => {
  return apiRequest('/auth/logout', {
    method: 'POST',
  });
};

/**
 * Get current user's permissions
 */
export const getMyPermissions = async (): Promise<ApiResponse> => {
  return apiRequest('/auth/my-permissions', {
    method: 'GET',
  });
};

/**
 * Fetch companies for active organization
 */
export const getCompanies = async (): Promise<ApiResponse> => {
  return apiRequest('/companies', {
    method: 'GET',
  });
};

/**
 * Fetch current user's full profile, permissions & device info
 */
export const getMyProfileApi = async (): Promise<
  ApiResponse<ProfileResponseData> & ProfileResponseData
> => {
  return apiRequest('/auth/profile', {
    method: 'GET',
  });
};

/**
 * Update current user's profile
 */
export const updateUserProfileApi = async (data: {
  name: string;
  email: string;
  mob_no?: string;
}): Promise<ApiResponse<{ user: UserData }>> => {
  return apiRequest('/auth/update-profile', {
    method: 'PUT',
    body: data,
  });
};

/**
 * Change current user's password
 */
export const changePasswordApi = async (data: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<ApiResponse> => {
  return apiRequest('/auth/change-password', {
    method: 'PUT',
    body: data,
  });
};
