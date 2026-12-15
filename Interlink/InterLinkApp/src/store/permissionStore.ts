import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getMyPermissions } from '../api/authApi';
import { useAuthStore } from './authStore';

const PERMISSIONS_KEY = '@interlink_user_permissions';
const IS_ADMIN_KEY = '@interlink_is_admin';
const ENABLED_MODULES_KEY = '@interlink_enabled_modules';

export interface ActionPermission {
  read: boolean;
  write: boolean;
  update: boolean;
  delete: boolean;
}

export type PermissionAction = 'read' | 'write' | 'update' | 'delete';

export const MASTER_TO_MODULE_MAP: Record<string, string> = {
  projects: 'projects',
  tasks: 'tasks',
  tickets: 'tickets',
  notes: 'notes',
  chat: 'chat',
  chat_settings_master: 'chat',
  meetings: 'meetings',
  mail: 'mail',
  mail_connections: 'mail',
  mail_rules: 'mail',
  mail_directory: 'mail',
  mail_audit: 'mail',
  knowledge_base: 'knowledge_base',
  documents: 'documents',
  document_policies: 'documents',
  document_approvals: 'documents',
  document_retention: 'documents',
  document_audit: 'documents',
  attendance: 'attendance',
  timesheets: 'timesheets',
  performance: 'performance',
  performance_reviews: 'performance',
  performance_admin: 'performance',
  performance_reports: 'performance',
  expenses: 'expenses',
  expense_approvals: 'expenses',
  expense_finance: 'expenses',
  expense_settings: 'expenses',
  expense_reports: 'expenses',
  workflows: 'workflows',
  calendar: 'calendar',
  reminders: 'reminders',
  announcements: 'announcements',
  polls: 'polls',
  analytics_reports: 'analytics',
  scheduled_reports: 'analytics',
};

export const isSuperAdminRole = (role?: string | null): boolean => {
  const r = String(role || '').toLowerCase().trim();
  return r === 'super_admin' || r === 'super admin' || r === 'developer';
};

export const isTenantAdminRole = (role?: string | null): boolean => {
  return String(role || '').toLowerCase().trim() === 'admin';
};

export const isAdminOrSuperRole = (role?: string | null): boolean => {
  return isTenantAdminRole(role) || isSuperAdminRole(role);
};

export const getModuleForMaster = (masterName?: string | null): string | null => {
  if (!masterName) return null;
  return MASTER_TO_MODULE_MAP[masterName] || null;
};

interface PermissionState {
  permissions: Record<string, ActionPermission>;
  enabledModules: string[] | null;
  isAdmin: boolean;
  isDeveloper: boolean;
  loading: boolean;
  hasLoaded: boolean;

  fetchPermissions: () => Promise<void>;
  hasModule: (moduleKey?: string | null) => boolean;
  hasPermission: (masterName: string, action?: PermissionAction) => boolean;
  clearPermissions: () => Promise<void>;
}

