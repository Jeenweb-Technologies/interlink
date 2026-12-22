import { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useLocation } from "react-router-dom";
import {
    getConversations,
    getMessages,
    postChatMessage,
    markConversationRead,
    updateConversationPreferences,
    getMyChatPermissions,
    toggleReaction,
    togglePinChatMessage,
    toggleBookmarkChatMessage,
    editChatMessage,
    deleteChatMessage,
    reportChatMessage
} from "../api/chatApi";
import { usePermission } from "./PermissionContext";
import { createInterlinkSocket } from "../utils/socketConfig";
import {
    playChatNotificationChime,
    resolveKbCardForIncomingMessage
} from "../utils/chatHelpers";

const MAX_FLOATING_CHATS = 2;
const CHAT_PREFS_STORAGE_KEY = "interlink_floating_chat_prefs";

const readChatPrefs = () => {
    try {
        const parsed = JSON.parse(localStorage.getItem(CHAT_PREFS_STORAGE_KEY) || "{}");
        return {
            soundEnabled: parsed.soundEnabled !== false,
            autoPopupEnabled: parsed.autoPopupEnabled !== false
        };
    } catch {
        return { soundEnabled: true, autoPopupEnabled: true };
    }
};

const FloatingChatContext = createContext(null);

const isDeveloperUser = (role) => {
    const r = String(role || "").toLowerCase();
    return r === "super_admin" || r === "super admin" || r === "developer";
};

const readStoredUser = () => {
    try {
        return JSON.parse(localStorage.getItem("user") || "{}");
    } catch {
        return {};
    }
};

const updateMessageInMap = (prev, messageId, conversationId, updater) => {
    const convKey = conversationId ? String(conversationId) : null;
    const keys = convKey && prev[convKey] ? [convKey] : Object.keys(prev);
    let changed = false;
    const next = { ...prev };
    keys.forEach((k) => {
        if (prev[k]?.some((m) => String(m.id) === String(messageId))) {
            changed = true;
            next[k] = prev[k].map((m) =>
                String(m.id) === String(messageId) ? updater(m) : m
            );
        }
    });
    return changed ? next : prev;
};

