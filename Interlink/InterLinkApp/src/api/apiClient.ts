import AsyncStorage from '@react-native-async-storage/async-storage';
import { getDeviceId } from '../utils/device';

export const ROOT_DOMAIN = 'myinterlink.in';
// Optional local emulator testing override in __DEV__ (e.g. 'http://10.0.2.2:5001').
// Keep '' for live myinterlink.in server. Release builds always ignore this.
export const LOCAL_DEV_ORIGIN = '';
export const DEFAULT_ROOT_ORIGIN = LOCAL_DEV_ORIGIN || `https://${ROOT_DOMAIN}`;
export const ROOT_API_BASE_URL = `${DEFAULT_ROOT_ORIGIN}/api`;

// Kept mutable & exported so any legacy synchronous reader stays aligned with active tenant origin.
export let BASE_URL = ROOT_API_BASE_URL;

const TOKEN_KEY = '@interlink_token';
const COMPANY_ID_KEY = '@interlink_active_company_id';
const TENANT_SLUG_KEY = '@interlink_tenant_slug';
const TENANT_ORIGIN_KEY = '@interlink_tenant_origin';
const TENANT_INFO_KEY = '@interlink_tenant_info';
const ROOT_ORIGIN_KEY = '@interlink_root_origin';

export interface TenantInfo {
  id: number;
  name: string;
  slug: string;
  status: string;
  logo_url?: string | null;
  login_logo_url?: string | null;
  login_image_url?: string | null;
  theme_config?: any;
  url?: string | null;
}

export interface ApiResponse<T = any> {
  success: boolean;
  message?: string;
  code?: string;
  status?: string;
  httpStatus?: number;
  data?: T;
  [key: string]: any;
}

export type WorkspaceErrorHandler = (payload: {
  code: string;
  message?: string;
  httpStatus?: number;
}) => void;

let memoryRootOrigin: string = DEFAULT_ROOT_ORIGIN;
let memoryTenantSlug: string | null = null;
let memoryTenantOrigin: string | null = null;
let memoryTenantInfo: TenantInfo | null = null;
let workspaceLoaded = false;
let workspaceErrorHandler: WorkspaceErrorHandler | null = null;

export const registerWorkspaceErrorHandler = (
  handler: WorkspaceErrorHandler | null
): void => {
  workspaceErrorHandler = handler;
};

export const normalizeOrigin = (origin?: string | null): string => {
  return String(origin || '')
    .trim()
    .replace(/\/api\/?$/i, '')
    .replace(/\/+$/, '');
};

export const normalizeTenantSlug = (slug?: string | null): string => {
  return String(slug || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '');
};