export const usePermissionStore = create<PermissionState>((set, get) => ({
  permissions: {},
  enabledModules: null,
  isAdmin: false,
  isDeveloper: false,
  loading: false,
  hasLoaded: false,

  fetchPermissions: async () => {
    const authState = useAuthStore.getState();
    const user = authState.user;

    if (!user) {
      set({
        permissions: {},
        enabledModules: null,
        isAdmin: false,
        isDeveloper: false,
        loading: false,
        hasLoaded: true,
      });
      return;
    }

    // Super Admin / Developer roles always have unrestricted platform-wide access
    if (isSuperAdminRole(user.role)) {
      set({
        isAdmin: true,
        isDeveloper: true,
        permissions: {},
        enabledModules: null,
        loading: false,
        hasLoaded: true,
      });
      return;
    }

    set({ loading: true });
    try {
      // 1. Try restoring from cache first if not yet loaded
      if (!get().hasLoaded) {
        const [cachedPerms, cachedAdmin, cachedModules] = await Promise.all([
          AsyncStorage.getItem(PERMISSIONS_KEY),
          AsyncStorage.getItem(IS_ADMIN_KEY),
          AsyncStorage.getItem(ENABLED_MODULES_KEY),
        ]);
        if (cachedPerms || cachedModules) {
          try {
            const parsedModules = cachedModules ? JSON.parse(cachedModules) : null;
            set({
              permissions: cachedPerms ? JSON.parse(cachedPerms) : {},
              isAdmin: cachedAdmin === 'true' || isTenantAdminRole(user.role),
              isDeveloper: false,
              enabledModules: Array.isArray(parsedModules) ? parsedModules : null,
              hasLoaded: true,
            });
          } catch {
            // Ignore parse errors
          }
        }
      }

      // 2. Fetch fresh permissions & enabled tenant modules from API
      const res = await getMyPermissions();
      if (res.success) {
        const rawPerms = (res as any).permissions || res.data?.permissions || {};
        const isDev = Boolean((res as any).isDeveloper || res.data?.isDeveloper);
        const isAdmin = Boolean(
          isDev ||
            (res as any).isAdmin ||
            res.data?.isAdmin ||
            isTenantAdminRole(user.role)
        );
        const rawModules =
          (res as any).enabledModules ??
          res.data?.enabledModules ??
          (user as any).enabledModules ??
          user.modules;
        const enabledModules = !isDev && Array.isArray(rawModules) ? rawModules : null;

        await Promise.all([
          AsyncStorage.setItem(PERMISSIONS_KEY, JSON.stringify(rawPerms)),
          AsyncStorage.setItem(IS_ADMIN_KEY, String(isAdmin)),
          enabledModules
            ? AsyncStorage.setItem(ENABLED_MODULES_KEY, JSON.stringify(enabledModules))
            : AsyncStorage.removeItem(ENABLED_MODULES_KEY),
        ]);

        set({
          permissions: rawPerms,
          isAdmin,
          isDeveloper: isDev,
          enabledModules,
          loading: false,
          hasLoaded: true,
        });
      } else {
        set({
          isAdmin: isTenantAdminRole(user.role),
          isDeveloper: false,
          loading: false,
          hasLoaded: true,
        });
      }
    } catch (err) {
      console.warn('Failed to fetch user permissions:', err);
      set({
        isAdmin: isTenantAdminRole(user.role),
        isDeveloper: false,
        loading: false,
        hasLoaded: true,
      });
    }
  },

  hasModule: (moduleKey?: string | null): boolean => {
    if (!moduleKey) return true;
    const authState = useAuthStore.getState();
    const user = authState.user;
    if (!user) return false;
    if (get().isDeveloper || isSuperAdminRole(user.role)) {
      return true;
    }

    const storeModules = get().enabledModules;
    if (Array.isArray(storeModules)) {
      return storeModules.includes(moduleKey);
    }

    const userModules = (user as any).enabledModules || user.modules;
    if (Array.isArray(userModules)) {
      return userModules.includes(moduleKey);
    }

    return true;
  },

  hasPermission: (masterName: string, action: PermissionAction = 'read'): boolean => {
    const authState = useAuthStore.getState();
    const user = authState.user;
    if (!user) return false;

    // Super Admin / Developer always has full access
    if (get().isDeveloper || isSuperAdminRole(user.role)) {
      return true;
    }

    // Tenant module entitlement applies to ALL tenant roles (both admin & normal user)
    const modKey = getModuleForMaster(masterName);
    if (modKey && !get().hasModule(modKey)) {
      return false;
    }

    // Tenant Admin has access to all enabled modules and core masters
    if (get().isAdmin || isTenantAdminRole(user.role)) {
      return true;
    }

    // Standard User requires explicit CRUD permission from their UserType
    const { permissions } = get();
    const modPerm = permissions[masterName];
    if (!modPerm) return false;

    return Boolean(modPerm[action]);
  },

  clearPermissions: async () => {
    await Promise.all([
      AsyncStorage.removeItem(PERMISSIONS_KEY),
      AsyncStorage.removeItem(IS_ADMIN_KEY),
      AsyncStorage.removeItem(ENABLED_MODULES_KEY),
    ]);
    set({
      permissions: {},
      enabledModules: null,
      isAdmin: false,
      isDeveloper: false,
      loading: false,
      hasLoaded: false,
    });
  },
}));
