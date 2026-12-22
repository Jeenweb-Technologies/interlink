import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  loginUser,
  logoutUser,
  getTenantInfo,
  UserData,
  UserCompany,
  WorkspaceSummary,
} from '../api/authApi';
import {
  TenantInfo,
  initWorkspaceConfig,
  setWorkspaceSession,
  clearWorkspaceSession,
  updateCachedTenantInfo,
  buildTenantOriginFromSlug,
  normalizeTenantSlug,
  getRootOrigin,
  registerWorkspaceErrorHandler,
} from '../api/apiClient';
import { getDeviceId } from '../utils/device';
import { closeMeetingSocket } from '../utils/meetingSocket';
import { unregisterDevicePushToken } from '../utils/pushNotifications';
import { usePermissionStore } from './permissionStore';

const USER_KEY = '@interlink_user';
const TOKEN_KEY = '@interlink_token';
const ACTIVE_COMPANY_KEY = '@interlink_active_company_id';

export interface LoginResult {
  success: boolean;
  status?: string;
  message?: string;
}

interface AuthState {
  user: UserData | null;
  token: string | null;
  isAuthenticated: boolean;
  isInitializing: boolean;
  isLoading: boolean;
  error: string | null;
  activeCompanyId: number | null;
  activeCompany: UserCompany | null;
  didSignOut: boolean;

  // Multi-tenant workspace state
  tenantSlug: string | null;
  tenantOrigin: string | null;
  tenant: TenantInfo | null;
  rootLoginMode: 'workspace' | 'developer';
  workspaceErrorBanner: string | null;
  loginSuccessMessage: string | null;

  // Actions
  initializeAuth: () => Promise<void>;
  setRootLoginMode: (mode: 'workspace' | 'developer') => void;
  selectWorkspace: (
    slug: string,
    workspaceSummary?: Partial<WorkspaceSummary>
  ) => Promise<{ success: boolean; tenant?: TenantInfo | null; message?: string; status?: string }>;
  selectWorkspaceByOrigin: (
    origin: string,
    slugHint?: string | null
  ) => Promise<{ success: boolean; tenant?: TenantInfo | null; message?: string; status?: string }>;
  refreshTenantInfo: () => Promise<void>;
  switchWorkspace: (bannerMessage?: string | null) => Promise<void>;
  login: (
    username: string,
    password: string,
    portal?: 'developer'
  ) => Promise<LoginResult>;
  logout: () => Promise<void>;
  switchCompany: (companyId: number) => Promise<void>;
  updateUserProfile: (updatedFields: Partial<UserData>) => Promise<void>;
  clearError: () => void;
  clearWorkspaceErrorBanner: () => void;
  clearLoginSuccessMessage: () => void;
}

