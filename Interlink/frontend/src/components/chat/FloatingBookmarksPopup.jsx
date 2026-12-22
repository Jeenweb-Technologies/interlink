import { useState, useEffect, useMemo, useCallback } from "react";
import toast from "react-hot-toast";
import {
    getBookmarkedChatMessages,
    toggleBookmarkChatMessage,
    getConversations,
    getMyChatPermissions
} from "../../api/chatApi";
import { useFloatingChat } from "../../context/FloatingChatContext";
import FilePreviewModal from "../FilePreviewModal";
import ForwardMessageModal from "./ForwardMessageModal";

/**
 * Compact floating popup opened from the RightRail Bookmark button (directly above Chat).
 * Displays the currently logged-in user's personal saved bookmarks, grouped user-wise or chronologically,
 * with full sender, channel, attachment, and sent/received timestamp details.
 */
export default function FloatingBookmarksPopup({
    isOpen = false,
    onClose = () => {},
    onNavigate = () => {},
    onCountChange = () => {}
}) {
    const floatingChat = useFloatingChat();
    const user = useMemo(() => {
        try {
            return JSON.parse(localStorage.getItem("user") || "{}");
        } catch {
            return {};
        }
    }, []);
    const isAdmin = ["admin", "super admin", "super_admin"].includes(String(user.role || "").toLowerCase());

    const [bookmarks, setBookmarks] = useState([]);
    const [loading, setLoading] = useState(false);
    const [viewMode, setViewMode] = useState("BY_USER"); // BY_USER | TIMELINE
    const [searchQuery, setSearchQuery] = useState("");
    const [expandedSenders, setExpandedSenders] = useState({});
    const [previewFile, setPreviewFile] = useState(null);
    const [forwardingMsg, setForwardingMsg] = useState(null);
    const [conversations, setConversations] = useState([]);
    const [perms, setPerms] = useState(null);

    const fetchBookmarks = useCallback(async ({ silent = false } = {}) => {
        try {
            if (!silent) setLoading(true);
            const res = await getBookmarkedChatMessages(200);
            if (res.data?.success && Array.isArray(res.data.bookmarks)) {
                setBookmarks(res.data.bookmarks);
                onCountChange(res.data.bookmarks.length);
            }
        } catch (_) {
            // Ignore transient fetch errors
        } finally {
            if (!silent) setLoading(false);
        }
    }, [onCountChange]);

    useEffect(() => {
        fetchBookmarks({ silent: true });
        const onUpdated = () => fetchBookmarks({ silent: true });
        window.addEventListener("chat_bookmarks_updated", onUpdated);
        const onPermsUpdated = () => {
            getMyChatPermissions()
                .then((res) => {
                    if (res.data?.success) setPerms(res.data.permissions);
                })
                .catch(() => {});
        };
        window.addEventListener("chat_permissions_updated", onPermsUpdated);
        return () => {
            window.removeEventListener("chat_bookmarks_updated", onUpdated);
            window.removeEventListener("chat_permissions_updated", onPermsUpdated);
        };
    }, [fetchBookmarks]);

    useEffect(() => {
        if (!isOpen) return;
        fetchBookmarks();
        getConversations()
            .then((res) => {
                if (res.data?.success && Array.isArray(res.data.conversations)) {
                    setConversations(res.data.conversations);
                }
            })
            .catch(() => {});
        getMyChatPermissions()
            .then((res) => {
                if (res.data?.success) setPerms(res.data.permissions);
            })
            .catch(() => {});
    }, [isOpen, fetchBookmarks]);

    useEffect(() => {
        if (!isOpen) return;
        const onKey = (e) => {
            if (e.key === "Escape" && !previewFile && !forwardingMsg) {
                onClose();
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [isOpen, previewFile, forwardingMsg, onClose]);

    const filteredBookmarks = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return bookmarks;
        return bookmarks.filter((bm) => {
            const convName = bm.conversation_type === "DIRECT" ? (bm.other_user_name || "") : (bm.conversation_title || "");
            return (
                (bm.message_text || "").toLowerCase().includes(q) ||
                (bm.sender_name || "").toLowerCase().includes(q) ||
                (bm.sender_username || "").toLowerCase().includes(q) ||
                (bm.file_name || "").toLowerCase().includes(q) ||
                convName.toLowerCase().includes(q)
            );
        });
    }, [bookmarks, searchQuery]);

    // Group bookmarks user-wise by message sender (each user has their own personal bookmarks list)
    const groupedBySender = useMemo(() => {
        const map = new Map();
        filteredBookmarks.forEach((bm) => {
            const key = String(bm.sender_id || bm.sender_username || "unknown");
            if (!map.has(key)) {
                map.set(key, {
                    senderKey: key,
                    senderId: bm.sender_id,
                    senderName: bm.is_sent_by_me ? `${bm.sender_name || user.name || "Me"} (You)` : (bm.sender_name || "Colleague"),
                    senderUsername: bm.sender_username,
                    senderDepartment: bm.sender_department,
                    isMe: Boolean(bm.is_sent_by_me),
                    items: []
                });
            }
            map.get(key).items.push(bm);
        });
        return Array.from(map.values()).sort((a, b) => b.items.length - a.items.length);
    }, [filteredBookmarks, user.name]);

    const handleRemoveBookmark = async (bm) => {
        try {
            const res = await toggleBookmarkChatMessage(bm.id);
            if (res.data?.success) {
                setBookmarks((prev) => {
                    const next = prev.filter((item) => item.id !== bm.id);
                    onCountChange(next.length);
                    return next;
                });
                toast.success("Bookmark removed");
                window.dispatchEvent(new CustomEvent("chat_bookmarks_updated"));
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to remove bookmark");
        }
    };

    const handleJumpToMessage = (bm) => {
        onClose();
        onNavigate(`/chat?convId=${bm.conversation_id}&msgId=${bm.id}`);
    };

    const handleOpenMiniChat = (bm) => {
        if (floatingChat?.openFloatingChat && floatingChat?.canUseFloatingChat && !floatingChat?.isOnChatRoute) {
            floatingChat.openFloatingChat(bm.conversation_id);
            onClose();
        } else {
            handleJumpToMessage(bm);
        }
    };

    const formatFullTimestamp = (ts) => {
        if (!ts) return "—";
        try {
            return new Date(ts).toLocaleString([], {
                year: "numeric",
                month: "short",
                day: "2-digit",
                hour: "2-digit",
                minute: "2-digit"
            });
        } catch {
            return String(ts);
        }
    };

    const renderBookmarkCard = (bm) => {
        const isSent = Boolean(bm.is_sent_by_me) || Number(bm.sender_id) === Number(user.id);
        const convLabel =
            bm.conversation_type === "DIRECT"
                ? `DM: ${bm.other_user_name || "Direct Chat"}`
                : bm.conversation_title || "Channel";

        let meta = bm.metadata;
        if (typeof meta === "string") {
            try { meta = JSON.parse(meta); } catch (_) { meta = null; }
        }

        return (
            <div
                key={bm.bookmark_id || bm.id}
                className="p-3 rounded-xl border border-slate-200 bg-white hover:border-blue-200 hover:shadow-xs transition-all space-y-2"
            >
                {/* Header: Direction + Sender + Channel */}
                <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                        <div
                            className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                                isSent ? "bg-[#2878C7] text-white" : "bg-amber-100 text-amber-800"
                            }`}
                        >
                            {(bm.sender_name || "U").charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wide ${
                                        isSent
                                            ? "bg-blue-50 text-[#0056cf] border border-blue-200"
                                            : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                    }`}
                                >
                                    {isSent ? "Sent" : "Received"}
                                </span>
                                <span className="text-xs font-bold text-slate-900 truncate">
                                    {bm.sender_name || "Colleague"}
                                </span>
                                {bm.sender_username && (
                                    <span className="text-[10px] text-slate-400">@{bm.sender_username}</span>
                                )}
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] text-slate-500 mt-0.5 truncate">
                                <span className="font-semibold text-slate-600 truncate">{convLabel}</span>
                                {bm.sender_department && (
                                    <>
                                        <span>•</span>
                                        <span className="truncate">{bm.sender_department}</span>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={() => handleRemoveBookmark(bm)}
                        className="text-amber-500 hover:text-rose-500 p-1 rounded transition-colors cursor-pointer shrink-0"
                        title="Remove bookmark"
                    >
                        <i className="fa-solid fa-bookmark text-xs"></i>
                    </button>
                </div>

                {/* Forwarded Tag */}
                {meta?.forwarded && (
                    <div className="text-[10px] font-semibold italic text-slate-400 flex items-center gap-1">
                        <i className="fa-solid fa-share text-[9px]"></i>
                        <span>Forwarded{meta.forwarded_from_sender_name ? ` from ${meta.forwarded_from_sender_name}` : ""}</span>
                    </div>
                )}

                {/* Announcement Title */}
                {bm.is_announcement && bm.announcement_title && (
                    <div className="px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-900 flex items-center gap-1.5">
                        <i className="fa-solid fa-bullhorn text-[10px] text-amber-600"></i>
                        <span className="truncate">{bm.announcement_title}</span>
                    </div>
                )}

                {/* Message Text */}
                {bm.message_text && (
                    <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap break-words bg-slate-50/70 rounded-lg px-2.5 py-2 border border-slate-100">
                        {bm.message_text}
                    </p>
                )}

                {/* Attachment Preview Chip */}
                {bm.file_name && (
                    <button
                        type="button"
                        onClick={() =>
                            setPreviewFile({
                                messageId: bm.id,
                                url: bm.file_url,
                                name: bm.file_name,
                                size: bm.file_size,
                                mime: bm.file_mime
                            })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg bg-blue-50/60 hover:bg-blue-50 border border-blue-100 flex items-center justify-between gap-2 text-xs text-[#0056cf] cursor-pointer transition-colors"
                    >
                        <span className="flex items-center gap-1.5 min-w-0 font-semibold">
                            <i className="fa-solid fa-paperclip text-[10px] shrink-0"></i>
                            <span className="truncate">{bm.file_name}</span>
                        </span>
                        <span className="text-[10px] font-bold shrink-0">View</span>
                    </button>
                )}

                {/* Detailed Timestamps */}
                <div className="grid grid-cols-1 gap-0.5 text-[10px] text-slate-500 pt-1 border-t border-slate-100">
                    <div className="flex items-center justify-between">
                        <span>
                            <i className="fa-regular fa-clock mr-1 text-slate-400"></i>
                            {isSent ? "Sent at:" : "Received at:"}{" "}
                            <strong className="text-slate-700">{formatFullTimestamp(bm.created_at)}</strong>
                        </span>
                    </div>
                    <div className="flex items-center justify-between">
                        <span>
                            <i className="fa-regular fa-bookmark mr-1 text-amber-500"></i>
                            Bookmarked:{" "}
                            <strong className="text-slate-600">{formatFullTimestamp(bm.bookmarked_at)}</strong>
                        </span>
                    </div>
                </div>

                {/* Action Strip */}
                <div className="flex items-center justify-end gap-2 pt-1">
                    {perms?.can_send_messages !== false && !(bm.file_url && perms?.can_send_files === false) && (
                        <button
                            type="button"
                            onClick={() => setForwardingMsg(bm)}
                            className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                            <i className="fa-solid fa-share text-[9px]"></i>
                            <span>Forward</span>
                        </button>
                    )}
                    {floatingChat?.canUseFloatingChat && !floatingChat?.isOnChatRoute && (
                        <button
                            type="button"
                            onClick={() => handleOpenMiniChat(bm)}
                            className="px-2 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#0056cf] text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                            <i className="fa-regular fa-comment-dots text-[9px]"></i>
                            <span>Mini Chat</span>
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => handleJumpToMessage(bm)}
                        className="px-2.5 py-1 rounded-lg bg-[#2878C7] hover:bg-[#1e63a8] text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                        <span>Open in Chat</span>
                        <i className="fa-solid fa-arrow-right text-[9px]"></i>
                    </button>
                </div>
            </div>
        );
    };

    if (!isOpen) return null;

    return (
        <>
            <div className="fixed bottom-0 right-3 lg:right-[80px] w-[calc(100vw-24px)] sm:w-[395px] h-[515px] max-h-[82vh] bg-white rounded-t-2xl shadow-2xl border border-slate-200 z-[75] flex flex-col overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-150">
                {/* Popup Header (matches FloatingChatBox design language) */}
                <div className="h-[54px] px-3.5 bg-white border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-amber-100 text-amber-700 border border-amber-200 flex items-center justify-center text-xs shrink-0">
                            <i className="fa-solid fa-bookmark"></i>
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                                <h4 className="text-[13px] font-bold text-slate-900 truncate leading-tight">
                                    Bookmarked Messages
                                </h4>
                                <span className="px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-extrabold leading-none">
                                    {bookmarks.length}
                                </span>
                            </div>
                            <p className="text-[10px] text-slate-500 truncate mt-0.5">
                                Saved privately for {user.name || "Your Account"}
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                        <button
                            type="button"
                            onClick={() => fetchBookmarks()}
                            className="w-7 h-7 rounded-full hover:bg-slate-100 text-slate-500 hover:text-slate-800 flex items-center justify-center text-xs cursor-pointer"
                            title="Refresh bookmarks"
                        >
                            <i className={`fa-solid fa-rotate-right ${loading ? "fa-spin" : ""}`}></i>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                onClose();
                                onNavigate("/chat");
                            }}
                            className="w-7 h-7 rounded-full hover:bg-slate-100 text-slate-500 hover:text-slate-800 flex items-center justify-center text-xs cursor-pointer"
                            title="Open Chat"
                        >
                            <i className="fa-solid fa-up-right-from-square"></i>
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center text-xs cursor-pointer"
                            title="Close"
                        >
                            <i className="fa-solid fa-xmark"></i>
                        </button>
                    </div>
                </div>

                {/* Search + View Mode Switch (User-wise vs Timeline) */}
                <div className="px-3 py-2.5 bg-slate-50/80 border-b border-slate-200 space-y-2 shrink-0">
                    <div className="relative">
                        <i className="fa-solid fa-magnifying-glass absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search by sender, message, channel, or file..."
                            className="w-full pl-7 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#2878C7]"
                        />
                    </div>
                    <div className="flex items-center gap-1 bg-slate-200/70 p-0.5 rounded-lg text-[11px] font-bold">
                        <button
                            type="button"
                            onClick={() => setViewMode("BY_USER")}
                            className={`flex-1 py-1 rounded-md transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                                viewMode === "BY_USER"
                                    ? "bg-white text-[#0056cf] shadow-2xs"
                                    : "text-slate-600 hover:text-slate-900"
                            }`}
                        >
                            <i className="fa-solid fa-users text-[10px]"></i>
                            <span>User-Wise ({groupedBySender.length})</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode("TIMELINE")}
                            className={`flex-1 py-1 rounded-md transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                                viewMode === "TIMELINE"
                                    ? "bg-white text-[#0056cf] shadow-2xs"
                                    : "text-slate-600 hover:text-slate-900"
                            }`}
                        >
                            <i className="fa-solid fa-list text-[10px]"></i>
                            <span>All ({filteredBookmarks.length})</span>
                        </button>
                    </div>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-[#F6F8FB] thin-scrollbar">
                    {loading && bookmarks.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-2">
                            <i className="fa-solid fa-spinner fa-spin text-lg text-[#2878C7]"></i>
                            <span className="text-xs font-medium">Loading your bookmarks...</span>
                        </div>
                    ) : filteredBookmarks.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-center px-6 text-slate-400 space-y-2">
                            <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-amber-400 text-xl shadow-2xs">
                                <i className="fa-regular fa-bookmark"></i>
                            </div>
                            <p className="text-xs font-bold text-slate-600">
                                {searchQuery ? "No matching bookmarked messages" : "No bookmarked messages yet"}
                            </p>
                            <p className="text-[11px] text-slate-400">
                                Hover over any chat message and click the bookmark icon to save it here privately.
                            </p>
                        </div>
                    ) : viewMode === "BY_USER" ? (
                        groupedBySender.map((group) => {
                            const isCollapsed = expandedSenders[group.senderKey] === false;
                            return (
                                <div key={group.senderKey} className="space-y-2">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setExpandedSenders((prev) => ({
                                                ...prev,
                                                [group.senderKey]: isCollapsed
                                            }))
                                        }
                                        className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 hover:border-blue-200 flex items-center justify-between gap-2 text-left cursor-pointer shadow-2xs"
                                    >
                                        <div className="flex items-center gap-2 min-w-0">
                                            <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                                                group.isMe ? "bg-[#2878C7] text-white" : "bg-slate-800 text-white"
                                            }`}>
                                                {(group.senderName || "U").charAt(0).toUpperCase()}
                                            </div>
                                            <div className="min-w-0">
                                                <span className="text-xs font-bold text-slate-900 block truncate">
                                                    {group.senderName}
                                                </span>
                                                <span className="text-[10px] text-slate-400 block truncate">
                                                    {group.senderUsername ? `@${group.senderUsername}` : ""}
                                                    {group.senderDepartment ? ` • ${group.senderDepartment}` : ""}
                                                </span>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0">
                                            <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold">
                                                {group.items.length} saved
                                            </span>
                                            <i className={`fa-solid fa-chevron-${isCollapsed ? "down" : "up"} text-[10px] text-slate-400`}></i>
                                        </div>
                                    </button>

                                    {!isCollapsed && (
                                        <div className="space-y-2 pl-2 border-l-2 border-amber-200/70">
                                            {group.items.map(renderBookmarkCard)}
                                        </div>
                                    )}
                                </div>
                            );
                        })
                    ) : (
                        filteredBookmarks.map(renderBookmarkCard)
                    )}
                </div>
            </div>

            {forwardingMsg && (
                <ForwardMessageModal
                    message={forwardingMsg}
                    conversations={conversations}
                    canSendFiles={Boolean(perms?.can_send_files)}
                    canSendMessages={isAdmin || perms?.can_send_messages !== false}
                    isAdmin={isAdmin}
                    onClose={() => setForwardingMsg(null)}
                />
            )}

            {previewFile && (
                <FilePreviewModal
                    file={previewFile}
                    canDownload={Boolean(perms?.can_download_files)}
                    watermarkEnabled={perms?.chat_watermark_enabled !== false}
                    watermarkProps={{
                        userName: user.name,
                        userHandle: user.username,
                        userId: user.id,
                        userEmail: user.email
                    }}
                    onClose={() => setPreviewFile(null)}
                />
            )}
        </>
    );
}
