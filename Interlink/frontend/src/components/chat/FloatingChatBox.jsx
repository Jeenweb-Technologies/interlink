import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { fetchProtectedAttachmentBlobUrl } from "../../api/chatApi";
import { useFloatingChat } from "../../context/FloatingChatContext";
import { getDeviceId } from "../../utils/device";
import {
    getChatDateKey,
    formatChatDateSeparator,
    formatLastActiveSubtitle,
    getConversationDisplayName
} from "../../utils/chatHelpers";
import DiagonalWatermarkOverlay from "./DiagonalWatermarkOverlay";
import ForwardMessageModal from "./ForwardMessageModal";
import ConvertToTaskModal from "./ConvertToTaskModal";
import FilePreviewModal from "../FilePreviewModal";

function FloatingMediaThumb({ messageId, fileUrl, fileName, isImage, isAudio, canDownload = false, onOpenPreview }) {
    const isDirectHttp = Boolean(fileUrl && (fileUrl.startsWith("http://") || fileUrl.startsWith("https://")));
    const [mediaUrl, setMediaUrl] = useState(isDirectHttp ? fileUrl : null);
    const [loading, setLoading] = useState(!isDirectHttp);
    const [error, setError] = useState(false);

    useEffect(() => {
        if (isDirectHttp) return () => {};
        let active = true;
        let objectUrl = null;

        fetchProtectedAttachmentBlobUrl(messageId, "preview")
            .then((url) => {
                if (!active) {
                    URL.revokeObjectURL(url);
                    return;
                }
                objectUrl = url;
                setMediaUrl(url);
                setError(false);
            })
            .catch(() => {
                if (active) setError(true);
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        return () => {
            active = false;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [messageId, isDirectHttp]);

    if (loading) {
        return (
            <div className="px-2.5 py-2 rounded-lg bg-black/5 text-[11px] text-slate-400 flex items-center gap-1.5">
                <i className="fa-solid fa-spinner fa-spin"></i> Loading media...
            </div>
        );
    }

    if (error || !mediaUrl) {
        return (
            <button
                type="button"
                onClick={onOpenPreview}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-[11px] text-slate-700 flex items-center gap-1.5 cursor-pointer hover:bg-slate-100"
            >
                <i className="fa-solid fa-paperclip text-slate-400"></i>
                <span className="truncate max-w-[180px]">{fileName || "Attachment"}</span>
            </button>
        );
    }

    if (isAudio) {
        return (
            <audio
                controls
                controlsList={canDownload ? undefined : "nodownload"}
                onContextMenu={canDownload ? undefined : (e) => e.preventDefault()}
                src={mediaUrl}
                className="w-full max-w-[210px] h-8"
                preload="metadata"
            />
        );
    }

    if (isImage) {
        return (
            <img
                src={mediaUrl}
                alt={fileName || "Attachment"}
                draggable={canDownload}
                onContextMenu={canDownload ? undefined : (e) => e.preventDefault()}
                onClick={onOpenPreview}
                className="max-h-40 max-w-full rounded-lg object-cover cursor-pointer border border-black/10 hover:opacity-95"
            />
        );
    }

    return null;
}

const QUICK_REACTION_EMOJIS = ["👍", "❤️", "👏", "🎉"];
const EXTENDED_EMOJIS = [
    "👍", "❤️", "😂", "😮", "😢", "🙏", "🔥",
    "🎉", "👏", "🙌", "✅", "🚀", "💡", "😊"
];

const parseReactions = (raw) => {
    if (!raw) return {};
    if (typeof raw === "string") {
        try {
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === "object" ? parsed : {};
        } catch {
            return {};
        }
    }
    return typeof raw === "object" ? raw : {};
};

const getAvatarColorClass = (seed) => {
    const palette = [
        "bg-[#3B5998] text-white",
        "bg-[#2878C7] text-white",
        "bg-[#6D4AFF] text-white",
        "bg-[#0EA5E9] text-white",
        "bg-[#10B981] text-white",
        "bg-[#F59E0B] text-white"
    ];
    const str = String(seed || "U");
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = str.charCodeAt(i) + ((hash << 5) - hash);
    }
    return palette[Math.abs(hash) % palette.length];
};

export default function FloatingChatBox({ chatSlot }) {
    const navigate = useNavigate();
    const {
        conversationsById,
        messagesByConvId,
        loadingMessagesByConvId,
        onlineUserIds,
        lastActiveByUserId,
        typingByConvId,
        myChatPermissions,
        touchFloatingChat,
        closeFloatingChat,
        toggleMinimizeFloatingChat,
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
    } = useFloatingChat();

    const { conversationId, isMinimized, unreadInDock } = chatSlot;
    const convKey = String(conversationId);
    const conv = conversationsById[convKey] || { id: conversationId, type: "DIRECT" };
    const messages = useMemo(
        () => messagesByConvId[convKey] || [],
        [messagesByConvId, convKey]
    );
    const isLoading = Boolean(loadingMessagesByConvId[convKey]);
    const typingInfo = typingByConvId[convKey] || null;

    const user = useMemo(() => {
        try {
            return JSON.parse(localStorage.getItem("user") || "{}");
        } catch {
            return {};
        }
    }, []);
    const isAdmin = ["admin", "super admin", "super_admin"].includes(
        String(user.role || "").toLowerCase()
    );
    const nameParts = String(user.name || "Me").trim().split(/\s+/);
    const myInitials =
        nameParts.length >= 2
            ? `${nameParts[0].charAt(0)}${nameParts[1].charAt(0)}`.toUpperCase()
            : String(user.name || "M").slice(0, 2).toUpperCase();

    const [draftText, setDraftText] = useState("");
    const [selectedFile, setSelectedFile] = useState(null);
    const [sending, setSending] = useState(false);
    const [menuOpen, setMenuOpen] = useState(false);
    const [previewFile, setPreviewFile] = useState(null);
    const [forwardingMsg, setForwardingMsg] = useState(null);
    const [taskTargetMsg, setTaskTargetMsg] = useState(null);
    const [replyingToMsg, setReplyingToMsg] = useState(null);
    const [editingMsg, setEditingMsg] = useState(null);
    const [showComposerEmojiPicker, setShowComposerEmojiPicker] = useState(false);
    const [reactionMenuMsgId, setReactionMenuMsgId] = useState(null);
    const [showPinnedStrip, setShowPinnedStrip] = useState(false);
    const [showSearchBar, setShowSearchBar] = useState(false);
    const [messageSearchQuery, setMessageSearchQuery] = useState("");
    const [deviceId, setDeviceId] = useState("...");

    useEffect(() => {
        getDeviceId().then((id) => setDeviceId(id)).catch(() => setDeviceId("Web-Browser"));
    }, []);

    const messagesEndRef = useRef(null);
    const scrollContainerRef = useRef(null);
    const msgRefs = useRef({});
    const fileInputRef = useRef(null);
    const inputRef = useRef(null);
    const menuRef = useRef(null);
    const emojiPickerRef = useRef(null);
    const typingTimeoutRef = useRef(null);
    const prevMsgCountRef = useRef(0);

    const displayName = getConversationDisplayName(conv, "Chat");
    const otherUserId = conv.other_user_id;
    const isOnline =
        conv.type === "DIRECT" &&
        Boolean(otherUserId) &&
        onlineUserIds.some((id) => Number(id) === Number(otherUserId));
    const lastActiveAt = otherUserId ? lastActiveByUserId[String(otherUserId)] : null;

    const presenceEnabled = myChatPermissions?.presence_enabled !== false;
    const readReceiptsEnabled = myChatPermissions?.read_receipts_enabled !== false;
    const watermarkEnabled = myChatPermissions?.chat_watermark_enabled !== false;
    const typingEnabled = myChatPermissions?.typing_indicators_enabled !== false;
    const canSendFiles = Boolean(myChatPermissions?.can_send_files);
    const canDownload = Boolean(myChatPermissions?.can_download_files);
    const canSendMessages = isAdmin
        ? true
        : Boolean(
              myChatPermissions &&
                  myChatPermissions.can_send_messages !== false &&
                  myChatPermissions.can_write_chat !== false
          );
    const isBlockedDirect =
        conv.type === "DIRECT" &&
        !isAdmin &&
        Boolean(myChatPermissions && myChatPermissions.can_direct_chat === false);

    const isRemovedParticipant = conv.participant_status === "REMOVED";
    const isReadOnlyBroadcast =
        Boolean(conv.is_admin_only) && !isAdmin && conv.user_role !== "ADMIN";
    const canReply = !isRemovedParticipant && !isReadOnlyBroadcast && canSendMessages && !isBlockedDirect;

    const subtitle = formatLastActiveSubtitle({
        conv,
        isOnline,
        lastActiveAt,
        presenceEnabled
    });

    // Scroll to bottom when opening or receiving new messages
    useEffect(() => {
        if (isMinimized) return;
        const container = scrollContainerRef.current;
        const count = messages.length;
        const isFirstLoad = prevMsgCountRef.current === 0 && count > 0;
        const isNearBottom = container
            ? container.scrollHeight - container.scrollTop - container.clientHeight < 120
            : true;

        if (isFirstLoad || isNearBottom || count > prevMsgCountRef.current) {
            messagesEndRef.current?.scrollIntoView({
                behavior: isFirstLoad ? "auto" : "smooth"
            });
        }
        prevMsgCountRef.current = count;
    }, [messages.length, isMinimized]);

    // Close overflow menu, emoji picker, and reaction popover on outside click
    useEffect(() => {
        if (!menuOpen && !showComposerEmojiPicker && !reactionMenuMsgId) return;
        const handleClick = (e) => {
            if (menuOpen && menuRef.current && !menuRef.current.contains(e.target)) {
                setMenuOpen(false);
            }
            if (
                showComposerEmojiPicker &&
                emojiPickerRef.current &&
                !emojiPickerRef.current.contains(e.target)
            ) {
                setShowComposerEmojiPicker(false);
            }
            if (reactionMenuMsgId && !e.target?.closest?.("[data-reaction-popover]")) {
                setReactionMenuMsgId(null);
            }
        };
        document.addEventListener("mousedown", handleClick);
        return () => document.removeEventListener("mousedown", handleClick);
    }, [menuOpen, showComposerEmojiPicker, reactionMenuMsgId]);

    const pinnedMessages = useMemo(
        () => messages.filter((m) => m.is_pinned && !m.is_deleted),
        [messages]
    );

    const visibleMessages = useMemo(() => {
        const q = messageSearchQuery.trim().toLowerCase();
        if (!q) return messages;
        return messages.filter(
            (m) =>
                (m.message_text || "").toLowerCase().includes(q) ||
                (m.file_name || "").toLowerCase().includes(q) ||
                (m.sender_name || "").toLowerCase().includes(q)
        );
    }, [messages, messageSearchQuery]);

    const scrollToMessage = useCallback((targetId) => {
        const el = msgRefs.current[targetId];
        const container = scrollContainerRef.current;
        if (el && container) {
            const topOffset = el.offsetTop - container.offsetTop - 20;
            container.scrollTo({ top: Math.max(0, topOffset), behavior: "smooth" });
            el.classList.add("ring-2", "ring-[#2878C7]", "rounded-2xl");
            setTimeout(() => {
                el.classList.remove("ring-2", "ring-[#2878C7]", "rounded-2xl");
            }, 1500);
        }
    }, []);

    useEffect(() => {
        return () => {
            if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        };
    }, []);

    const handleInteract = () => {
        touchFloatingChat(conversationId, { markRead: true });
    };

    const handleExpandToFullChat = (e) => {
        e.stopPropagation();
        closeFloatingChat(conversationId);
        navigate(`/chat?convId=${conversationId}`);
    };

    const handleInputChange = (e) => {
        setDraftText(e.target.value);
        if (typingEnabled) {
            emitTypingState(conversationId, true);
            if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
            typingTimeoutRef.current = setTimeout(() => {
                emitTypingState(conversationId, false);
            }, 1800);
        }
    };

    const handleSend = async (e) => {
        if (e) e.preventDefault();
        if (sending || !canReply) return;

        if (editingMsg) {
            const trimmed = draftText.trim();
            if (!trimmed || trimmed === (editingMsg.message_text || "").trim()) {
                setEditingMsg(null);
                setDraftText("");
                return;
            }
            const targetEdit = editingMsg;
            setSending(true);
            try {
                const ok = await editMessageInFloatingBox(conversationId, targetEdit.id, trimmed);
                if (ok) {
                    setEditingMsg(null);
                    setDraftText("");
                    toast.success("Message edited");
                }
            } catch (err) {
                toast.error(err?.response?.data?.message || "Failed to edit message");
            } finally {
                setSending(false);
                inputRef.current?.focus();
            }
            return;
        }

        if (!draftText.trim() && !selectedFile) return;

        const textToSend = draftText;
        const fileToSend = selectedFile;
        const parentId = replyingToMsg?.id || null;
        setDraftText("");
        setSelectedFile(null);
        setReplyingToMsg(null);
        setShowComposerEmojiPicker(false);
        if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        emitTypingState(conversationId, false);

        setSending(true);
        try {
            await sendMessageFromFloatingBox(conversationId, {
                messageText: textToSend,
                file: fileToSend,
                parentMessageId: parentId
            });
            setTimeout(() => {
                messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
            }, 40);
        } catch (err) {
            setDraftText(textToSend);
            setSelectedFile(fileToSend);
            toast.error(err?.response?.data?.message || "Failed to send message");
        } finally {
            setSending(false);
            inputRef.current?.focus();
        }
    };

    const handleKeyDown = (e) => {
        if (e.key === "Escape") {
            if (showComposerEmojiPicker) {
                setShowComposerEmojiPicker(false);
            } else if (editingMsg) {
                setEditingMsg(null);
                setDraftText("");
            } else if (replyingToMsg) {
                setReplyingToMsg(null);
            }
            return;
        }
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            handleSend();
        }
    };

    const handleReaction = async (msgId, emoji) => {
        setReactionMenuMsgId(null);
        try {
            await reactToMessageInFloatingBox(conversationId, msgId, emoji);
        } catch {
            toast.error("Failed to update reaction");
        }
    };

    const handleTogglePinMessage = async (msg) => {
        try {
            const nextPinned = await togglePinMessageInFloatingBox(
                conversationId,
                msg.id,
                !msg.is_pinned
            );
            toast.success(nextPinned ? "Message pinned" : "Message unpinned");
        } catch {
            toast.error("Failed to pin message");
        }
    };

    const handleToggleBookmark = async (msg) => {
        try {
            const bookmarked = await toggleBookmarkMessageInFloatingBox(conversationId, msg.id);
            if (bookmarked !== null) {
                toast.success(bookmarked ? "Message saved to bookmarks" : "Bookmark removed");
                window.dispatchEvent(new CustomEvent("chat_bookmarks_updated"));
            }
        } catch (err) {
            toast.error(err?.response?.data?.message || "Unable to bookmark message");
        }
    };

    const handleStartEdit = (msg) => {
        setReplyingToMsg(null);
        setSelectedFile(null);
        setEditingMsg(msg);
        setDraftText(msg.message_text || "");
        setTimeout(() => inputRef.current?.focus(), 0);
    };

    const handleDeleteMessage = async (msg) => {
        if (!window.confirm("Are you sure you want to delete this message?")) return;
        try {
            const ok = await deleteMessageInFloatingBox(conversationId, msg.id);
            if (ok) toast.success("Message deleted");
        } catch (err) {
            toast.error(err?.response?.data?.message || "Failed to delete message");
        }
    };

    const handleReportMessage = async (msg) => {
        const reason = window.prompt("Reason for reporting this message:");
        if (!reason || !reason.trim()) return;
        try {
            const ok = await reportMessageInFloatingBox(msg.id, reason);
            if (ok) toast.success("Report submitted to administrators");
        } catch {
            toast.error("Failed to submit report");
        }
    };

    const handleToggleMute = async () => {
        setMenuOpen(false);
        try {
            const muted = await toggleMuteFromFloatingBox(conversationId);
            toast.success(muted ? "Conversation muted" : "Conversation unmuted");
        } catch {
            toast.error("Failed to update mute preference");
        }
    };

    const handleTogglePinChat = async () => {
        setMenuOpen(false);
        try {
            const pinned = await togglePinConversationInFloatingBox(conversationId);
            toast.success(pinned ? "Conversation pinned" : "Conversation unpinned");
        } catch {
            toast.error("Failed to update pin preference");
        }
    };

    const activeCompanyId = localStorage.getItem("active_company_id") || user.company_id || "1";
    const activeCompanyName =
        user.companies?.find((c) => String(c.id) === String(activeCompanyId))?.name ||
        user.organization_name ||
        "Interlink";

    // Minimized bottom bar
    if (isMinimized) {
        return (
            <div
                onClick={() => toggleMinimizeFloatingChat(conversationId)}
                className="pointer-events-auto w-[260px] sm:w-[280px] h-11 bg-white hover:bg-slate-50 border border-slate-200/90 border-b-0 rounded-t-xl shadow-xl px-3 flex items-center justify-between gap-2 cursor-pointer transition-colors"
            >
                <div className="flex items-center gap-2 min-w-0">
                    <div className="relative shrink-0">
                        <div
                            className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${getAvatarColorClass(
                                displayName
                            )}`}
                        >
                            {displayName.charAt(0).toUpperCase()}
                        </div>
                        {conv.type === "DIRECT" && presenceEnabled && isOnline && (
                            <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white" />
                        )}
                    </div>
                    <span className="text-xs font-bold text-slate-900 truncate">
                        {displayName}
                    </span>
                    {unreadInDock > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#2878C7] text-white text-[10px] font-bold leading-none shrink-0">
                            {unreadInDock > 99 ? "99+" : unreadInDock}
                        </span>
                    )}
                </div>

                <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                        type="button"
                        onClick={handleExpandToFullChat}
                        className="w-6 h-6 rounded-full hover:bg-slate-200/70 text-slate-500 hover:text-slate-800 flex items-center justify-center text-[11px] cursor-pointer"
                        title="Open in full chat"
                    >
                        <i className="fa-solid fa-up-right-from-square"></i>
                    </button>
                    <button
                        type="button"
                        onClick={() => closeFloatingChat(conversationId)}
                        className="w-6 h-6 rounded-full hover:bg-slate-200/70 text-slate-500 hover:text-slate-800 flex items-center justify-center text-xs cursor-pointer"
                        title="Close"
                    >
                        <i className="fa-solid fa-xmark"></i>
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div
            onMouseDown={handleInteract}
            className="pointer-events-auto w-full sm:w-[336px] h-[440px] max-h-[75vh] bg-white border border-slate-200/90 border-b-0 rounded-t-2xl shadow-2xl shadow-slate-900/15 flex flex-col overflow-hidden animate-in slide-in-from-bottom-4 fade-in duration-200"
        >
            {/* Header */}
            <div className="px-3.5 py-2.5 bg-white border-b border-slate-200/80 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                    <div className="relative shrink-0">
                        <div
                            className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shadow-2xs ${getAvatarColorClass(
                                displayName
                            )}`}
                        >
                            {conv.type === "BROADCAST" ? (
                                <i className="fa-solid fa-bullhorn text-xs"></i>
                            ) : conv.type === "GROUP" ? (
                                <i className="fa-solid fa-users text-xs"></i>
                            ) : (
                                displayName.charAt(0).toUpperCase()
                            )}
                        </div>
                        {conv.type === "DIRECT" && presenceEnabled && (
                            <span
                                className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-white ${
                                    isOnline ? "bg-emerald-500" : "bg-slate-300"
                                }`}
                            />
                        )}
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                            <h4 className="text-[13px] font-bold text-slate-900 truncate leading-tight">
                                {displayName}
                            </h4>
                            {unreadInDock > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-blue-50 text-[#2878C7] text-[9px] font-bold leading-none">
                                    {unreadInDock} new
                                </span>
                            )}
                        </div>
                        <p className="text-[11px] text-slate-500 truncate leading-tight mt-0.5">
                            {typingInfo ? (
                                <span className="text-[#2878C7] font-medium italic">
                                    {conv.type === "DIRECT"
                                        ? "typing..."
                                        : `${typingInfo.userName} is typing...`}
                                </span>
                            ) : (
                                subtitle
                            )}
                        </p>
                    </div>
                </div>

                {/* Header Action Icons (Pinned, Minimize, Expand, Menu, Close) */}
                <div className="flex items-center gap-0.5 shrink-0 relative" ref={menuRef}>
                    {pinnedMessages.length > 0 && (
                        <button
                            type="button"
                            onClick={() => setShowPinnedStrip((v) => !v)}
                            className={`px-1.5 h-7 rounded-full flex items-center justify-center gap-1 text-[10px] font-bold transition-colors cursor-pointer ${
                                showPinnedStrip
                                    ? "bg-amber-50 text-amber-600"
                                    : "text-slate-500 hover:bg-slate-100 hover:text-amber-600"
                            }`}
                            title={`${pinnedMessages.length} pinned message(s)`}
                        >
                            <i className="fa-solid fa-thumbtack text-[10px]"></i>
                            <span>{pinnedMessages.length}</span>
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => toggleMinimizeFloatingChat(conversationId)}
                        className="w-7 h-7 rounded-full hover:bg-slate-100 text-slate-600 hover:text-slate-900 flex items-center justify-center text-xs transition-colors cursor-pointer"
                        title="Minimize"
                    >
                        <i className="fa-solid fa-minus"></i>
                    </button>
                    <button
                        type="button"
                        onClick={handleExpandToFullChat}
                        className="w-7 h-7 rounded-full hover:bg-slate-100 text-slate-600 hover:text-slate-900 flex items-center justify-center text-xs transition-colors cursor-pointer"
                        title="Open in full chat"
                    >
                        <i className="fa-solid fa-up-right-from-square"></i>
                    </button>
                    <button
                        type="button"
                        onClick={() => setMenuOpen((o) => !o)}
                        className="w-7 h-7 rounded-full hover:bg-slate-100 text-slate-600 hover:text-slate-900 flex items-center justify-center text-xs transition-colors cursor-pointer"
                        title="Options"
                    >
                        <i className="fa-solid fa-ellipsis-vertical"></i>
                    </button>
                    <button
                        type="button"
                        onClick={() => closeFloatingChat(conversationId)}
                        className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 hover:text-slate-900 flex items-center justify-center text-xs transition-colors cursor-pointer ml-0.5"
                        title="Close"
                    >
                        <i className="fa-solid fa-xmark"></i>
                    </button>

                    {menuOpen && (
                        <div className="absolute right-0 top-8 w-48 bg-white rounded-xl shadow-xl border border-slate-200 py-1 z-30 text-xs">
                            <button
                                type="button"
                                onClick={() => {
                                    setMenuOpen(false);
                                    setShowSearchBar((v) => {
                                        if (v) setMessageSearchQuery("");
                                        return !v;
                                    });
                                }}
                                className="w-full px-3 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                            >
                                <i className="fa-solid fa-magnifying-glass text-slate-400 w-3.5" />
                                <span>{showSearchBar ? "Hide search" : "Search messages"}</span>
                            </button>
                            <button
                                type="button"
                                onClick={handleTogglePinChat}
                                className="w-full px-3 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                            >
                                <i
                                    className={`fa-solid fa-thumbtack w-3.5 ${
                                        conv.is_pinned ? "text-amber-500" : "text-slate-400"
                                    }`}
                                />
                                <span>{conv.is_pinned ? "Unpin chat" : "Pin chat"}</span>
                            </button>
                            <button
                                type="button"
                                onClick={handleToggleMute}
                                className="w-full px-3 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                            >
                                <i
                                    className={`fa-solid ${
                                        conv.is_muted ? "fa-bell" : "fa-bell-slash"
                                    } text-slate-400 w-3.5`}
                                />
                                <span>{conv.is_muted ? "Unmute notifications" : "Mute notifications"}</span>
                            </button>
                            <button
                                type="button"
                                onClick={handleExpandToFullChat}
                                className="w-full px-3 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                            >
                                <i className="fa-solid fa-expand text-slate-400 w-3.5" />
                                <span>Open full screen</span>
                            </button>
                        </div>
                    )}
                </div>
            </div>

            {/* Pinned Messages Strip */}
            {showPinnedStrip && pinnedMessages.length > 0 && (
                <div className="bg-amber-50/90 border-b border-amber-200 px-3 py-1.5 space-y-1 max-h-24 overflow-y-auto shrink-0">
                    <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-amber-800">
                        <span>Pinned ({pinnedMessages.length})</span>
                        <button
                            type="button"
                            onClick={() => setShowPinnedStrip(false)}
                            className="text-amber-600 hover:text-amber-900 cursor-pointer"
                        >
                            Hide
                        </button>
                    </div>
                    {pinnedMessages.map((pm) => (
                        <button
                            key={pm.id}
                            type="button"
                            onClick={() => scrollToMessage(pm.id)}
                            className="w-full text-left px-2 py-1 rounded-md bg-white/80 hover:bg-white border border-amber-200/70 flex items-center justify-between gap-2 text-[11px] cursor-pointer"
                        >
                            <span className="truncate text-slate-700">
                                <strong className="text-amber-900 mr-1">{pm.sender_name}:</strong>
                                {pm.message_text || pm.file_name}
                            </span>
                            <span className="text-[10px] text-[#2878C7] font-bold shrink-0">
                                Jump
                            </span>
                        </button>
                    ))}
                </div>
            )}

            {/* In-Box Search Bar */}
            {showSearchBar && (
                <div className="bg-slate-50 border-b border-slate-200 px-3 py-1.5 flex items-center gap-2 shrink-0">
                    <i className="fa-solid fa-magnifying-glass text-slate-400 text-[11px]"></i>
                    <input
                        type="text"
                        value={messageSearchQuery}
                        onChange={(e) => setMessageSearchQuery(e.target.value)}
                        placeholder="Search in conversation..."
                        autoFocus
                        className="flex-1 text-xs bg-transparent outline-none text-slate-700 placeholder:text-slate-400"
                    />
                    <button
                        type="button"
                        onClick={() => {
                            setShowSearchBar(false);
                            setMessageSearchQuery("");
                        }}
                        className="text-slate-400 hover:text-slate-700 text-xs cursor-pointer"
                        title="Close search"
                    >
                        <i className="fa-solid fa-xmark"></i>
                    </button>
                </div>
            )}

            {/* Messages Thread */}
            <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden bg-white">
                <DiagonalWatermarkOverlay
                    enabled={watermarkEnabled}
                    companyName={activeCompanyName}
                    userName={user.name || "Authorized User"}
                    userHandle={user.username || ""}
                    userId={user.id || ""}
                    userEmail={user.email || ""}
                    deviceId={deviceId}
                    contextRef={conv ? `Conv #${conv.id} • ${displayName}` : "Interlink Chat"}
                />

                <div
                    ref={scrollContainerRef}
                    className="relative z-[2] flex-1 overflow-y-auto px-3.5 py-3 space-y-2"
                >
                    {isLoading && messages.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-2">
                            <i className="fa-solid fa-spinner fa-spin text-lg text-[#2878C7]"></i>
                            <span className="text-[11px] font-medium">Loading messages...</span>
                        </div>
                    ) : visibleMessages.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-2">
                            <i className="fa-regular fa-comments text-4xl text-slate-300"></i>
                            <p className="text-xs font-medium text-slate-400">
                                {messageSearchQuery.trim()
                                    ? "No matching messages"
                                    : "Start the conversation"}
                            </p>
                        </div>
                    ) : (
                        visibleMessages.map((msg, idx) => {
                            const isMine = String(msg.sender_id) === String(user.id);
                            const reactions = parseReactions(msg.reactions);
                            const hasReactions = Object.keys(reactions).length > 0;
                            const prevMsg = idx > 0 ? visibleMessages[idx - 1] : null;
                            const nextMsg =
                                idx < visibleMessages.length - 1 ? visibleMessages[idx + 1] : null;

                            const currentDateKey = getChatDateKey(msg.created_at);
                            const prevDateKey = prevMsg ? getChatDateKey(prevMsg.created_at) : "";
                            const showDateDivider =
                                Boolean(currentDateKey) && (idx === 0 || currentDateKey !== prevDateKey);
                            const dateLabel = showDateDivider
                                ? formatChatDateSeparator(msg.created_at)
                                : "";

                            const sameSenderAsPrev =
                                prevMsg &&
                                !showDateDivider &&
                                String(prevMsg.sender_id) === String(msg.sender_id) &&
                                Math.abs(
                                    new Date(msg.created_at).getTime() -
                                        new Date(prevMsg.created_at).getTime()
                                ) < 120000;

                            const sameSenderAsNext =
                                nextMsg &&
                                getChatDateKey(nextMsg.created_at) === currentDateKey &&
                                String(nextMsg.sender_id) === String(msg.sender_id) &&
                                Math.abs(
                                    new Date(nextMsg.created_at).getTime() -
                                        new Date(msg.created_at).getTime()
                                ) < 120000;

                            const isReadByRecipient =
                                isMine &&
                                readReceiptsEnabled &&
                                Number(
                                    conv.max_other_read_message_id ||
                                        conv.other_last_read_message_id ||
                                        0
                                ) >= Number(msg.id);

                            const fileMime = String(msg.file_mime || "");
                            const isImage =
                                msg.message_type === "IMAGE" ||
                                fileMime.startsWith("image/") ||
                                /\.(png|jpe?g|gif|webp)$/i.test(msg.file_name || "");
                            const isAudio =
                                fileMime.startsWith("audio/") ||
                                /\.(mp3|wav|ogg|webm|m4a)$/i.test(msg.file_name || "");

                            const canEditThis =
                                isMine &&
                                Boolean(msg.message_text) &&
                                myChatPermissions?.allow_message_editing !== false &&
                                !myChatPermissions?.legal_hold_enabled;
                            const canDeleteThis =
                                (isMine || isAdmin) &&
                                (myChatPermissions?.allow_message_deletion !== false || isAdmin) &&
                                (!myChatPermissions?.legal_hold_enabled || isAdmin);

                            return (
                                <React.Fragment key={msg.id}>
                                    {showDateDivider && dateLabel && (
                                        <div className="relative flex items-center justify-center my-2.5">
                                            <div className="absolute inset-x-0 top-1/2 border-t border-slate-200/80" />
                                            <span className="relative z-[1] px-2.5 py-0.5 bg-white text-[11px] font-medium text-slate-500">
                                                {dateLabel}
                                            </span>
                                        </div>
                                    )}

                                    <div
                                        ref={(el) => {
                                            if (el) msgRefs.current[msg.id] = el;
                                        }}
                                        className={`flex items-end gap-2 group/msg transition-all ${
                                            isMine ? "justify-end" : "justify-start"
                                        } ${sameSenderAsPrev ? "mt-0.5" : "mt-2"}`}
                                    >
                                        {/* Left avatar for incoming */}
                                        {!isMine && (
                                            <div className="w-7 shrink-0 flex justify-center">
                                                {!sameSenderAsPrev ? (
                                                    <div
                                                        className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold ${getAvatarColorClass(
                                                            msg.sender_name || displayName
                                                        )}`}
                                                    >
                                                        {(msg.sender_name || displayName)
                                                            .charAt(0)
                                                            .toUpperCase()}
                                                    </div>
                                                ) : null}
                                            </div>
                                        )}

                                        <div
                                            className={`max-w-[78%] flex flex-col ${
                                                isMine ? "items-end" : "items-start"
                                            }`}
                                        >
                                            {!isMine && !sameSenderAsPrev && conv.type !== "DIRECT" && (
                                                <span className="text-[10px] font-semibold text-slate-500 px-1 mb-0.5">
                                                    {msg.sender_name}
                                                </span>
                                            )}

                                            <div
                                                className={`px-3 py-1.5 text-[13px] leading-snug break-words space-y-1.5 ${
                                                    isMine
                                                        ? "bg-[#2878C7] text-white rounded-2xl rounded-br-sm"
                                                        : "bg-[#EFEFEF] text-slate-900 rounded-2xl rounded-tl-sm"
                                                }`}
                                            >
                                                {(() => {
                                                    let meta = msg.metadata;
                                                    if (typeof meta === "string") {
                                                        try { meta = JSON.parse(meta); } catch (_) { meta = null; }
                                                    }
                                                    if (!meta?.forwarded) return null;
                                                    return (
                                                        <div className={`flex items-center gap-1 text-[10px] font-semibold italic ${isMine ? "text-sky-100" : "text-slate-500"}`}>
                                                            <i className="fa-solid fa-share text-[9px]"></i>
                                                            <span>
                                                                Forwarded{meta.forwarded_from_sender_name ? ` from ${meta.forwarded_from_sender_name}` : ""}
                                                            </span>
                                                        </div>
                                                    );
                                                })()}

                                                {/* Quoted Reply Preview */}
                                                {msg.parent_message_id && (
                                                    <div
                                                        onClick={() =>
                                                            scrollToMessage(msg.parent_message_id)
                                                        }
                                                        className={`px-2 py-1 rounded-lg border-l-2 text-[11px] cursor-pointer transition-colors ${
                                                            isMine
                                                                ? "bg-white/15 border-white/75 text-white hover:bg-white/20"
                                                                : "bg-white/80 border-[#2878C7] text-slate-700 hover:bg-white"
                                                        }`}
                                                    >
                                                        <div className="font-bold text-[10px] flex items-center gap-1 opacity-90">
                                                            <i className="fa-solid fa-reply text-[9px]"></i>
                                                            <span className="truncate">
                                                                {msg.parent_sender_name || "Colleague"}
                                                            </span>
                                                        </div>
                                                        <p className="truncate opacity-85">
                                                            {msg.parent_is_deleted
                                                                ? "Original message was deleted"
                                                                : msg.parent_message_text ||
                                                                  (msg.parent_file_name
                                                                      ? `📎 ${msg.parent_file_name}`
                                                                      : "Message")}
                                                        </p>
                                                    </div>
                                                )}
                                                {msg.file_name && !msg.is_deleted && (
                                                    <div>
                                                        {isImage || isAudio ? (
                                                            <FloatingMediaThumb
                                                                key={`${msg.id}-${msg.file_url || ""}`}
                                                                messageId={msg.id}
                                                                fileUrl={msg.file_url}
                                                                fileName={msg.file_name}
                                                                isImage={isImage}
                                                                isAudio={isAudio}
                                                                canDownload={canDownload}
                                                                onOpenPreview={() =>
                                                                    setPreviewFile({
                                                                        messageId: msg.id,
                                                                        url: msg.file_url,
                                                                        name: msg.file_name,
                                                                        mime: msg.file_mime
                                                                    })
                                                                }
                                                            />
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setPreviewFile({
                                                                        messageId: msg.id,
                                                                        url: msg.file_url,
                                                                        name: msg.file_name,
                                                                        mime: msg.file_mime
                                                                    })
                                                                }
                                                                className={`flex items-center gap-1.5 text-xs underline cursor-pointer ${
                                                                    isMine ? "text-white" : "text-[#2878C7]"
                                                                }`}
                                                            >
                                                                <i className="fa-solid fa-paperclip text-[10px]"></i>
                                                                <span className="truncate max-w-[180px]">
                                                                    {msg.file_name}
                                                                </span>
                                                            </button>
                                                        )}
                                                    </div>
                                                )}

                                                {msg.kb_card && !msg.is_deleted && (
                                                    <div
                                                        onClick={handleExpandToFullChat}
                                                        className={`p-2 rounded-lg text-xs cursor-pointer border ${
                                                            isMine
                                                                ? "bg-white/15 border-white/25 text-white"
                                                                : "bg-white border-slate-200 text-slate-800"
                                                        }`}
                                                    >
                                                        <p className="font-bold line-clamp-1">
                                                            {msg.kb_card.restricted
                                                                ? "Restricted KB Article"
                                                                : msg.kb_card.title}
                                                        </p>
                                                    </div>
                                                )}

                                                {msg.message_text && (
                                                    <p
                                                        className={`whitespace-pre-wrap select-text ${
                                                            msg.is_deleted ? "italic opacity-75" : ""
                                                        }`}
                                                    >
                                                        {msg.message_text}
                                                        {msg.is_edited && !msg.is_deleted && (
                                                            <span className="ml-1 text-[9px] opacity-75">
                                                                (edited)
                                                            </span>
                                                        )}
                                                    </p>
                                                )}
                                            </div>

                                            {/* Reactions Pills */}
                                            {hasReactions && (
                                                <div className="flex items-center gap-1 flex-wrap pt-1">
                                                    {Object.entries(reactions).map(([emoji, userIds]) => {
                                                        const ids = Array.isArray(userIds) ? userIds : [];
                                                        const reactedByMe = ids.some(
                                                            (id) => String(id) === String(user.id)
                                                        );
                                                        return (
                                                            <button
                                                                key={emoji}
                                                                type="button"
                                                                onClick={() =>
                                                                    handleReaction(msg.id, emoji)
                                                                }
                                                                className={`px-1.5 py-0.5 rounded-full text-[11px] border flex items-center gap-1 transition-all cursor-pointer ${
                                                                    reactedByMe
                                                                        ? "bg-blue-50 border-blue-200 text-[#2878C7]"
                                                                        : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                                                                }`}
                                                            >
                                                                <span>{emoji}</span>
                                                                <span className="text-[10px] font-bold">
                                                                    {ids.length}
                                                                </span>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            )}

                                            {/* Hover Quick Actions (Emoji, Reply, Forward, Pin, Bookmark, Edit, Delete, Report) */}
                                            {!msg.is_deleted && !isRemovedParticipant && (
                                                <div
                                                    data-reaction-popover="true"
                                                    className={`relative flex items-center flex-wrap gap-1 mt-0.5 px-1 text-slate-400 text-[11px] transition-opacity ${
                                                        reactionMenuMsgId === msg.id
                                                            ? "opacity-100"
                                                            : "opacity-0 group-hover/msg:opacity-100"
                                                    }`}
                                                >
                                                    {canSendMessages && QUICK_REACTION_EMOJIS.map((em) => (
                                                        <button
                                                            key={em}
                                                            type="button"
                                                            onClick={() => handleReaction(msg.id, em)}
                                                            className="hover:scale-125 transition-transform cursor-pointer leading-none"
                                                            title={`React with ${em}`}
                                                        >
                                                            {em}
                                                        </button>
                                                    ))}

                                                    {canSendMessages && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setReactionMenuMsgId((cur) =>
                                                                        cur === msg.id ? null : msg.id
                                                                    )
                                                                }
                                                                className="hover:text-amber-500 transition-colors cursor-pointer px-0.5"
                                                                title="More reactions"
                                                            >
                                                                <i className="fa-regular fa-face-smile text-[10px]"></i>
                                                            </button>

                                                            <span className="text-slate-200">|</span>
                                                        </>
                                                    )}

                                                    {canReply && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setEditingMsg(null);
                                                                setReplyingToMsg(msg);
                                                                setTimeout(
                                                                    () => inputRef.current?.focus(),
                                                                    0
                                                                );
                                                            }}
                                                            className="hover:text-[#2878C7] transition-colors cursor-pointer"
                                                            title="Reply"
                                                        >
                                                            <i className="fa-solid fa-reply text-[10px]"></i>
                                                        </button>
                                                    )}

                                                    {canSendMessages && !(msg.file_url && !canSendFiles) && (
                                                        <button
                                                            type="button"
                                                            onClick={() => setForwardingMsg(msg)}
                                                            className="hover:text-[#2878C7] transition-colors cursor-pointer"
                                                            title="Forward message"
                                                        >
                                                            <i className="fa-solid fa-share text-[10px]"></i>
                                                        </button>
                                                    )}

                                                    {canSendMessages && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleTogglePinMessage(msg)}
                                                            className="hover:text-amber-500 transition-colors cursor-pointer"
                                                            title={
                                                                msg.is_pinned
                                                                    ? "Unpin message"
                                                                    : "Pin message"
                                                            }
                                                        >
                                                            <i
                                                                className={`fa-solid fa-thumbtack text-[10px] ${
                                                                    msg.is_pinned ? "text-amber-500" : ""
                                                                }`}
                                                            ></i>
                                                        </button>
                                                    )}

                                                    <button
                                                        type="button"
                                                        onClick={() => handleToggleBookmark(msg)}
                                                        className="hover:text-[#2878C7] transition-colors cursor-pointer"
                                                        title={
                                                            msg.bookmarked_by_me
                                                                ? "Remove bookmark"
                                                                : "Save message"
                                                        }
                                                    >
                                                        <i
                                                            className={`${
                                                                msg.bookmarked_by_me
                                                                    ? "fa-solid text-[#2878C7]"
                                                                    : "fa-regular"
                                                            } fa-bookmark text-[10px]`}
                                                        ></i>
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() => setTaskTargetMsg(msg)}
                                                        className="hover:text-emerald-600 transition-colors cursor-pointer"
                                                        title="Convert message to Task"
                                                    >
                                                        <i className="fa-solid fa-list-check text-[10px]"></i>
                                                    </button>

                                                    {canSendMessages && canEditThis && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleStartEdit(msg)}
                                                            className="hover:text-blue-500 transition-colors cursor-pointer"
                                                            title="Edit message"
                                                        >
                                                            <i className="fa-solid fa-pencil text-[10px]"></i>
                                                        </button>
                                                    )}

                                                    {canSendMessages && canDeleteThis && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDeleteMessage(msg)}
                                                            className="hover:text-rose-500 transition-colors cursor-pointer"
                                                            title="Delete message"
                                                        >
                                                            <i className="fa-solid fa-trash-can text-[10px]"></i>
                                                        </button>
                                                    )}

                                                    {!isMine && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleReportMessage(msg)}
                                                            className="hover:text-amber-600 transition-colors cursor-pointer"
                                                            title="Report message"
                                                        >
                                                            <i className="fa-solid fa-flag text-[10px]"></i>
                                                        </button>
                                                    )}

                                                    {reactionMenuMsgId === msg.id && (
                                                        <div
                                                            className={`absolute bottom-full mb-1 z-30 bg-white border border-slate-200 rounded-xl shadow-xl p-1.5 flex flex-wrap gap-1.5 w-[180px] text-sm ${
                                                                isMine ? "right-0" : "left-0"
                                                            }`}
                                                        >
                                                            {EXTENDED_EMOJIS.map((em) => (
                                                                <button
                                                                    key={em}
                                                                    type="button"
                                                                    onClick={() =>
                                                                        handleReaction(msg.id, em)
                                                                    }
                                                                    className="hover:scale-125 transition-transform cursor-pointer"
                                                                >
                                                                    {em}
                                                                </button>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                            )}

                                            {(!sameSenderAsNext || msg.is_pinned) && (
                                                <div className="flex items-center gap-1 mt-0.5 px-1 text-[10px] text-slate-400">
                                                    {msg.is_pinned && (
                                                        <i
                                                            title="Pinned"
                                                            className="fa-solid fa-thumbtack text-[9px] text-amber-500"
                                                        />
                                                    )}
                                                    <span>
                                                        {new Date(msg.created_at).toLocaleTimeString([], {
                                                            hour: "2-digit",
                                                            minute: "2-digit"
                                                        })}
                                                    </span>
                                                    {isMine && readReceiptsEnabled && (
                                                        <i
                                                            title={isReadByRecipient ? "Read" : "Delivered"}
                                                            className={`fa-solid ${
                                                                isReadByRecipient
                                                                    ? "fa-check-double text-[#2878C7]"
                                                                    : "fa-check text-slate-400"
                                                            } text-[9px]`}
                                                        />
                                                    )}
                                                </div>
                                            )}
                                        </div>

                                        {/* Right initials avatar for outgoing */}
                                        {isMine && (
                                            <div className="w-6 shrink-0 flex justify-center">
                                                {!sameSenderAsPrev ? (
                                                    <div className="w-6 h-6 rounded-full bg-rose-500 text-white flex items-center justify-center text-[9px] font-bold">
                                                        {myInitials}
                                                    </div>
                                                ) : null}
                                            </div>
                                        )}
                                    </div>
                                </React.Fragment>
                            );
                        })
                    )}
                    <div ref={messagesEndRef} />
                </div>
            </div>

            {/* Footer Composer */}
            <div className="px-3 py-2.5 bg-white border-t border-slate-100 shrink-0 relative">
                {!canReply ? (
                    <div className="text-center text-[11px] text-slate-500 py-1.5 px-3 bg-slate-50 rounded-full border border-slate-200/70">
                        {isRemovedParticipant
                            ? "You were removed from this conversation"
                            : !canSendMessages
                            ? "Read-Only access: Messaging is disabled for your account"
                            : isBlockedDirect
                            ? "Direct 1-on-1 messaging is disabled by workspace policy"
                            : "Only administrators can post in this channel"}
                    </div>
                ) : (
                    <form onSubmit={handleSend} className="space-y-1.5">
                        {replyingToMsg && (
                            <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-blue-50/80 border border-blue-200 text-[11px]">
                                <div className="min-w-0 flex items-center gap-1.5">
                                    <i className="fa-solid fa-reply text-[#2878C7] text-[10px] shrink-0"></i>
                                    <div className="min-w-0">
                                        <span className="font-bold text-[#17365D] block truncate leading-tight">
                                            Replying to {replyingToMsg.sender_name || "Colleague"}
                                        </span>
                                        <span className="text-slate-500 truncate block leading-tight">
                                            {replyingToMsg.message_text ||
                                                (replyingToMsg.file_name
                                                    ? `📎 ${replyingToMsg.file_name}`
                                                    : "Message")}
                                        </span>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setReplyingToMsg(null)}
                                    className="text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
                                    title="Cancel reply"
                                >
                                    <i className="fa-solid fa-xmark"></i>
                                </button>
                            </div>
                        )}

                        {editingMsg && (
                            <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-[11px]">
                                <div className="min-w-0 flex items-center gap-1.5">
                                    <i className="fa-solid fa-pencil text-amber-600 text-[10px] shrink-0"></i>
                                    <div className="min-w-0">
                                        <span className="font-bold text-amber-900 block leading-tight">
                                            Editing message
                                        </span>
                                        <span className="text-amber-700 truncate block leading-tight">
                                            {editingMsg.message_text}
                                        </span>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setEditingMsg(null);
                                        setDraftText("");
                                    }}
                                    className="text-amber-600 hover:text-amber-900 cursor-pointer shrink-0"
                                    title="Cancel edit"
                                >
                                    <i className="fa-solid fa-xmark"></i>
                                </button>
                            </div>
                        )}

                        {selectedFile && !editingMsg && (
                            <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-100 text-[11px] text-[#2878C7]">
                                <span className="truncate font-medium">
                                    <i className="fa-solid fa-paperclip mr-1"></i>
                                    {selectedFile.name}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setSelectedFile(null)}
                                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                                >
                                    <i className="fa-solid fa-xmark"></i>
                                </button>
                            </div>
                        )}

                        <div className="flex items-center gap-1 px-2 py-1.5 rounded-full border border-slate-200 bg-white focus-within:border-[#2878C7] focus-within:ring-2 focus-within:ring-blue-500/10 transition-all">
                            {canSendFiles && !editingMsg && (
                                <>
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        className="hidden"
                                        onChange={(e) => {
                                            const f = e.target.files?.[0];
                                            if (f) setSelectedFile(f);
                                            e.target.value = "";
                                        }}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => fileInputRef.current?.click()}
                                        className="w-6 h-6 rounded-full hover:bg-slate-100 text-slate-700 flex items-center justify-center text-xs shrink-0 cursor-pointer transition-colors"
                                        title="Attach file"
                                    >
                                        <i className="fa-solid fa-plus"></i>
                                    </button>
                                </>
                            )}

                            <div className="relative shrink-0" ref={emojiPickerRef}>
                                <button
                                    type="button"
                                    onClick={() => setShowComposerEmojiPicker((v) => !v)}
                                    className={`w-6 h-6 rounded-full flex items-center justify-center text-xs transition-colors cursor-pointer ${
                                        showComposerEmojiPicker
                                            ? "bg-amber-50 text-amber-500"
                                            : "text-slate-500 hover:text-amber-500 hover:bg-amber-50"
                                    }`}
                                    title="Insert emoji"
                                >
                                    <i className="fa-regular fa-face-smile"></i>
                                </button>

                                {showComposerEmojiPicker && (
                                    <div className="absolute bottom-full mb-2 left-0 z-30 bg-white border border-slate-200 rounded-xl shadow-xl p-2 flex flex-wrap gap-1.5 w-[210px] text-base">
                                        {EXTENDED_EMOJIS.map((em) => (
                                            <button
                                                key={em}
                                                type="button"
                                                onClick={() => {
                                                    setDraftText((prev) => prev + em);
                                                    setShowComposerEmojiPicker(false);
                                                    inputRef.current?.focus();
                                                }}
                                                className="hover:scale-125 transition-transform cursor-pointer"
                                            >
                                                {em}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>

                            <input
                                ref={inputRef}
                                type="text"
                                value={draftText}
                                onFocus={handleInteract}
                                onChange={handleInputChange}
                                onKeyDown={handleKeyDown}
                                placeholder={
                                    editingMsg ? "Edit message..." : "Send a message..."
                                }
                                disabled={sending}
                                className="flex-1 min-w-0 bg-transparent text-xs text-slate-800 placeholder:text-slate-400 outline-none"
                            />

                            {(draftText.trim() || selectedFile) && (
                                <button
                                    type="submit"
                                    disabled={sending}
                                    className="w-6 h-6 rounded-full bg-[#2878C7] hover:bg-[#1e64a8] text-white flex items-center justify-center text-[10px] shrink-0 cursor-pointer transition-colors disabled:opacity-60"
                                    title={editingMsg ? "Save edit" : "Send"}
                                >
                                    <i
                                        className={`fa-solid ${
                                            sending
                                                ? "fa-spinner fa-spin"
                                                : editingMsg
                                                    ? "fa-check"
                                                    : "fa-paper-plane"
                                        }`}
                                    ></i>
                                </button>
                            )}
                        </div>
                    </form>
                )}
            </div>

            {forwardingMsg && (
                <ForwardMessageModal
                    message={forwardingMsg}
                    conversations={Object.values(conversationsById || {})}
                    canSendFiles={canSendFiles}
                    canSendMessages={canSendMessages}
                    isAdmin={isAdmin}
                    onClose={() => setForwardingMsg(null)}
                />
            )}

            {taskTargetMsg && (
                <ConvertToTaskModal
                    message={taskTargetMsg}
                    conversation={conv}
                    onClose={() => setTaskTargetMsg(null)}
                />
            )}

            {previewFile && (
                <FilePreviewModal
                    file={previewFile}
                    canDownload={canDownload}
                    watermarkEnabled={watermarkEnabled}
                    watermarkProps={{
                        companyName: activeCompanyName,
                        userName: user.name || "Authorized User",
                        userHandle: user.username || "",
                        userId: user.id || "",
                        userEmail: user.email || "",
                        deviceId,
                        contextRef: previewFile.name
                    }}
                    onClose={() => setPreviewFile(null)}
                />
            )}
        </div>
    );
}