const clearLocalAuthStorage = async () => {
  await Promise.all([
    AsyncStorage.removeItem(USER_KEY),
    AsyncStorage.removeItem(TOKEN_KEY),
    AsyncStorage.removeItem(ACTIVE_COMPANY_KEY),
    usePermissionStore.getState().clearPermissions().catch(() => {}),
  ]);
};

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: null,
  isAuthenticated: false,
  isInitializing: true,
  isLoading: false,
  error: null,
  activeCompanyId: null,
  activeCompany: null,
  didSignOut: false,

  tenantSlug: null,
  tenantOrigin: null,
  tenant: null,
  rootLoginMode: 'workspace',
  workspaceErrorBanner: null,
  loginSuccessMessage: null,

  setRootLoginMode: (mode) => set({ rootLoginMode: mode, error: null }),

  clearWorkspaceErrorBanner: () => set({ workspaceErrorBanner: null }),

  clearLoginSuccessMessage: () => set({ loginSuccessMessage: null }),

  initializeAuth: async () => {
    set({ isInitializing: true });

    // Register global interceptor callback for TENANT_NOT_FOUND / TENANT_MISMATCH / ORG_SUSPENDED
    registerWorkspaceErrorHandler(async ({ code, message }) => {
      const state = get();
      if (!state.isAuthenticated) return;

      closeMeetingSocket();
      await clearLocalAuthStorage().catch(() => {});

      const shouldClearTenant =
        code === 'TENANT_NOT_FOUND' ||
        code === 'TENANT_MISMATCH' ||
        code === 'DEVELOPER_ROOT_ONLY';

      if (shouldClearTenant) {
        await clearWorkspaceSession().catch(() => {});
      }

      set({
        user: null,
        token: null,
        isAuthenticated: false,
        isLoading: false,
        activeCompanyId: null,
        activeCompany: null,
        didSignOut: true,
        error: null,
        workspaceErrorBanner:
          message || 'Your workspace session is no longer valid. Please sign in again.',
        ...(shouldClearTenant
          ? {
            tenantSlug: null,
            tenantOrigin: null,
            tenant: null,
            rootLoginMode: 'workspace',
          }
          : {}),
      });
    });

    try {
      const wsConfig = await initWorkspaceConfig();
      let { tenantSlug, tenantOrigin, tenantInfo } = wsConfig;

      const storedToken = await AsyncStorage.getItem(TOKEN_KEY);
      const storedUserJson = await AsyncStorage.getItem(USER_KEY);
      const storedCompanyId = await AsyncStorage.getItem(ACTIVE_COMPANY_KEY);

      if (storedToken && storedUserJson) {
        const user: UserData = JSON.parse(storedUserJson);
        const isPlatformUser = user.scope === 'platform';

        if (!isPlatformUser && user.tenant_slug && !tenantSlug) {
          const synced = await setWorkspaceSession(
            user.tenant_slug,
            user.tenant_url || null,
            tenantInfo
          );
          tenantSlug = synced.slug;
          tenantOrigin = synced.origin;
        }

        const activeCompanyId = storedCompanyId
          ? parseInt(storedCompanyId, 10)
          : user.company_id || (user.companies?.[0]?.id ?? null);

        const activeCompany =
          user.companies?.find((c) => c.id === activeCompanyId) ||
          user.companies?.[0] ||
          null;

        set({
          user,
          token: storedToken,
          isAuthenticated: true,
          activeCompanyId,
          activeCompany,
          tenantSlug,
          tenantOrigin,
          tenant: tenantInfo,
          rootLoginMode: isPlatformUser ? 'developer' : 'workspace',
          isInitializing: false,
        });

        usePermissionStore.getState().fetchPermissions().catch(() => {});
        if (!isPlatformUser && tenantSlug) {
          get().refreshTenantInfo().catch(() => {});
        }
        return;
      }

      set({
        isInitializing: false,
        isAuthenticated: false,
        user: null,
        token: null,
        tenantSlug,
        tenantOrigin,
        tenant: tenantInfo,
      });

      if (tenantSlug) {
        get().refreshTenantInfo().catch(() => {});
      }
      return;
    } catch (err) {
      console.error('Failed to restore auth session:', err);
    }

    set({ isInitializing: false, isAuthenticated: false, user: null, token: null });
  },

  selectWorkspace: async (slug, workspaceSummary) => {
    const cleanSlug = normalizeTenantSlug(slug);
    const candidateOrigin = buildTenantOriginFromSlug(cleanSlug, workspaceSummary?.url);
    const fallbackTenant: TenantInfo | null = workspaceSummary?.name
      ? {
        id: Number(workspaceSummary.id || 0),
        name: workspaceSummary.name,
        slug: cleanSlug,
        status: workspaceSummary.status || 'approved',
        logo_url: workspaceSummary.logo_url || null,
        url: candidateOrigin,
      }
      : null;

    // Close existing sockets when switching workspace
    closeMeetingSocket();

    // Probe tenant-info on the tenant subdomain to fetch full branding & confirm scheme (https/http)
    let infoRes = await getTenantInfo(candidateOrigin, cleanSlug);
    if (infoRes.httpStatus === 404 && infoRes.code === 'TENANT_NOT_FOUND') {
      return {
        success: false,
        status: 'TENANT_NOT_FOUND',
        message: infoRes.message || `Workspace "${cleanSlug}" was not found.`,
      };
    }

    // If subdomain DNS/TLS fails on device/emulator (e.g. Cloudflare IPv6), fall back to root origin + x-tenant-slug
    if (infoRes.status === 'NETWORK_ERROR' || infoRes.status === 'TIMEOUT') {
      const rootOrigin = await getRootOrigin();
      const rootFallback = await getTenantInfo(rootOrigin, cleanSlug);
      if (rootFallback.success && !rootFallback.isRootDomain && rootFallback.tenant) {
        infoRes = rootFallback;
      } else if (rootFallback.httpStatus === 404 && rootFallback.code === 'TENANT_NOT_FOUND') {
        return {
          success: false,
          status: 'TENANT_NOT_FOUND',
          message: rootFallback.message || `Workspace "${cleanSlug}" was not found.`,
        };
      }
    }

    if (
      (infoRes.status === 'NETWORK_ERROR' || infoRes.status === 'TIMEOUT') &&
      !fallbackTenant
    ) {
      return {
        success: false,
        status: infoRes.status,
        message: infoRes.message || 'Cannot connect to server. Please check your internet connection.',
      };
    }

    const verifiedOrigin =
      infoRes.status === 'NETWORK_ERROR' || infoRes.status === 'TIMEOUT'
        ? await getRootOrigin()
        : infoRes.resolvedOrigin || candidateOrigin;
    const resolvedTenant: TenantInfo | null =
      infoRes.success && infoRes.tenant ? infoRes.tenant : fallbackTenant;

    const saved = await setWorkspaceSession(cleanSlug, verifiedOrigin, resolvedTenant);

    set({
      tenantSlug: saved.slug,
      tenantOrigin: saved.origin,
      tenant: saved.tenant,
      rootLoginMode: 'workspace',
      workspaceErrorBanner: null,
      error: null,
    });

    return {
      success: true,
      tenant: saved.tenant,
    };
  },

  selectWorkspaceByOrigin: async (origin, slugHint = null) => {
    closeMeetingSocket();
    const cleanHint = slugHint ? normalizeTenantSlug(slugHint) : null;
    let infoRes = await getTenantInfo(origin, cleanHint);

    if (
      (infoRes.status === 'NETWORK_ERROR' || infoRes.status === 'TIMEOUT') &&
      cleanHint
    ) {
      const rootOrigin = await getRootOrigin();
      const rootFallback = await getTenantInfo(rootOrigin, cleanHint);
      if (rootFallback.success || rootFallback.httpStatus === 404) {
        infoRes = rootFallback;
      }
    }

    if (!infoRes.success || infoRes.isRootDomain || !infoRes.tenant) {
      return {
        success: false,
        status: infoRes.status || infoRes.code || 'TENANT_NOT_FOUND',
        message: infoRes.message || 'No workspace found for this Company URL.',
      };
    }

    const verifiedOrigin = infoRes.resolvedOrigin || origin;
    const saved = await setWorkspaceSession(
      infoRes.tenant.slug,
      verifiedOrigin,
      infoRes.tenant
    );

    set({
      tenantSlug: saved.slug,
      tenantOrigin: saved.origin,
      tenant: saved.tenant,
      rootLoginMode: 'workspace',
      workspaceErrorBanner: null,
      error: null,
    });

    return {
      success: true,
      tenant: saved.tenant,
    };
  },

  refreshTenantInfo: async () => {
    const { tenantSlug, tenantOrigin, isAuthenticated, user } = get();
    if (!tenantSlug || user?.scope === 'platform') return;

    const res = await getTenantInfo(tenantOrigin);
    if (res.httpStatus === 404 && res.code === 'TENANT_NOT_FOUND') {
      if (isAuthenticated) {
        closeMeetingSocket();
        await clearLocalAuthStorage().catch(() => {});
      }
      await clearWorkspaceSession();
      set({
        ...(isAuthenticated
          ? {
            user: null,
            token: null,
            isAuthenticated: false,
            activeCompanyId: null,
            activeCompany: null,
            didSignOut: true,
          }
          : {}),
        tenantSlug: null,
        tenantOrigin: null,
        tenant: null,
        rootLoginMode: 'workspace',
        workspaceErrorBanner: res.message || `Workspace "${tenantSlug}" was not found.`,
      });
      return;
    }

    if (res.success && res.tenant) {
      const updatedOrigin = res.resolvedOrigin || tenantOrigin;
      await setWorkspaceSession(tenantSlug, updatedOrigin, res.tenant);
      await updateCachedTenantInfo(res.tenant);
      set({
        tenant: res.tenant,
        tenantOrigin: updatedOrigin,
      });
    }
  },

  switchWorkspace: async (bannerMessage = null) => {
    const { isAuthenticated } = get();
    if (isAuthenticated) {
      await unregisterDevicePushToken().catch(() => {});
      logoutUser().catch(() => {});
    }
    closeMeetingSocket();
    await Promise.all([clearLocalAuthStorage(), clearWorkspaceSession()]).catch((err) => {
      console.error('Error switching workspace:', err);
    });

    set({
      user: null,
      token: null,
      isAuthenticated: false,
      isLoading: false,
      activeCompanyId: null,
      activeCompany: null,
      tenantSlug: null,
      tenantOrigin: null,
      tenant: null,
      rootLoginMode: 'workspace',
      didSignOut: true,
      error: null,
      workspaceErrorBanner: bannerMessage || null,
      loginSuccessMessage: null,
    });
  },

  login: async (username: string, password: string, portal?: 'developer'): Promise<LoginResult> => {
    set({ isLoading: true, error: null, workspaceErrorBanner: null });
    try {
      const deviceId = await getDeviceId();
      const response = await loginUser({
        username,
        password,
        deviceId,
        ...(portal === 'developer' ? { portal: 'developer' } : {}),
      });

      if (!response.success) {
        if (response.httpStatus === 404 && response.code === 'TENANT_NOT_FOUND') {
          await clearWorkspaceSession();
          set({
            isLoading: false,
            tenantSlug: null,
            tenantOrigin: null,
            tenant: null,
            workspaceErrorBanner: response.message || 'Workspace not found.',
            error: response.message || 'Workspace not found.',
          });
        } else {
          set({
            isLoading: false,
            error: response.message || 'Login failed. Please verify credentials.',
          });
        }
        return {
          success: false,
          status: response.status || response.code,
          message: response.message,
        };
      }

      const user: UserData = response.user;
      const token: string = response.token;
      const isPlatformUser = user.scope === 'platform' || portal === 'developer';

      let { tenantSlug, tenantOrigin, tenant } = get();
      if (isPlatformUser) {
        await clearWorkspaceSession();
        tenantSlug = null;
        tenantOrigin = null;
        tenant = null;
      } else if (user.tenant_slug) {
        const nextOrigin =
          tenantOrigin && tenantSlug === user.tenant_slug
            ? tenantOrigin
            : buildTenantOriginFromSlug(user.tenant_slug, user.tenant_url);
        const saved = await setWorkspaceSession(user.tenant_slug, nextOrigin, tenant);
        tenantSlug = saved.slug;
        tenantOrigin = saved.origin;
      }

      const activeCompanyId = isPlatformUser
        ? null
        : user.company_id || (user.companies?.[0]?.id ?? 1);
      const activeCompany = isPlatformUser
        ? null
        : user.companies?.find((c) => c.id === activeCompanyId) ||
          user.companies?.[0] ||
          null;

      // Persist in AsyncStorage
      await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
      await AsyncStorage.setItem(TOKEN_KEY, token);
      if (activeCompanyId) {
        await AsyncStorage.setItem(ACTIVE_COMPANY_KEY, String(activeCompanyId));
      } else {
        await AsyncStorage.removeItem(ACTIVE_COMPANY_KEY);
      }

      set({
        user,
        token,
        isAuthenticated: true,
        isLoading: false,
        activeCompanyId,
        activeCompany,
        tenantSlug,
        tenantOrigin,
        tenant,
        didSignOut: false,
        error: null,
        loginSuccessMessage: 'Login successfully',
      });

      // Fetch user permissions for mobile module access control
      usePermissionStore.getState().fetchPermissions().catch(() => {});

      return { success: true };
    } catch (err: any) {
      const message = err.message || 'An unexpected error occurred during login.';
      set({ isLoading: false, error: message });
      return { success: false, message };
    }
  },

  logout: async () => {
    const { user } = get();
    const isPlatformUser = user?.scope === 'platform';

    await unregisterDevicePushToken().catch(() => {});

    // Non-blocking fire-and-forget server logout notification
    logoutUser().catch((err) => console.log('Server logout note:', err));
    closeMeetingSocket();

    try {
      await clearLocalAuthStorage();
      if (isPlatformUser) {
        await clearWorkspaceSession();
      }
    } catch (err) {
      console.error('Error clearing local storage on logout:', err);
    }

    set({
      user: null,
      token: null,
      isAuthenticated: false,
      isLoading: false,
      activeCompanyId: null,
      activeCompany: null,
      didSignOut: true,
      error: null,
      loginSuccessMessage: null,
      ...(isPlatformUser
        ? {
          tenantSlug: null,
          tenantOrigin: null,
          tenant: null,
          rootLoginMode: 'workspace',
        }
        : {}),
    });
  },

  switchCompany: async (companyId: number) => {
    const { user } = get();
    if (!user) return;

    await AsyncStorage.setItem(ACTIVE_COMPANY_KEY, String(companyId));
    const activeCompany = user.companies?.find((c) => c.id === companyId) || null;

    set({
      activeCompanyId: companyId,
      activeCompany,
    });
  },

  updateUserProfile: async (updatedFields: Partial<UserData>) => {
    const { user } = get();
    if (!user) return;
    const updated = { ...user, ...updatedFields };
    await AsyncStorage.setItem(USER_KEY, JSON.stringify(updated));
    set({ user: updated });
  },

  clearError: () => set({ error: null }),
}));
