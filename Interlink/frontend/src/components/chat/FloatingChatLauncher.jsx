import { useState, useEffect, useMemo, useCallback } from "react";
import toast from "react-hot-toast";
import {
    getAvailableUsersForChat,
    getBookmarkedChatMessages,
    startDirectChat
} from "../../api/chatApi";
import { useFloatingChat } from "../../context/FloatingChatContext";
import { getConversationDisplayName } from "../../utils/chatHelpers";

const AVATAR_PALETTE = [
    "bg-[#3B5998] text-white",
    "bg-[#5B6B7C] text-white",
    "bg-[#7D5A50] text-white",
    "bg-[#8BC34A] text-white",
    "bg-[#2878C7] text-white",
    "bg-[#6D4AFF] text-white",
    "bg-[#0EA5E9] text-white",
    "bg-[#10B981] text-white"
];

const getAvatarColorClass = (seed) => {
    const str = String(seed || "U");
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = str.charCodeAt(i) + ((hash << 5) - hash);
    }
    return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
};

const getNameInitials = (name) => {
    const parts = String(name || "U").trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
        return `${parts[0].charAt(0)}${parts[1].charAt(0)}`.toUpperCase();
    }
    return (parts[0]?.charAt(0) || "U").toUpperCase();
};

const formatCompactRelativeTime = (ts, nowMs) => {
    if (!ts) return "";
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return "";
    const diffSec = Math.max(0, Math.floor((nowMs - d.getTime()) / 1000));
    if (diffSec < 60) return "now";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 7) return `${diffDay}d`;
    return d.toLocaleDateString([], { month: "short", day: "numeric" });
};

const getMessagePreviewText = (conv) => {
    const text = (conv.last_message_text || "").trim();
    if (text) return text;
    switch (conv.last_message_type) {
        case "IMAGE":
            return "Photo";
        case "AUDIO":
            return "Voice message";
        case "FILE":
            return "Attachment";
        case "KB_ARTICLE":
            return "Shared an article";
        default:
            return "";
    }
};

/**
 * Floating chat list & quick-launch popover anchored to the RightRail chat button.
 */
