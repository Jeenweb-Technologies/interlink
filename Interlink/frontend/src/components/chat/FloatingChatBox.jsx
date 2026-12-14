import React, { useState, useEffect, useRef, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { fetchProtectedAttachmentBlobUrl, toggleBookmarkChatMessage } from "../../api/chatApi";
import { useFloatingChat } from "../../context/FloatingChatContext";
import {
    getChatDateKey,
    formatChatDateSeparator,
    formatLastActiveSubtitle,
    getConversationDisplayName
} from "../../utils/chatHelpers";
import DiagonalWatermarkOverlay from "./DiagonalWatermarkOverlay";
import ForwardMessageModal from "./ForwardMessageModal";
import FilePreviewModal from "../FilePreviewModal";

function FloatingMediaThumb({ messageId, fileUrl, fileName, isImage, isAudio, onOpenPreview }) {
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
        return <audio controls src={mediaUrl} className="w-full max-w-[210px] h-8" preload="metadata" />;
    }

    if (isImage) {
        return (
            <img
                src={mediaUrl}
                alt={fileName || "Attachment"}
                onClick={onOpenPreview}
                className="max-h-40 max-w-full rounded-lg object-cover cursor-pointer border border-black/10 hover:opacity-95"
            />
        );
    }

    return null;
}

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
        emitTypingState
    } = useFloatingChat();

    const { conversationId, isMinimized, unreadInDock } = chatSlot;
    const convKey = String(conversationId);
    const conv = conversationsById[convKey] || { id: conversationId, type: "DIRECT" };
    const messages = messagesByConvId[convKey] || [];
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

    const messagesEndRef = useRef(null);
    const scrollContainerRef = useRef(null);
    const fileInputRef = useRef(null);
    const inputRef = useRef(null);
    const menuRef = useRef(null);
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
    const canSendFiles = isAdmin || myChatPermissions?.can_send_files !== false;
    const canDownload = isAdmin
        ? myChatPermissions?.allow_file_downloads !== false
        : !myChatPermissions ||
          (myChatPermissions.can_download_files !== false &&
              myChatPermissions.allow_file_downloads !== false);

    const isRemovedParticipant = conv.participant_status === "REMOVED";
    const isReadOnlyBroadcast =
        Boolean(conv.is_admin_only) && !isAdmin && conv.user_role !== "ADMIN";
    const canReply = !isRemovedParticipant && !isReadOnlyBroadcast;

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

    // Close overflow menu on outside click
    useEffect(() => {
        if (!menuOpen) return;
        const handleClick = (e) => {
            if (menuRef.current && !menuRef.current.contains(e.target)) {
                setMenuOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClick);
        return () => document.removeEventListener("mousedown", handleClick);
    }, [menuOpen]);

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
        if (!draftText.trim() && !selectedFile) return;

        const textToSend = draftText;
        const fileToSend = selectedFile;
        setDraftText("");
        setSelectedFile(null);
        if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        emitTypingState(conversationId, false);

        setSending(true);
        try {
            await sendMessageFromFloatingBox(conversationId, {
                messageText: textToSend,
                file: fileToSend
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
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            handleSend();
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

                {/* Header Action Icons (Minimize, Expand, Menu, Close) */}
                <div className="flex items-center gap-0.5 shrink-0 relative" ref={menuRef}>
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
                        <div className="absolute right-0 top-8 w-44 bg-white rounded-xl shadow-xl border border-slate-200 py-1 z-30 text-xs">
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

            {/* Messages Thread */}
            <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden bg-white">
                <DiagonalWatermarkOverlay
                    enabled={watermarkEnabled}
                    companyName={activeCompanyName}
                    userName={user.name}
                    userEmail={user.email}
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
                    ) : messages.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-2">
                            <i className="fa-regular fa-comments text-4xl text-slate-300"></i>
                            <p className="text-xs font-medium text-slate-400">
                                Start the conversation
                            </p>
                        </div>
                    ) : (
                        messages.map((msg, idx) => {
                            const isMine = String(msg.sender_id) === String(user.id);
                            const prevMsg = idx > 0 ? messages[idx - 1] : null;
                            const nextMsg = idx < messages.length - 1 ? messages[idx + 1] : null;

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
                                        className={`group/fmsg flex items-end gap-2 ${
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
                                            className={`max-w-[74%] flex flex-col ${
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
                                                    </p>
                                                )}
                                            </div>

                                            {!msg.is_deleted && (
                                                <div className={`flex items-center gap-2 mt-0.5 px-1 text-[10px] text-slate-400 opacity-0 group-hover/fmsg:opacity-100 transition-opacity ${isMine ? "justify-end" : "justify-start"}`}>
                                                    <button
                                                        type="button"
                                                        onClick={() => setForwardingMsg(msg)}
                                                        className="hover:text-[#2878C7] cursor-pointer"
                                                        title="Forward message"
                                                    >
                                                        <i className="fa-solid fa-share"></i>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={async () => {
                                                            try {
                                                                const res = await toggleBookmarkChatMessage(msg.id);
                                                                if (res.data?.success) {
                                                                    toast.success(res.data.bookmarked ? "Saved to bookmarks" : "Bookmark removed");
                                                                    window.dispatchEvent(new CustomEvent("chat_bookmarks_updated"));
                                                                }
                                                            } catch (err) {
                                                                toast.error(err.response?.data?.message || "Unable to bookmark");
                                                            }
                                                        }}
                                                        className="hover:text-amber-500 cursor-pointer"
                                                        title="Bookmark message"
                                                    >
                                                        <i className="fa-regular fa-bookmark"></i>
                                                    </button>
                                                </div>
                                            )}

                                            {!sameSenderAsNext && (
                                                <div className="flex items-center gap-1 mt-1 px-1 text-[10px] text-slate-400">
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
            <div className="px-3 py-2.5 bg-white border-t border-slate-100 shrink-0">
                {!canReply ? (
                    <div className="text-center text-[11px] text-slate-400 py-1.5 bg-slate-50 rounded-full border border-slate-200/70">
                        {isRemovedParticipant
                            ? "You were removed from this conversation"
                            : "Only administrators can post in this channel"}
                    </div>
                ) : (
                    <form onSubmit={handleSend} className="space-y-1.5">
                        {selectedFile && (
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

                        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border border-slate-200 bg-white focus-within:border-[#2878C7] focus-within:ring-2 focus-within:ring-blue-500/10 transition-all">
                            {canSendFiles && (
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
                                        className="w-6 h-6 rounded-full hover:bg-slate-100 text-slate-700 flex items-center justify-center text-sm shrink-0 cursor-pointer transition-colors"
                                        title="Attach file"
                                    >
                                        <i className="fa-solid fa-plus"></i>
                                    </button>
                                </>
                            )}

                            <input
                                ref={inputRef}
                                type="text"
                                value={draftText}
                                onFocus={handleInteract}
                                onChange={handleInputChange}
                                onKeyDown={handleKeyDown}
                                placeholder="Send a message..."
                                disabled={sending}
                                className="flex-1 min-w-0 bg-transparent text-xs text-slate-800 placeholder:text-slate-400 outline-none"
                            />

                            {(draftText.trim() || selectedFile) && (
                                <button
                                    type="submit"
                                    disabled={sending}
                                    className="w-6 h-6 rounded-full bg-[#2878C7] hover:bg-[#1e64a8] text-white flex items-center justify-center text-[10px] shrink-0 cursor-pointer transition-colors disabled:opacity-60"
                                    title="Send"
                                >
                                    <i
                                        className={`fa-solid ${
                                            sending ? "fa-spinner fa-spin" : "fa-paper-plane"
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
                    onClose={() => setForwardingMsg(null)}
                />
            )}

            {previewFile && (
                <FilePreviewModal
                    file={previewFile}
                    canDownload={canDownload}
                    watermarkEnabled={watermarkEnabled}
                    watermarkProps={{
                        companyName: activeCompanyName,
                        userName: user.name,
                        userEmail: user.email
                    }}
                    onClose={() => setPreviewFile(null)}
                />
            )}
        </div>
    );
}