export const buildTenantOriginFromSlug = (
  slug: string,
  preferredUrl?: string | null
): string => {
  if (LOCAL_DEV_ORIGIN) {
    return LOCAL_DEV_ORIGIN;
  }
  const cleanSlug = normalizeTenantSlug(slug);
  const rootProto = memoryRootOrigin.startsWith('http://') ? 'http' : 'https';
  if (!cleanSlug) return `${rootProto}://${ROOT_DOMAIN}`;

  if (preferredUrl && /^https?:\/\//i.test(preferredUrl)) {
    const cleaned = normalizeOrigin(preferredUrl);
    if (rootProto === 'http' && cleaned.startsWith('https://')) {
      return cleaned.replace(/^https:\/\//i, 'http://');
    }
    return cleaned;
  }
  return `${rootProto}://${cleanSlug}.${ROOT_DOMAIN}`;
};

const syncExportedBaseUrl = () => {
  const origin =
    memoryTenantOrigin ||
    (memoryTenantSlug ? buildTenantOriginFromSlug(memoryTenantSlug) : memoryRootOrigin);
  BASE_URL = `${normalizeOrigin(origin)}/api`;
};

export const initWorkspaceConfig = async (): Promise<{
  rootOrigin: string;
  tenantSlug: string | null;
  tenantOrigin: string | null;
  tenantInfo: TenantInfo | null;
}> => {
  try {
    const [storedRootOrigin, storedSlug, storedOrigin, storedInfoJson] = await Promise.all([
      AsyncStorage.getItem(ROOT_ORIGIN_KEY),
      AsyncStorage.getItem(TENANT_SLUG_KEY),
      AsyncStorage.getItem(TENANT_ORIGIN_KEY),
      AsyncStorage.getItem(TENANT_INFO_KEY),
    ]);

    memoryRootOrigin = LOCAL_DEV_ORIGIN
      ? LOCAL_DEV_ORIGIN
      : storedRootOrigin
        ? normalizeOrigin(storedRootOrigin)
        : DEFAULT_ROOT_ORIGIN;
    memoryTenantSlug = storedSlug ? normalizeTenantSlug(storedSlug) : null;
    memoryTenantOrigin = LOCAL_DEV_ORIGIN
      ? (memoryTenantSlug ? LOCAL_DEV_ORIGIN : null)
      : storedOrigin
        ? normalizeOrigin(storedOrigin)
        : memoryTenantSlug
          ? buildTenantOriginFromSlug(memoryTenantSlug)
          : null;
    memoryTenantInfo = storedInfoJson ? JSON.parse(storedInfoJson) : null;
  } catch (err) {
    console.warn('Failed to load workspace config:', err);
  }
  workspaceLoaded = true;
  syncExportedBaseUrl();

  return {
    rootOrigin: memoryRootOrigin,
    tenantSlug: memoryTenantSlug,
    tenantOrigin: memoryTenantOrigin,
    tenantInfo: memoryTenantInfo,
  };
};

export const setRootOrigin = async (origin: string): Promise<string> => {
  const cleaned = LOCAL_DEV_ORIGIN || normalizeOrigin(origin) || DEFAULT_ROOT_ORIGIN;
  memoryRootOrigin = cleaned;
  await AsyncStorage.setItem(ROOT_ORIGIN_KEY, cleaned);
  syncExportedBaseUrl();
  return cleaned;
};

export const getRootOrigin = async (): Promise<string> => {
  if (!workspaceLoaded) await initWorkspaceConfig();
  return memoryRootOrigin;
};

export const getRootApiBaseUrl = async (): Promise<string> => {
  const root = await getRootOrigin();
  return `${root}/api`;
};

export const setWorkspaceSession = async (
  slug: string,
  origin?: string | null,
  tenantInfo?: TenantInfo | null
): Promise<{ slug: string; origin: string; tenant: TenantInfo | null }> => {
  const cleanSlug = normalizeTenantSlug(slug);
  const resolvedOrigin = LOCAL_DEV_ORIGIN
    ? LOCAL_DEV_ORIGIN
    : normalizeOrigin(
        origin || buildTenantOriginFromSlug(cleanSlug, tenantInfo?.url)
      );

  memoryTenantSlug = cleanSlug;
  memoryTenantOrigin = resolvedOrigin;
  memoryTenantInfo = tenantInfo || null;
  workspaceLoaded = true;
  syncExportedBaseUrl();

  const tasks: Promise<void>[] = [
    AsyncStorage.setItem(TENANT_SLUG_KEY, cleanSlug),
    AsyncStorage.setItem(TENANT_ORIGIN_KEY, resolvedOrigin),
  ];
  if (tenantInfo) {
    tasks.push(AsyncStorage.setItem(TENANT_INFO_KEY, JSON.stringify(tenantInfo)));
  } else {
    tasks.push(AsyncStorage.removeItem(TENANT_INFO_KEY));
  }
  await Promise.all(tasks);

  return {
    slug: cleanSlug,
    origin: resolvedOrigin,
    tenant: memoryTenantInfo,
  };
};

export const updateCachedTenantInfo = async (
  tenantInfo: TenantInfo | null
): Promise<void> => {
  memoryTenantInfo = tenantInfo;
  if (tenantInfo) {
    await AsyncStorage.setItem(TENANT_INFO_KEY, JSON.stringify(tenantInfo));
  } else {
    await AsyncStorage.removeItem(TENANT_INFO_KEY);
  }
};

export const clearWorkspaceSession = async (): Promise<void> => {
  memoryTenantSlug = null;
  memoryTenantOrigin = null;
  memoryTenantInfo = null;
  workspaceLoaded = true;
  syncExportedBaseUrl();
  await Promise.all([
    AsyncStorage.removeItem(TENANT_SLUG_KEY),
    AsyncStorage.removeItem(TENANT_ORIGIN_KEY),
    AsyncStorage.removeItem(TENANT_INFO_KEY),
  ]);
};

export const getTenantSlug = async (): Promise<string | null> => {
  if (!workspaceLoaded) await initWorkspaceConfig();
  return memoryTenantSlug;
};

export const getTenantOrigin = async (): Promise<string | null> => {
  if (!workspaceLoaded) await initWorkspaceConfig();
  return memoryTenantOrigin;
};

export const getCachedTenantInfo = async (): Promise<TenantInfo | null> => {
  if (!workspaceLoaded) await initWorkspaceConfig();
  return memoryTenantInfo;
};

export const getCurrentOriginSync = (): string => {
  if (LOCAL_DEV_ORIGIN) return LOCAL_DEV_ORIGIN;
  return (
    memoryTenantOrigin ||
    (memoryTenantSlug ? buildTenantOriginFromSlug(memoryTenantSlug) : memoryRootOrigin)
  );
};

export const getCurrentTenantSlugSync = (): string | null => memoryTenantSlug;

/**
 * Resolves active API base URL (`https://<slug>.myinterlink.in/api` for tenant sessions,
 * or `https://myinterlink.in/api` on root domain).
 */
export const getApiBaseUrl = async (options?: {
  useRoot?: boolean;
  baseUrlOverride?: string;
}): Promise<string> => {
  if (!workspaceLoaded) await initWorkspaceConfig();

  if (LOCAL_DEV_ORIGIN) {
    return `${LOCAL_DEV_ORIGIN}/api`;
  }

  if (options?.baseUrlOverride) {
    return options.baseUrlOverride.replace(/\/+$/, '');
  }
  if (options?.useRoot) {
    return `${memoryRootOrigin}/api`;
  }
  if (memoryTenantOrigin) {
    return `${memoryTenantOrigin}/api`;
  }
  if (memoryTenantSlug) {
    return `${buildTenantOriginFromSlug(memoryTenantSlug)}/api`;
  }
  return `${memoryRootOrigin}/api`;
};

/**
 * Resolves relative `/uploads/...` and media paths against the active tenant origin.
 * Maps `/uploads/...` to `/api/uploads/...` so cPanel/Passenger proxies reach Node consistently.
 */
export const resolveTenantMediaUrl = (
  path?: string | null,
  originOverride?: string | null
): string => {
  if (!path || typeof path !== 'string') return '';
  const trimmed = path.trim();
  if (!trimmed) return '';

  if (/^(https?:|file:|content:|data:|blob:)/i.test(trimmed)) {
    return trimmed;
  }

  const origin = normalizeOrigin(originOverride || getCurrentOriginSync());
  let normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  if (normalizedPath.startsWith('/uploads/')) {
    normalizedPath = `/api${normalizedPath}`;
  }
  return `${origin}${normalizedPath}`;
};

const WORKSPACE_SESSION_FATAL_CODES = new Set([
  'TENANT_NOT_FOUND',
  'TENANT_MISMATCH',
  'ORG_SUSPENDED',
  'ORG_NOT_ACTIVE',
  'DEVELOPER_ROOT_ONLY',
]);

/**
 * Universal API Request Wrapper supporting auto-injected headers (Token, Device ID, Company ID, Tenant Slug)
 */
export async function apiRequest<T = any>(
  endpoint: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: any;
    headers?: Record<string, string>;
    useRoot?: boolean;
    baseUrlOverride?: string;
    skipWorkspaceErrorInterceptor?: boolean;
  } = {}
): Promise<ApiResponse<T>> {
  const baseUrl = await getApiBaseUrl({
    useRoot: options.useRoot,
    baseUrlOverride: options.baseUrlOverride,
  });
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;

  // Add cache buster to GET requests to prevent iOS/browser from returning stale cached responses
  const rawMethod = (options.method || 'GET').toUpperCase();
  const isGet = rawMethod === 'GET';
  const shouldTunnelMethod =
    rawMethod === 'PUT' || rawMethod === 'DELETE' || rawMethod === 'PATCH';
  const fetchMethod = shouldTunnelMethod ? 'POST' : rawMethod;
  const hasQuery = cleanEndpoint.includes('?');
  const finalEndpoint = isGet
    ? `${cleanEndpoint}${hasQuery ? '&' : '?'}_t=${Date.now()}`
    : cleanEndpoint;
  const url = `${baseUrl}${finalEndpoint}`;

  const token = await AsyncStorage.getItem(TOKEN_KEY);
  const activeCompanyId = await AsyncStorage.getItem(COMPANY_ID_KEY);
  const deviceId = await getDeviceId();

  const isFormData = Boolean(
    options.body &&
    (
      (typeof FormData !== 'undefined' && options.body instanceof FormData) ||
      typeof (options.body as any).append === 'function' ||
      Array.isArray((options.body as any)._parts)
    )
  );

  const reqHeaders: Record<string, string> = {
    Accept: 'application/json',
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(isGet
      ? {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
        Expires: '0',
      }
      : {}),
    ...(options.headers || {}),
  };

  // When uploading FormData in React Native, ensure Content-Type is unset so fetch automatically generates boundary
  if (isFormData) {
    delete reqHeaders['Content-Type'];
    delete reqHeaders['content-type'];
  }

  if (token) {
    reqHeaders.Authorization = `Bearer ${token}`;
  }

  if (deviceId) {
    reqHeaders['x-device-id'] = deviceId;
    reqHeaders['device-id'] = deviceId;
  }

  if (shouldTunnelMethod) {
    reqHeaders['X-HTTP-Method-Override'] = rawMethod;
  }

  if (!options.useRoot && !options.baseUrlOverride && memoryTenantSlug) {
    reqHeaders['x-tenant-slug'] = memoryTenantSlug;
  }

  if (options.headers?.['x-company-id']) {
    reqHeaders['x-company-id'] = options.headers['x-company-id'];
    reqHeaders['company-id'] = options.headers['x-company-id'];
  } else if (activeCompanyId) {
    reqHeaders['x-company-id'] = activeCompanyId;
    reqHeaders['company-id'] = activeCompanyId;
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutMs = isFormData ? 60000 : 15000;
  const timeoutId = controller
    ? setTimeout(() => {
      try {
        controller.abort();
      } catch { }
    }, timeoutMs)
    : null;

  try {
    const response = await fetch(url, {
      method: fetchMethod,
      headers: reqHeaders,
      body: isFormData
        ? options.body
        : options.body
          ? JSON.stringify(options.body)
          : undefined,
      ...(controller ? { signal: controller.signal } : {}),
    });

    if (timeoutId) clearTimeout(timeoutId);

    const responseData = await response.json().catch(() => ({
      success: response.ok,
      message: response.statusText,
    }));

    if (!response.ok) {
      const errorCode = responseData.code || responseData.status || '';
      if (
        token &&
        !options.skipWorkspaceErrorInterceptor &&
        WORKSPACE_SESSION_FATAL_CODES.has(String(errorCode)) &&
        (response.status === 403 || response.status === 404)
      ) {
        workspaceErrorHandler?.({
          code: String(errorCode),
          message: responseData.message,
          httpStatus: response.status,
        });
      }

      // Backend returned 4xx or 5xx
      return {
        success: false,
        status: responseData.status,
        code: responseData.code,
        httpStatus: response.status,
        message: responseData.message || `Request failed with status ${response.status}`,
        ...responseData,
      };
    }

    return responseData;
  } catch (networkError: any) {
    if (timeoutId) clearTimeout(timeoutId);
    const isAbort = networkError?.name === 'AbortError';

    console.warn(`API Request to ${url} failed:`, networkError?.message || networkError);
    return {
      success: false,
      message: isAbort
        ? 'Request timed out. Check network or backend server connection.'
        : networkError.message || 'Cannot connect to server. Check network or backend status.',
      status: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
    };
  }
}