export default function FloatingChatLauncher({
    onClose,
    onChatOpened,
    onNavigate,
    isAdmin = false,
    hasPermission = () => false
}) {
    const floatingChat = useFloatingChat();
    const [viewMode, setViewMode] = useState("list"); // "list" | "newChat" | "bookmarks" | "settings"
    const [searchQuery, setSearchQuery] = useState("");
    const [directoryUsers, setDirectoryUsers] = useState([]);
    const [loadingUsers, setLoadingUsers] = useState(false);
    const [startingChatUserId, setStartingChatUserId] = useState(null);
    const [bookmarks, setBookmarks] = useState([]);
    const [loadingBookmarks, setLoadingBookmarks] = useState(false);
    const [nowMs] = useState(() => Date.now());

    const currentUser = useMemo(() => {
        try {
            return JSON.parse(localStorage.getItem("user") || "{}");
        } catch {
            return {};
        }
    }, []);

    const {
        openChats = [],
        conversationsById = {},
        onlineUserIds = [],
        myChatPermissions = null,
        chatPrefs = { soundEnabled: true, autoPopupEnabled: true },
        updateChatPrefs = () => {},
        syncConversationsCache = async () => ({}),
        openFloatingChat = async () => {}
    } = floatingChat || {};

    const presenceEnabled = myChatPermissions?.presence_enabled !== false;
    const canDirectChat = isAdmin || myChatPermissions?.can_direct_chat !== false;
    const canManageChatSettings =
        isAdmin || hasPermission("chat_settings_master", "read");

    const loadDirectoryUsers = useCallback(async () => {
        if (!canDirectChat) return;
        setLoadingUsers(true);
        try {
            const res = await getAvailableUsersForChat();
            if (res.data?.success && Array.isArray(res.data.users)) {
                setDirectoryUsers(res.data.users);
            }
        } catch {
            // Silent fallback
        } finally {
            setLoadingUsers(false);
        }
    }, [canDirectChat]);

    const loadBookmarks = useCallback(async () => {
        setLoadingBookmarks(true);
        try {
            const res = await getBookmarkedChatMessages(50);
            if (res.data?.success && Array.isArray(res.data.bookmarks)) {
                setBookmarks(res.data.bookmarks);
            }
        } catch {
            toast.error("Unable to load saved messages");
        } finally {
            setLoadingBookmarks(false);
        }
    }, []);

    useEffect(() => {
        syncConversationsCache();
    }, [syncConversationsCache]);

    const sortedConversations = useMemo(() => {
        const list = Object.values(conversationsById || {});
        return list.sort((a, b) => {
            if (Boolean(a.is_pinned) !== Boolean(b.is_pinned)) {
                return a.is_pinned ? -1 : 1;
            }
            const tA = new Date(a.last_message_time || a.last_message_at || a.created_at || 0).getTime();
            const tB = new Date(b.last_message_time || b.last_message_at || b.created_at || 0).getTime();
            return tB - tA;
        });
    }, [conversationsById]);

    const normalizedQuery = searchQuery.trim().toLowerCase();

    const filteredConversations = useMemo(() => {
        if (!normalizedQuery) return sortedConversations;
        return sortedConversations.filter((conv) => {
            const name = getConversationDisplayName(conv, "").toLowerCase();
            const lastMsg = (conv.last_message_text || "").toLowerCase();
            const dept = (conv.other_user_department || "").toLowerCase();
            return (
                name.includes(normalizedQuery) ||
                lastMsg.includes(normalizedQuery) ||
                dept.includes(normalizedQuery)
            );
        });
    }, [sortedConversations, normalizedQuery]);

    const filteredUsers = useMemo(() => {
        const list = directoryUsers.filter(
            (u) => String(u.id) !== String(currentUser?.id)
        );
        if (!normalizedQuery) return list;
        return list.filter((u) => {
            const name = String(u.name || "").toLowerCase();
            const dept = String(u.department_name || "").toLowerCase();
            const role = String(u.role || "").toLowerCase();
            return (
                name.includes(normalizedQuery) ||
                dept.includes(normalizedQuery) ||
                role.includes(normalizedQuery)
            );
        });
    }, [directoryUsers, currentUser?.id, normalizedQuery]);

    const filteredBookmarks = useMemo(() => {
        if (!normalizedQuery) return bookmarks;
        return bookmarks.filter((bm) => {
            const convName = String(bm.conversation_title || bm.other_user_name || "").toLowerCase();
            const text = String(bm.message_text || bm.file_name || "").toLowerCase();
            const sender = String(bm.sender_name || "").toLowerCase();
            return (
                convName.includes(normalizedQuery) ||
                text.includes(normalizedQuery) ||
                sender.includes(normalizedQuery)
            );
        });
    }, [bookmarks, normalizedQuery]);

    const handleOpenConversation = async (convId) => {
        await openFloatingChat(convId);
        if (typeof window !== "undefined" && window.innerWidth < 768) {
            onClose();
            onChatOpened?.();
        }
    };

    const handleStartDirect = async (targetUser) => {
        if (!targetUser?.id || startingChatUserId) return;
        setStartingChatUserId(targetUser.id);
        try {
            const res = await startDirectChat(targetUser.id);
            if (res.data?.success && res.data.conversationId) {
                await syncConversationsCache();
                await openFloatingChat(res.data.conversationId);
                setViewMode("list");
                setSearchQuery("");
                if (typeof window !== "undefined" && window.innerWidth < 768) {
                    onClose();
                    onChatOpened?.();
                }
            } else {
                toast.error(res.data?.message || "Could not start chat");
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Could not start chat");
        } finally {
            setStartingChatUserId(null);
        }
    };

    const handleToggleNewChat = () => {
        if (viewMode === "newChat") {
            setViewMode("list");
            return;
        }
        setViewMode("newChat");
        loadDirectoryUsers();
    };

    const handleToggleSettings = () => {
        setViewMode((prev) => (prev === "settings" ? "list" : "settings"));
    };

    const handleOpenBookmarks = () => {
        setViewMode("bookmarks");
        loadBookmarks();
    };

    const handleExpandToFullChat = () => {
        onClose();
        onNavigate("/chat");
    };

    if (!floatingChat) return null;

    const showSavedRow =
        viewMode === "list" &&
        (!normalizedQuery || "saved messages".includes(normalizedQuery));

    return (
        <div
            role="dialog"
            aria-label="Quick Chat"
            className="fixed lg:absolute right-[78px] bottom-2.5 lg:-bottom-2.5 w-[calc(100vw-88px)] sm:w-[320px] h-[440px] max-h-[75vh] bg-white border border-slate-200 rounded-xl shadow-2xl shadow-slate-900/20 flex flex-col overflow-hidden z-[70] animate-in fade-in slide-in-from-right-2 duration-150 text-slate-800"
        >
            {/* Top Bar: + | Search... | Settings | Pop-out | Close */}
            <div className="px-3 py-2.5 border-b border-slate-200/90 flex items-center gap-2 bg-white shrink-0">
                <button
                    type="button"
                    onClick={handleToggleNewChat}
                    title={viewMode === "newChat" ? "Back to conversations" : "New direct chat"}
                    className={`w-7 h-7 rounded-lg flex items-center justify-center text-sm transition-colors cursor-pointer shrink-0 ${
                        viewMode === "newChat"
                            ? "org-accent-icon-box"
                            : "text-slate-700 hover:bg-slate-100"
                    }`}
                >
                    <i className="fa-solid fa-plus"></i>
                </button>

                <div className="flex-1 min-w-0 flex items-center gap-1">
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={
                            viewMode === "newChat"
                                ? "Search colleague..."
                                : viewMode === "bookmarks"
                                    ? "Search saved..."
                                    : "Search..."
                        }
                        className="w-full bg-transparent text-[13px] text-slate-800 placeholder:text-slate-400 placeholder:italic focus:outline-none"
                    />
                    {searchQuery && (
                        <button
                            type="button"
                            onClick={() => setSearchQuery("")}
                            title="Clear search"
                            className="w-5 h-5 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center text-[10px] cursor-pointer shrink-0"
                        >
                            <i className="fa-solid fa-xmark"></i>
                        </button>
                    )}
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                    <button
                        type="button"
                        onClick={handleToggleSettings}
                        title="Chat preferences"
                        className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs transition-colors cursor-pointer ${
                            viewMode === "settings"
                                ? "org-accent-icon-box"
                                : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                        }`}
                    >
                        <i className="fa-solid fa-gear"></i>
                    </button>
                    <button
                        type="button"
                        onClick={handleExpandToFullChat}
                        title="Open full chat"
                        className="w-7 h-7 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center text-xs transition-colors cursor-pointer"
                    >
                        <i className="fa-solid fa-up-right-from-square"></i>
                    </button>
                    <button
                        type="button"
                        onClick={onClose}
                        title="Close"
                        className="w-7 h-7 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center text-xs transition-colors cursor-pointer"
                    >
                        <i className="fa-solid fa-xmark"></i>
                    </button>
                </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto thin-scrollbar py-1">
                {viewMode === "list" && (
                    <>
                        {showSavedRow && (
                            <button
                                type="button"
                                onClick={handleOpenBookmarks}
                                className="w-full px-3.5 py-2 flex items-center gap-3 hover:bg-slate-50 transition-colors text-left cursor-pointer"
                            >
                                <div className="w-9 h-9 rounded-full bg-[#0095F6] text-white flex items-center justify-center shrink-0">
                                    <i className="fa-solid fa-bookmark text-sm"></i>
                                </div>
                                <span className="text-[13.5px] font-medium text-slate-900 truncate">
                                    Saved Messages
                                </span>
                            </button>
                        )}

                        {filteredConversations.length === 0 ? (
                            <div className="py-8 px-4 text-center text-xs text-slate-400">
                                {normalizedQuery
                                    ? "No matching conversations"
                                    : "No conversations yet. Click + to start a chat."}
                            </div>
                        ) : (
                            filteredConversations.map((conv) => {
                                const displayName = getConversationDisplayName(conv, "Conversation");
                                const isDirect = conv.type === "DIRECT";
                                const isOnline =
                                    isDirect &&
                                    presenceEnabled &&
                                    onlineUserIds.includes(Number(conv.other_user_id));
                                const previewText = getMessagePreviewText(conv);
                                const hasLastMsg = Boolean(previewText);
                                const isLastFromMe = conv.last_message_sender_id
                                    ? String(conv.last_message_sender_id) === String(currentUser?.id)
                                    : Boolean(
                                          currentUser?.name &&
                                              conv.last_message_sender_name &&
                                              conv.last_message_sender_name === currentUser.name
                                      );
                                const readWatermark = Number(
                                    conv.max_other_read_message_id || conv.other_last_read_message_id || 0
                                );
                                const isReadByOther =
                                    isLastFromMe &&
                                    Boolean(conv.last_message_id) &&
                                    readWatermark >= Number(conv.last_message_id);
                                const relativeTime = formatCompactRelativeTime(
                                    conv.last_message_time || conv.last_message_at,
                                    nowMs
                                );
                                const unreadCount = Number(conv.unread_count || 0);
                                const isOpenInDock = openChats.some(
                                    (c) => String(c.conversationId) === String(conv.id)
                                );

                                return (
                                    <button
                                        key={conv.id}
                                        type="button"
                                        onClick={() => handleOpenConversation(conv.id)}
                                        className={`w-full px-3.5 py-2 flex items-center gap-3 transition-colors text-left cursor-pointer ${
                                            isOpenInDock
                                                ? "org-accent-hover-card"
                                                : "hover:bg-slate-50"
                                        }`}
                                        style={isOpenInDock ? { backgroundColor: "var(--org-rail-accent-soft-badge, rgba(0,86,207,0.08))" } : undefined}
                                    >
                                        <div className="relative shrink-0">
                                            <div
                                                className={`w-9 h-9 rounded-full flex items-center justify-center text-[13px] font-medium ${getAvatarColorClass(
                                                    displayName
                                                )}`}
                                            >
                                                {conv.type === "BROADCAST" ? (
                                                    <i className="fa-solid fa-bullhorn text-xs"></i>
                                                ) : conv.type === "GROUP" ? (
                                                    <i className="fa-solid fa-users text-xs"></i>
                                                ) : (
                                                    getNameInitials(displayName)
                                                )}
                                            </div>
                                            {isOnline && (
                                                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white" />
                                            )}
                                        </div>

                                        <div className="flex-1 min-w-0">
                                            <p
                                                className={`text-[13.5px] text-slate-900 truncate leading-snug ${
                                                    unreadCount > 0 ? "font-semibold" : "font-medium"
                                                }`}
                                            >
                                                {displayName}
                                            </p>
                                            {hasLastMsg && (
                                                <p className="text-[11.5px] text-slate-500 truncate flex items-center gap-1 mt-0.5 leading-tight">
                                                    {isLastFromMe && (
                                                        <i
                                                            className={`fa-solid ${
                                                                isReadByOther
                                                                    ? "fa-check-double org-accent-text"
                                                                    : "fa-check text-slate-400"
                                                            } text-[10px] shrink-0`}
                                                        />
                                                    )}
                                                    <span className="truncate">
                                                        {isLastFromMe
                                                            ? `You: ${previewText}`
                                                            : !isDirect && conv.last_message_sender_name
                                                                ? `${conv.last_message_sender_name.split(" ")[0]}: ${previewText}`
                                                                : previewText}
                                                        {relativeTime ? ` · ${relativeTime}` : ""}
                                                    </span>
                                                </p>
                                            )}
                                        </div>

                                        {unreadCount > 0 && (
                                            <span className="min-w-[18px] h-[18px] px-1.5 rounded-full org-chat-unread-pill text-[10px] font-bold flex items-center justify-center leading-none shrink-0">
                                                {unreadCount > 99 ? "99+" : unreadCount}
                                            </span>
                                        )}
                                    </button>
                                );
                            })
                        )}
                    </>
                )}

                {viewMode === "newChat" && (
                    <div>
                        <div className="px-3.5 py-2 border-b border-slate-100 flex items-center justify-between">
                            <button
                                type="button"
                                onClick={() => setViewMode("list")}
                                className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                                <i className="fa-solid fa-arrow-left text-[11px]"></i>
                                <span>New Direct Chat</span>
                            </button>
                        </div>

                        {!canDirectChat ? (
                            <div className="py-8 px-4 text-center text-xs text-slate-400">
                                Direct messaging is disabled for your account by workspace policy.
                            </div>
                        ) : loadingUsers ? (
                            <div className="py-8 text-center text-xs text-slate-400">
                                <i className="fa-solid fa-spinner fa-spin mr-1.5 org-accent-text"></i>
                                Loading colleagues...
                            </div>
                        ) : filteredUsers.length === 0 ? (
                            <div className="py-8 px-4 text-center text-xs text-slate-400">
                                No matching colleagues found.
                            </div>
                        ) : (
                            filteredUsers.map((u) => {
                                const isOnline =
                                    presenceEnabled && onlineUserIds.includes(Number(u.id));
                                const isStarting = String(startingChatUserId) === String(u.id);
                                return (
                                    <button
                                        key={u.id}
                                        type="button"
                                        disabled={Boolean(startingChatUserId)}
                                        onClick={() => handleStartDirect(u)}
                                        className="w-full px-3.5 py-2 flex items-center gap-3 hover:bg-slate-50 transition-colors text-left cursor-pointer disabled:opacity-60"
                                    >
                                        <div className="relative shrink-0">
                                            <div
                                                className={`w-9 h-9 rounded-full flex items-center justify-center text-[13px] font-medium ${getAvatarColorClass(
                                                    u.name
                                                )}`}
                                            >
                                                {getNameInitials(u.name)}
                                            </div>
                                            {isOnline && (
                                                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white" />
                                            )}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-[13px] font-medium text-slate-900 truncate">
                                                {u.name}
                                            </p>
                                            <p className="text-[11px] text-slate-400 truncate">
                                                {u.department_name || "General"} · {u.role}
                                            </p>
                                        </div>
                                        {isStarting && (
                                            <i className="fa-solid fa-spinner fa-spin text-xs org-accent-text shrink-0" />
                                        )}
                                    </button>
                                );
                            })
                        )}
                    </div>
                )}

                {viewMode === "bookmarks" && (
                    <div>
                        <div className="px-3.5 py-2 border-b border-slate-100 flex items-center justify-between">
                            <button
                                type="button"
                                onClick={() => setViewMode("list")}
                                className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                                <i className="fa-solid fa-arrow-left text-[11px]"></i>
                                <span>Saved Messages</span>
                            </button>
                        </div>

                        {loadingBookmarks ? (
                            <div className="py-8 text-center text-xs text-slate-400">
                                <i className="fa-solid fa-spinner fa-spin mr-1.5 org-accent-text"></i>
                                Loading saved messages...
                            </div>
                        ) : filteredBookmarks.length === 0 ? (
                            <div className="py-8 px-4 text-center text-xs text-slate-400 space-y-1">
                                <i className="fa-regular fa-bookmark text-xl text-slate-300 block mb-1"></i>
                                <p className="font-medium text-slate-600">No saved messages yet</p>
                                <p className="text-[11px]">
                                    Bookmark messages in chat to access them quickly here.
                                </p>
                            </div>
                        ) : (
                            filteredBookmarks.map((bm) => (
                                <div
                                    key={`bm-${bm.id}`}
                                    className="px-3.5 py-2.5 hover:bg-slate-50 border-b border-slate-100/70 last:border-b-0 flex items-start justify-between gap-2 group"
                                >
                                    <button
                                        type="button"
                                        onClick={() => handleOpenConversation(bm.conversation_id)}
                                        className="flex-1 min-w-0 text-left cursor-pointer"
                                    >
                                        <div className="flex items-center justify-between gap-2 text-[11px]">
                                            <span className="font-semibold org-accent-text truncate">
                                                {bm.conversation_title ||
                                                    bm.other_user_name ||
                                                    "Conversation"}
                                            </span>
                                            <span className="text-[10px] text-slate-400 shrink-0">
                                                {formatCompactRelativeTime(bm.created_at, nowMs)}
                                            </span>
                                        </div>
                                        <p className="text-[12px] text-slate-700 line-clamp-2 mt-0.5">
                                            <span className="font-medium text-slate-900">
                                                {bm.sender_name}:{" "}
                                            </span>
                                            {bm.message_text || bm.file_name || "Attachment"}
                                        </p>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onClose();
                                            onNavigate(
                                                `/chat?convId=${bm.conversation_id}&msgId=${bm.id}`
                                            );
                                        }}
                                        title="Jump to message in full chat"
                                        className="w-6 h-6 rounded-md text-slate-400 hover:text-[var(--org-rail-accent,#2878C7)] hover:bg-[var(--org-rail-accent-soft-badge,rgba(0,86,207,0.12))] flex items-center justify-center text-[10px] opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer shrink-0 mt-0.5"
                                    >
                                        <i className="fa-solid fa-up-right-from-square"></i>
                                    </button>
                                </div>
                            ))
                        )}
                    </div>
                )}

                {viewMode === "settings" && (
                    <div>
                        <div className="px-3.5 py-2 border-b border-slate-100 flex items-center justify-between">
                            <button
                                type="button"
                                onClick={() => setViewMode("list")}
                                className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                                <i className="fa-solid fa-arrow-left text-[11px]"></i>
                                <span>Chat Preferences</span>
                            </button>
                        </div>

                        <div className="p-3.5 space-y-3">
                            <label className="flex items-center justify-between gap-3 cursor-pointer">
                                <div>
                                    <p className="text-xs font-semibold text-slate-800">
                                        Notification sound
                                    </p>
                                    <p className="text-[11px] text-slate-400">
                                        Play chime for incoming messages
                                    </p>
                                </div>
                                <input
                                    type="checkbox"
                                    checked={Boolean(chatPrefs.soundEnabled)}
                                    onChange={(e) =>
                                        updateChatPrefs({ soundEnabled: e.target.checked })
                                    }
                                    className="w-4 h-4 cursor-pointer"
                                    style={{ accentColor: "var(--org-rail-accent, #2878C7)" }}
                                />
                            </label>

                            <label className="flex items-center justify-between gap-3 cursor-pointer">
                                <div>
                                    <p className="text-xs font-semibold text-slate-800">
                                        Auto-open incoming chats
                                    </p>
                                    <p className="text-[11px] text-slate-400">
                                        Pop up floating box on new message
                                    </p>
                                </div>
                                <input
                                    type="checkbox"
                                    checked={Boolean(chatPrefs.autoPopupEnabled)}
                                    onChange={(e) =>
                                        updateChatPrefs({ autoPopupEnabled: e.target.checked })
                                    }
                                    className="w-4 h-4 cursor-pointer"
                                    style={{ accentColor: "var(--org-rail-accent, #2878C7)" }}
                                />
                            </label>

                            {canManageChatSettings && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        onClose();
                                        onNavigate("/admin/chat-settings");
                                    }}
                                    className="w-full mt-2 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 flex items-center justify-between transition-colors cursor-pointer"
                                >
                                    <span>Workspace Chat Settings</span>
                                    <i className="fa-solid fa-arrow-right text-[11px] text-slate-400"></i>
                                </button>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