export function FloatingChatProvider({ children }) {
    const location = useLocation();
    const { hasModule, hasPermission, isAdmin, loading: permissionLoading } = usePermission();

    const user = readStoredUser();
    const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
    const isDeveloper = isDeveloperUser(user.role);
    const canWriteChat = isAdmin || hasPermission("chat", "write");
    const canUseFloatingChat =
        !permissionLoading &&
        Boolean(token) &&
        Boolean(user?.id) &&
        !isDeveloper &&
        hasModule("chat") &&
        (isAdmin || hasPermission("chat", "read"));

    const isOnChatRoute = location.pathname.startsWith("/chat");

    const [openChats, setOpenChats] = useState([]);
    const [conversationsById, setConversationsById] = useState({});
    const [messagesByConvId, setMessagesByConvId] = useState({});
    const [loadingMessagesByConvId, setLoadingMessagesByConvId] = useState({});
    const [onlineUserIds, setOnlineUserIds] = useState([]);
    const [lastActiveByUserId, setLastActiveByUserId] = useState({});
    const [typingByConvId, setTypingByConvId] = useState({});
    const [myChatPermissions, setMyChatPermissions] = useState(null);
    const [focusedConvId, setFocusedConvId] = useState(null);
    const [isLauncherOpenState, setIsLauncherOpenState] = useState(false);
    const [chatPrefs, setChatPrefs] = useState(readChatPrefs);

    const socketRef = useRef(null);
    const openChatsRef = useRef(openChats);
    const conversationsRef = useRef(conversationsById);
    const isOnChatRouteRef = useRef(isOnChatRoute);
    const focusedConvIdRef = useRef(focusedConvId);
    const chatPrefsRef = useRef(chatPrefs);
    const userIdRef = useRef(user?.id);
    const fetchedMessageConvsRef = useRef(new Set());

    useEffect(() => {
        openChatsRef.current = openChats;
    }, [openChats]);

    useEffect(() => {
        conversationsRef.current = conversationsById;
    }, [conversationsById]);

    useEffect(() => {
        isOnChatRouteRef.current = isOnChatRoute;
        if (isOnChatRoute) {
            focusedConvIdRef.current = null;
            queueMicrotask(() => {
                setFocusedConvId(null);
                setIsLauncherOpenState(false);
            });
        }
    }, [isOnChatRoute]);

    useEffect(() => {
        focusedConvIdRef.current = focusedConvId;
    }, [focusedConvId]);

    useEffect(() => {
        chatPrefsRef.current = chatPrefs;
    }, [chatPrefs]);

    const updateChatPrefs = useCallback((patch) => {
        setChatPrefs((prev) => {
            const next = { ...prev, ...patch };
            try {
                localStorage.setItem(CHAT_PREFS_STORAGE_KEY, JSON.stringify(next));
            } catch {
                // Ignore storage quota errors
            }
            return next;
        });
    }, []);

    useEffect(() => {
        userIdRef.current = user?.id;
    }, [user?.id]);

    const syncConversationsCache = useCallback(async () => {
        if (!canUseFloatingChat) return {};
        try {
            const res = await getConversations();
            if (res.data?.success && Array.isArray(res.data.conversations)) {
                const map = {};
                const activeMap = {};
                res.data.conversations.forEach((c) => {
                    map[String(c.id)] = c;
                    if (c.other_user_id && c.other_user_last_active) {
                        activeMap[String(c.other_user_id)] = c.other_user_last_active;
                    }
                });
                setConversationsById((prev) => ({ ...prev, ...map }));
                setLastActiveByUserId((prev) => ({ ...prev, ...activeMap }));
                return map;
            }
        } catch {
            // Silent fallback
        }
        return conversationsRef.current;
    }, [canUseFloatingChat]);

    const loadConversationMessages = useCallback(async (convId) => {
        const key = String(convId);
        if (!convId || !canUseFloatingChat) return;
        setLoadingMessagesByConvId((prev) => ({ ...prev, [key]: true }));
        try {
            const res = await getMessages(convId, 50);
            if (res.data?.success && Array.isArray(res.data.messages)) {
                fetchedMessageConvsRef.current.add(key);
                setMessagesByConvId((prev) => {
                    const existing = prev[key] || [];
                    const mergedMap = new Map();
                    res.data.messages.forEach((m) => mergedMap.set(String(m.id), m));
                    existing.forEach((m) => {
                        if (!mergedMap.has(String(m.id))) {
                            mergedMap.set(String(m.id), m);
                        }
                    });
                    const merged = Array.from(mergedMap.values()).sort(
                        (a, b) => Number(a.id) - Number(b.id)
                    );
                    return { ...prev, [key]: merged };
                });
            }
        } catch {
            // Keep any real-time messages already received
        } finally {
            setLoadingMessagesByConvId((prev) => ({ ...prev, [key]: false }));
        }
    }, [canUseFloatingChat]);

    const emitUnreadSync = useCallback((updatedMap) => {
        const unreadConversationsCount = Object.values(updatedMap).filter(
            (c) => Number(c?.unread_count || 0) > 0
        ).length;
        const totalUnreadCount = Object.values(updatedMap).reduce(
            (acc, c) => acc + Number(c?.unread_count || 0),
            0
        );
        window.dispatchEvent(
            new CustomEvent("chat_unread_updated", {
                detail: { unreadConversationsCount, totalUnreadCount }
            })
        );
    }, []);

    const markFloatingChatRead = useCallback(
        async (convId) => {
            const key = String(convId);
            setOpenChats((prev) =>
                prev.map((item) =>
                    String(item.conversationId) === key ? { ...item, unreadInDock: 0 } : item
                )
            );

            setConversationsById((prev) => {
                const target = prev[key];
                if (!target || Number(target.unread_count || 0) === 0) return prev;
                const next = { ...prev, [key]: { ...target, unread_count: 0 } };
                emitUnreadSync(next);
                return next;
            });

            try {
                await markConversationRead(convId);
            } catch {
                // Silent ignore
            }
        },
        [emitUnreadSync]
    );

    /**
     * Updates LRU timestamp for a floating chat and optionally marks it read.
     */
    const touchFloatingChat = useCallback(
        (convId, { markRead = true } = {}) => {
            const key = String(convId);
            const now = Date.now();
            setFocusedConvId(key);
            setOpenChats((prev) =>
                prev.map((item) =>
                    String(item.conversationId) === key
                        ? {
                              ...item,
                              lastUsedAt: now,
                              unreadInDock: markRead ? 0 : item.unreadInDock
                          }
                        : item
                )
            );
            if (markRead) {
                markFloatingChatRead(convId);
            }
        },
        [markFloatingChatRead]
    );

    /**
     * Opens (or updates) a floating chat box for a specific conversation using
     * a max-2 slot limit with Least-Recently-Used (LRU) eviction.
     */
    const openFloatingChat = useCallback(
        async (convId, { fromNotification = false, isMinimized = false } = {}) => {
            if (!convId || !canUseFloatingChat) return;
            const key = String(convId);

            if (socketRef.current?.connected) {
                socketRef.current.emit("join_conversation", Number(convId));
            }

            if (!fetchedMessageConvsRef.current.has(key)) {
                loadConversationMessages(convId);
            }

            let replacedConvId = null;
            setOpenChats((prev) => {
                const existingIdx = prev.findIndex(
                    (item) => String(item.conversationId) === key
                );
                if (existingIdx !== -1) {
                    const existing = prev[existingIdx];
                    const isFocused = !existing.isMinimized && focusedConvIdRef.current === key;
                    return prev.map((item, idx) => {
                        if (idx !== existingIdx) return item;
                        if (fromNotification) {
                            return {
                                ...item,
                                unreadInDock: isFocused ? 0 : item.unreadInDock + 1
                            };
                        }
                        return {
                            ...item,
                            isMinimized: false,
                            lastUsedAt: Date.now(),
                            unreadInDock: 0
                        };
                    });
                }

                const newEntry = {
                    conversationId: Number(convId),
                    isMinimized,
                    lastUsedAt: Date.now(),
                    unreadInDock: fromNotification ? 1 : 0
                };

                if (prev.length < MAX_FLOATING_CHATS) {
                    return [...prev, newEntry];
                }

                // Evict the Least Recently Used (smallest lastUsedAt) window
                let lruIndex = 0;
                for (let i = 1; i < prev.length; i++) {
                    if (prev[i].lastUsedAt < prev[lruIndex].lastUsedAt) {
                        lruIndex = i;
                    }
                }
                replacedConvId = prev[lruIndex]?.conversationId ?? null;
                const next = [...prev];
                next[lruIndex] = newEntry;
                return next;
            });

            if (replacedConvId && socketRef.current?.connected) {
                socketRef.current.emit("leave_conversation", Number(replacedConvId));
            }

            if (!fromNotification) {
                setFocusedConvId(key);
                markFloatingChatRead(convId);
            }
        },
        [canUseFloatingChat, loadConversationMessages, markFloatingChatRead]
    );

    const closeFloatingChat = useCallback((convId) => {
        const key = String(convId);
        setOpenChats((prev) => prev.filter((item) => String(item.conversationId) !== key));
        if (focusedConvIdRef.current === key) {
            setFocusedConvId(null);
        }
        if (socketRef.current?.connected) {
            socketRef.current.emit("leave_conversation", Number(convId));
        }
    }, []);

    const toggleMinimizeFloatingChat = useCallback(
        (convId) => {
            const key = String(convId);
            const current = openChatsRef.current.find(
                (item) => String(item.conversationId) === key
            );
            if (!current) return;
            const willExpand = current.isMinimized;

            setOpenChats((prev) =>
                prev.map((item) => {
                    if (String(item.conversationId) !== key) return item;
                    return {
                        ...item,
                        isMinimized: !item.isMinimized,
                        lastUsedAt: Date.now(),
                        unreadInDock: willExpand ? 0 : item.unreadInDock
                    };
                })
            );

            if (willExpand) {
                setFocusedConvId(key);
                markFloatingChatRead(convId);
            } else if (focusedConvIdRef.current === key) {
                setFocusedConvId(null);
            }
        },
        [markFloatingChatRead]
    );

    const sendMessageFromFloatingBox = useCallback(
        async (convId, { messageText = "", file = null, parentMessageId = null }) => {
            const trimmed = (messageText || "").trim();
            if (!trimmed && !file) return null;
            const key = String(convId);

            const res = await postChatMessage(
                convId,
                {
                    messageText: trimmed,
                    messageType: "TEXT",
                    parentMessageId: parentMessageId || null
                },
                file
            );
            if (res.data?.success && res.data.message) {
                const sentMsg = res.data.message;
                setMessagesByConvId((prev) => {
                    const current = prev[key] || [];
                    if (current.some((m) => String(m.id) === String(sentMsg.id))) return prev;
                    return { ...prev, [key]: [...current, sentMsg] };
                });
                setConversationsById((prev) => {
                    const existing = prev[key];
                    if (!existing) return prev;
                    return {
                        ...prev,
                        [key]: {
                            ...existing,
                            last_message_id: sentMsg.id,
                            last_message_text: sentMsg.message_text,
                            last_message_type: sentMsg.message_type,
                            last_message_time: sentMsg.created_at,
                            last_message_sender_id: sentMsg.sender_id,
                            last_message_sender_name: sentMsg.sender_name,
                            unread_count: 0
                        }
                    };
                });
                touchFloatingChat(convId, { markRead: true });
                return sentMsg;
            }
            return null;
        },
        [touchFloatingChat]
    );

    const toggleMuteFromFloatingBox = useCallback(async (convId) => {
        const key = String(convId);
        const existing = conversationsRef.current[key];
        const nextMuted = !existing?.is_muted;
        await updateConversationPreferences(convId, { isMuted: nextMuted });
        setConversationsById((prev) => {
            if (!prev[key]) return prev;
            return {
                ...prev,
                [key]: { ...prev[key], is_muted: nextMuted }
            };
        });
        return nextMuted;
    }, []);

    const togglePinConversationInFloatingBox = useCallback(async (convId) => {
        const key = String(convId);
        const existing = conversationsRef.current[key];
        const nextPinned = !existing?.is_pinned;
        await updateConversationPreferences(convId, { isPinned: nextPinned });
        setConversationsById((prev) => {
            if (!prev[key]) return prev;
            return {
                ...prev,
                [key]: { ...prev[key], is_pinned: nextPinned }
            };
        });
        return nextPinned;
    }, []);

    const reactToMessageInFloatingBox = useCallback(async (convId, messageId, emoji) => {
        const res = await toggleReaction(messageId, emoji, convId);
        if (res.data?.success) {
            setMessagesByConvId((prev) =>
                updateMessageInMap(prev, messageId, convId, (m) => ({
                    ...m,
                    reactions: res.data.reactions
                }))
            );
        }
        return res.data;
    }, []);

    const togglePinMessageInFloatingBox = useCallback(async (convId, messageId, fallbackPinned) => {
        const res = await togglePinChatMessage(messageId);
        if (res.data?.success) {
            const nextPinned = res.data.result?.isPinned ?? fallbackPinned;
            setMessagesByConvId((prev) =>
                updateMessageInMap(prev, messageId, convId, (m) => ({
                    ...m,
                    is_pinned: nextPinned
                }))
            );
            return nextPinned;
        }
        return fallbackPinned;
    }, []);

    const toggleBookmarkMessageInFloatingBox = useCallback(async (convId, messageId) => {
        const res = await toggleBookmarkChatMessage(messageId);
        if (res.data?.success) {
            const bookmarked = Boolean(res.data.bookmarked);
            setMessagesByConvId((prev) =>
                updateMessageInMap(prev, messageId, convId, (m) => ({
                    ...m,
                    bookmarked_by_me: bookmarked
                }))
            );
            return bookmarked;
        }
        return null;
    }, []);

    const editMessageInFloatingBox = useCallback(async (convId, messageId, messageText) => {
        const trimmed = (messageText || "").trim();
        if (!trimmed) return false;
        const res = await editChatMessage(messageId, trimmed);
        if (res.data?.success) {
            setMessagesByConvId((prev) =>
                updateMessageInMap(prev, messageId, convId, (m) => ({
                    ...m,
                    message_text: trimmed,
                    is_edited: true
                }))
            );
            return true;
        }
        return false;
    }, []);

    const deleteMessageInFloatingBox = useCallback(async (convId, messageId) => {
        const res = await deleteChatMessage(messageId);
        if (res.data?.success) {
            setMessagesByConvId((prev) =>
                updateMessageInMap(prev, messageId, convId, (m) => ({
                    ...m,
                    is_deleted: true,
                    message_text: "This message was deleted",
                    file_url: null,
                    file_name: null
                }))
            );
            return true;
        }
        return false;
    }, []);

    const reportMessageInFloatingBox = useCallback(async (messageId, reason) => {
        const trimmed = (reason || "").trim();
        if (!trimmed) return false;
        const res = await reportChatMessage(messageId, trimmed);
        return Boolean(res.data?.success);
    }, []);

    const emitTypingState = useCallback((convId, isTyping) => {
        if (!socketRef.current?.connected || !convId) return;
        const currentUser = readStoredUser();
        if (isTyping) {
            socketRef.current.emit("typing", {
                conversationId: Number(convId),
                userName: currentUser.name || "Someone"
            });
        } else {
            socketRef.current.emit("stop_typing", { conversationId: Number(convId) });
        }
    }, []);

    // Load initial permissions & conversations cache
    useEffect(() => {
        if (!canUseFloatingChat) {
            fetchedMessageConvsRef.current.clear();
            queueMicrotask(() => {
                setOpenChats([]);
                setConversationsById({});
                setMessagesByConvId({});
            });
            return;
        }
        queueMicrotask(() => {
            syncConversationsCache();
        });
        getMyChatPermissions()
            .then((res) => {
                if (res.data?.success) {
                    setMyChatPermissions({ ...res.data.permissions, can_write_chat: canWriteChat });
                }
            })
            .catch(() => {});
    }, [canUseFloatingChat, canWriteChat, syncConversationsCache]);

    // Global Socket.IO listener for chat notifications & real-time updates
    useEffect(() => {
        if (!canUseFloatingChat) return;

        const socket = createInterlinkSocket();
        socketRef.current = socket;

        socket.on("connect", () => {
            socket.emit("get_online_users");
            openChatsRef.current.forEach((item) => {
                socket.emit("join_conversation", Number(item.conversationId));
            });
        });

        socket.on("online_users_list", ({ userIds }) => {
            if (Array.isArray(userIds)) {
                setOnlineUserIds(userIds);
            }
        });

        socket.on("presence_update", ({ userId: uid, online, lastActiveAt }) => {
            setOnlineUserIds((prev) => {
                if (online) return [...new Set([...prev, uid])];
                return prev.filter((id) => Number(id) !== Number(uid));
            });
            if (lastActiveAt && uid) {
                setLastActiveByUserId((prev) => ({
                    ...prev,
                    [String(uid)]: lastActiveAt
                }));
            }
        });

        socket.on("new_message", async (newMsg) => {
            if (!newMsg || !newMsg.conversation_id) return;
            const myId = userIdRef.current;
            const isFromMe = myId && String(newMsg.sender_id) === String(myId);

            // Notify other UI consumers (e.g. Sidebar unread counter)
            if (!isFromMe) {
                window.dispatchEvent(new CustomEvent("chat_message_received", { detail: newMsg }));
            }

            const resolvedMsg = await resolveKbCardForIncomingMessage(newMsg);
            const convKey = String(resolvedMsg.conversation_id);

            // Append into any cached/open message list for this conversation
            setMessagesByConvId((prev) => {
                if (!prev[convKey] && !openChatsRef.current.some((c) => String(c.conversationId) === convKey)) {
                    return prev;
                }
                const existing = prev[convKey] || [];
                if (existing.some((m) => String(m.id) === String(resolvedMsg.id))) return prev;
                return { ...prev, [convKey]: [...existing, resolvedMsg] };
            });

            // Resolve conversation metadata (fetch if not cached yet)
            let convMeta = conversationsRef.current[convKey];
            if (!convMeta) {
                const freshMap = await syncConversationsCache();
                convMeta = freshMap[convKey];
                if (!convMeta) {
                    convMeta = {
                        id: resolvedMsg.conversation_id,
                        type: "DIRECT",
                        other_user_id: resolvedMsg.sender_id,
                        other_user_name: resolvedMsg.sender_name || "New Message",
                        is_muted: false,
                        unread_count: isFromMe ? 0 : 1
                    };
                    setConversationsById((prev) => ({ ...prev, [convKey]: convMeta }));
                }
            } else {
                setConversationsById((prev) => {
                    const cur = prev[convKey];
                    if (!cur) return prev;
                    const isFocused =
                        !isOnChatRouteRef.current &&
                        focusedConvIdRef.current === convKey &&
                        openChatsRef.current.some(
                            (o) => String(o.conversationId) === convKey && !o.isMinimized
                        );
                    return {
                        ...prev,
                        [convKey]: {
                            ...cur,
                            last_message_id: resolvedMsg.id,
                            last_message_text: resolvedMsg.message_text,
                            last_message_type: resolvedMsg.message_type,
                            last_message_time: resolvedMsg.created_at,
                            last_message_sender_id: resolvedMsg.sender_id,
                            last_message_sender_name: resolvedMsg.sender_name,
                            unread_count: isFromMe || isFocused ? 0 : Number(cur.unread_count || 0) + 1
                        }
                    };
                });
            }

            if (isFromMe) return;

            // ChatPage manages its own alerts when the user is on /chat
            if (isOnChatRouteRef.current) return;

            // Skip sound & popup for muted conversations
            if (convMeta?.is_muted) return;

            if (chatPrefsRef.current.soundEnabled) {
                playChatNotificationChime();
            }
            if (chatPrefsRef.current.autoPopupEnabled) {
                await openFloatingChat(resolvedMsg.conversation_id, { fromNotification: true });
            }
        });

        socket.on("conversation_read", ({ conversationId, userId: readerId, lastReadMessageId }) => {
            const convKey = String(conversationId);
            if (Number(readerId) === Number(userIdRef.current)) {
                setOpenChats((prev) =>
                    prev.map((item) =>
                        String(item.conversationId) === convKey ? { ...item, unreadInDock: 0 } : item
                    )
                );
                setConversationsById((prev) => {
                    if (!prev[convKey]) return prev;
                    return { ...prev, [convKey]: { ...prev[convKey], unread_count: 0 } };
                });
                return;
            }
            setConversationsById((prev) => {
                const target = prev[convKey];
                if (!target) return prev;
                return {
                    ...prev,
                    [convKey]: {
                        ...target,
                        other_last_read_message_id: Math.max(
                            Number(target.other_last_read_message_id || 0),
                            Number(lastReadMessageId || 0)
                        ),
                        max_other_read_message_id: Math.max(
                            Number(target.max_other_read_message_id || 0),
                            Number(lastReadMessageId || 0)
                        )
                    }
                };
            });
        });

        socket.on("channel_settings_updated", (updatedChan) => {
            const convKey = String(updatedChan?.id);
            setConversationsById((prev) => {
                const target = prev[convKey];
                if (!target) return prev;
                return {
                    ...prev,
                    [convKey]: {
                        ...target,
                        title: updatedChan.title ?? target.title,
                        description: updatedChan.description ?? target.description,
                        is_admin_only: Boolean(updatedChan.is_admin_only)
                    }
                };
            });
        });

        socket.on("user_typing", ({ conversationId, userId: typerId, userName }) => {
            if (String(typerId) === String(userIdRef.current)) return;
            const convKey = String(conversationId);
            setTypingByConvId((prev) => ({
                ...prev,
                [convKey]: { userId: typerId, userName: userName || "Someone" }
            }));
        });

        socket.on("user_stop_typing", ({ conversationId }) => {
            const convKey = String(conversationId);
            setTypingByConvId((prev) => {
                if (!prev[convKey]) return prev;
                const next = { ...prev };
                delete next[convKey];
                return next;
            });
        });

        socket.on("reaction_updated", ({ messageId, conversationId, reactions }) => {
            setMessagesByConvId((prev) =>
                updateMessageInMap(prev, messageId, conversationId, (m) => ({ ...m, reactions }))
            );
        });

        socket.on("message_pin_toggled", ({ messageId, conversationId, isPinned }) => {
            setMessagesByConvId((prev) =>
                updateMessageInMap(prev, messageId, conversationId, (m) => ({
                    ...m,
                    is_pinned: isPinned
                }))
            );
        });

        socket.on("message_edited", ({ messageId, conversationId, messageText, isEdited }) => {
            setMessagesByConvId((prev) =>
                updateMessageInMap(prev, messageId, conversationId, (m) => ({
                    ...m,
                    message_text: messageText,
                    is_edited: isEdited
                }))
            );
        });

        socket.on("message_deleted", ({ messageId, conversationId }) => {
            setMessagesByConvId((prev) =>
                updateMessageInMap(prev, messageId, conversationId, (m) => ({
                    ...m,
                    is_deleted: true,
                    message_text: "This message was deleted",
                    file_url: null,
                    file_name: null
                }))
            );
        });

        socket.on("chat_permissions_updated", () => {
            getMyChatPermissions()
                .then((res) => {
                    if (res.data?.success) {
                        setMyChatPermissions({ ...res.data.permissions, can_write_chat: canWriteChat });
                    }
                })
                .catch(() => {});
            syncConversationsCache();
            window.dispatchEvent(new CustomEvent("chat_permissions_updated"));
        });

        return () => {
            socket.disconnect();
            socketRef.current = null;
        };
    }, [canUseFloatingChat, canWriteChat, openFloatingChat, syncConversationsCache]);

    const isLauncherOpen = canUseFloatingChat && !isOnChatRoute && isLauncherOpenState;

    const setIsLauncherOpen = useCallback(
        (next) => {
            if (!canUseFloatingChat || isOnChatRouteRef.current) {
                setIsLauncherOpenState(false);
                return;
            }
            setIsLauncherOpenState((prev) =>
                typeof next === "function" ? Boolean(next(prev)) : Boolean(next)
            );
        },
        [canUseFloatingChat]
    );

    const toggleLauncher = useCallback(() => {
        setIsLauncherOpen((prev) => !prev);
    }, [setIsLauncherOpen]);

    const value = useMemo(
        () => ({
            openChats,
            conversationsById,
            messagesByConvId,
            loadingMessagesByConvId,
            onlineUserIds,
            lastActiveByUserId,
            typingByConvId,
            myChatPermissions,
            focusedConvId,
            canUseFloatingChat,
            isOnChatRoute,
            isLauncherOpen,
            setIsLauncherOpen,
            toggleLauncher,
            chatPrefs,
            updateChatPrefs,
            syncConversationsCache,
            openFloatingChat,
            closeFloatingChat,
            toggleMinimizeFloatingChat,
            touchFloatingChat,
            markFloatingChatRead,
            sendMessageFromFloatingBox,
            toggleMuteFromFloatingBox,
            togglePinConversationInFloatingBox,
            reactToMessageInFloatingBox,
            togglePinMessageInFloatingBox,
            toggleBookmarkMessageInFloatingBox,
            editMessageInFloatingBox,
            deleteMessageInFloatingBox,
            reportMessageInFloatingBox,
            emitTypingState
        }),
        [
            openChats,
            conversationsById,
            messagesByConvId,
            loadingMessagesByConvId,
            onlineUserIds,
            lastActiveByUserId,
            typingByConvId,
            myChatPermissions,
            focusedConvId,
            canUseFloatingChat,
            isOnChatRoute,
            isLauncherOpen,
            setIsLauncherOpen,
            toggleLauncher,
            chatPrefs,
            updateChatPrefs,
            syncConversationsCache,
            openFloatingChat,
            closeFloatingChat,
            toggleMinimizeFloatingChat,
            touchFloatingChat,
            markFloatingChatRead,
            sendMessageFromFloatingBox,
            toggleMuteFromFloatingBox,
            togglePinConversationInFloatingBox,
            reactToMessageInFloatingBox,
            togglePinMessageInFloatingBox,
            toggleBookmarkMessageInFloatingBox,
            editMessageInFloatingBox,
            deleteMessageInFloatingBox,
            reportMessageInFloatingBox,
            emitTypingState
        ]
    );

    return (
        <FloatingChatContext.Provider value={value}>
            {children}
        </FloatingChatContext.Provider>
    );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useFloatingChat() {
    return useContext(FloatingChatContext);
}
