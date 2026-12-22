import { create } from 'zustand';
import { getConversations, ChatConversation } from '../api/chatApi';

interface ChatBadgeState {
  unreadCount: number;
  activeConversationId: number | null;
  pendingNotificationConvId: number | null;
  pendingDeepLink: string | null;
  setUnreadCount: (count: number) => void;
  setActiveConversationId: (convId: number | null) => void;
  setPendingNotificationConvId: (convId: number | null) => void;
  setPendingDeepLink: (link: string | null) => void;
  refreshUnreadCount: () => Promise<void>;
  resetUnreadCount: () => void;
}

const extractConversations = (res: any): ChatConversation[] => {
  if (!res) return [];
  if (Array.isArray(res.conversations)) return res.conversations;
  if (res.data && Array.isArray(res.data.conversations)) return res.data.conversations;
  if (Array.isArray(res.data)) return res.data;
  return [];
};

export const useChatStore = create<ChatBadgeState>((set) => ({
  unreadCount: 0,
  activeConversationId: null,
  pendingNotificationConvId: null,
  pendingDeepLink: null,

  setUnreadCount: (count: number) =>
    set({ unreadCount: Math.max(0, Number(count) || 0) }),

  setActiveConversationId: (convId: number | null) =>
    set({ activeConversationId: convId != null ? Number(convId) : null }),

  setPendingNotificationConvId: (convId: number | null) =>
    set({ pendingNotificationConvId: convId != null && !Number.isNaN(Number(convId)) ? Number(convId) : null }),

  setPendingDeepLink: (link: string | null) =>
    set({ pendingDeepLink: link ? String(link) : null }),

  refreshUnreadCount: async () => {
    try {
      const res = await getConversations();
      if (res?.success) {
        const list = extractConversations(res);
        const total = list.reduce(
          (acc, conv) => acc + (Number(conv.unread_count) || 0),
          0
        );
        set({ unreadCount: Math.max(0, total) });
      }
    } catch {
      // Quietly ignore transient badge refresh errors
    }
  },

  resetUnreadCount: () =>
    set({
      unreadCount: 0,
      activeConversationId: null,
      pendingNotificationConvId: null,
      pendingDeepLink: null,
    }),
}));
