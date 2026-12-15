import { create } from 'zustand';
import {
  deleteNotificationApi,
  fetchNotificationsApi,
  markAllNotificationsReadApi,
  markNotificationReadApi,
  NotificationItem,
} from '../api/notificationApi';

interface NotificationState {
  notifications: NotificationItem[];
  unreadCount: number;
  loading: boolean;
  setFromResponse: (list: NotificationItem[], unreadCount?: number) => void;
  prependNotification: (notif: NotificationItem) => void;
  fetchNotifications: (limit?: number, options?: { silent?: boolean }) => Promise<void>;
  markRead: (id: number) => Promise<void>;
  markAllRead: () => Promise<void>;
  deleteNotif: (id: number) => Promise<void>;
  reset: () => void;
}

export const useNotificationStore = create<NotificationState>((set, get) => ({
  notifications: [],
  unreadCount: 0,
  loading: false,

  setFromResponse: (list, unreadCount) => {
    const safeList = Array.isArray(list) ? list : [];
    const computedUnread =
      typeof unreadCount === 'number'
        ? unreadCount
        : safeList.filter((n) => !n.is_read).length;
    set({
      notifications: safeList,
      unreadCount: Math.max(0, Number(computedUnread) || 0),
    });
  },

  prependNotification: (notif) => {
    if (!notif || !notif.id) return;
    set((state) => {
      const exists = state.notifications.some((n) => Number(n.id) === Number(notif.id));
      if (exists) {
        return {
          notifications: state.notifications.map((n) =>
            Number(n.id) === Number(notif.id) ? { ...n, ...notif } : n
          ),
        };
      }
      const nextList = [notif, ...state.notifications];
      const nextUnread = notif.is_read ? state.unreadCount : state.unreadCount + 1;
      return {
        notifications: nextList,
        unreadCount: nextUnread,
      };
    });
  },

  fetchNotifications: async (limit = 25, options) => {
    if (!options?.silent) {
      set({ loading: true });
    }
    try {
      const res = await fetchNotificationsApi(limit);
      if (res.success) {
        set({
          notifications: Array.isArray(res.data) ? res.data : [],
          unreadCount: Number(res.unreadCount) || 0,
        });
      }
    } catch {
      // ignore transient errors
    } finally {
      if (!options?.silent) {
        set({ loading: false });
      }
    }
  },

  markRead: async (id) => {
    const target = get().notifications.find((n) => Number(n.id) === Number(id));
    set((state) => ({
      notifications: state.notifications.map((n) =>
        Number(n.id) === Number(id) ? { ...n, is_read: true } : n
      ),
      unreadCount: target && !target.is_read ? Math.max(0, state.unreadCount - 1) : state.unreadCount,
    }));
    markNotificationReadApi(id).catch(() => {});
  },

  markAllRead: async () => {
    try {
      await markAllNotificationsReadApi();
      set((state) => ({
        notifications: state.notifications.map((n) => ({ ...n, is_read: true })),
        unreadCount: 0,
      }));
    } catch {
      // ignore
    }
  },

  deleteNotif: async (id) => {
    const target = get().notifications.find((n) => Number(n.id) === Number(id));
    set((state) => ({
      notifications: state.notifications.filter((n) => Number(n.id) !== Number(id)),
      unreadCount: target && !target.is_read ? Math.max(0, state.unreadCount - 1) : state.unreadCount,
    }));
    deleteNotificationApi(id).catch(() => {});
  },

  reset: () => set({ notifications: [], unreadCount: 0, loading: false }),
}));
