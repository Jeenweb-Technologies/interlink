import AsyncStorage from '@react-native-async-storage/async-storage';
import { getDeviceId } from '../utils/device';

export const BASE_URL = 'http://myinterlink.in/api';

const TOKEN_KEY = '@interlink_token';
const COMPANY_ID_KEY = '@interlink_active_company_id';

export interface ApiResponse<T = any> {
  success: boolean;
  message?: string;
  status?: string;
  data?: T;
  [key: string]: any;
}

/**
 * Retrieves the currently active base API URL
 */
export const getApiBaseUrl = async (): Promise<string> => BASE_URL;

/**
 * Universal API Request Wrapper supporting auto-injected headers (Token, Device ID, Company ID)
 */
export async function apiRequest<T = any>(
  endpoint: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: any;
    headers?: Record<string, string>;
  } = {}
): Promise<ApiResponse<T>> {
  const baseUrl = await getApiBaseUrl();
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
      // Backend returned 4xx or 5xx
      return {
        success: false,
        status: responseData.status,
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
