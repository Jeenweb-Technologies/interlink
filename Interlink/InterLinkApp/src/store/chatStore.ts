import { create } from 'zustand';
import { getConversations, ChatConversation } from '../api/chatApi';

interface ChatBadgeState {
  unreadCount: number;
  activeConversationId: number | null;
  setUnreadCount: (count: number) => void;
  setActiveConversationId: (convId: number | null) => void;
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

  setUnreadCount: (count: number) =>
    set({ unreadCount: Math.max(0, Number(count) || 0) }),

  setActiveConversationId: (convId: number | null) =>
    set({ activeConversationId: convId != null ? Number(convId) : null }),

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

  resetUnreadCount: () => set({ unreadCount: 0, activeConversationId: null }),
}));
