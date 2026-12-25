import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
    getConversations,
    getMessages,
    postChatMessage,
    startDirectChat,
    createChannel,
    updateChannelSettings,
    updateConversationPreferences,
    markConversationRead,
    toggleReaction,
    getAvailableUsersForChat,
    getOnlineUsers,
    editChatMessage,
    deleteChatMessage,
    togglePinChatMessage,
    acknowledgeAnnouncement,
    getAnnouncementAcks,
    reportChatMessage,
    getChannelParticipants,
    addChannelParticipant,
    updateChannelParticipantRole,
    removeChannelParticipant,
    getMyChatPermissions,
    fetchProtectedAttachmentBlobUrl,
    searchChatMessages,
    toggleBookmarkChatMessage,
    getBookmarkedChatMessages,
    exportChatConversation
} from "../../api/chatApi";
import { getDepartments } from "../../api/departmentApi";
import { getProjects } from "../../api/projectApi";
import { getKbArticleCard } from "../../api/knowledgeBaseApi";
import { ThemedButton, ThemedBadge } from "../../components/ui/ThemedControls";
import { getDeviceId } from "../../utils/device";
import { createInterlinkSocket } from "../../utils/socketConfig";
import { usePermission } from "../../context/PermissionContext";
import FilePreviewModal from "../../components/FilePreviewModal";
import KbSearchSuggestPanel from "../../components/knowledge/KbSearchSuggestPanel";
import DiagonalWatermarkOverlay from "../../components/chat/DiagonalWatermarkOverlay";
import ForwardMessageModal from "../../components/chat/ForwardMessageModal";
import ConvertToTaskModal from "../../components/chat/ConvertToTaskModal";
import { getChatDateKey, formatChatDateSeparator } from "../../utils/chatHelpers";

/**
 * Renders inline images or voice notes via permission-checked blob streaming
 */
function ProtectedChatMedia({ messageId, fileUrl, fileName, fileMime, isImage, isAudio, canDownload = false, fallbackUrl, onOpenPreview }) {
    const [mediaUrl, setMediaUrl] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);

    useEffect(() => {
        let active = true;
        let objectUrl = null;
        setLoading(true);
        setError(false);

        if (fileUrl && (fileUrl.startsWith("http://") || fileUrl.startsWith("https://"))) {
            setMediaUrl(fileUrl);
            setLoading(false);
            return () => {};
        }

        fetchProtectedAttachmentBlobUrl(messageId, "preview")
            .then((url) => {
                if (!active) {
                    URL.revokeObjectURL(url);
                    return;
                }
                objectUrl = url;
                setMediaUrl(url);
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
    }, [messageId, fileUrl]);

    if (loading) {
        return (
            <div className="p-4 rounded-xl bg-black/5 flex items-center justify-center text-xs text-slate-400">
                <i className="fa-solid fa-spinner fa-spin mr-1.5"></i> Loading media...
            </div>
        );
    }

    if (error || !mediaUrl) {
        if (isImage && fallbackUrl && !String(fileUrl || "").startsWith("private://")) {
            return (
                <img
                    src={fallbackUrl}
                    alt={fileName || "Attachment"}
                    draggable={canDownload}
                    onContextMenu={canDownload ? undefined : (e) => e.preventDefault()}
                    className="max-h-60 max-w-full rounded-xl object-cover cursor-pointer"
                    onClick={onOpenPreview}
                />
            );
        }
        return (
            <div
                onClick={onOpenPreview}
                className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600 cursor-pointer flex items-center gap-2"
            >
                <i className="fa-solid fa-lock text-slate-400"></i>
                <span className="truncate">{fileName || "Protected media"}</span>
            </div>
        );
    }

    if (isAudio) {
        return (
            <div className="p-2.5 rounded-xl bg-black/10 border border-black/10 space-y-1.5 min-w-[220px]">
                <div className="flex items-center justify-between text-[10px] font-bold opacity-85">
                    <span className="flex items-center gap-1.5">
                        <i className="fa-solid fa-microphone-lines"></i>
                        <span>{fileName || "Voice Note"}</span>
                    </span>
                    <button type="button" onClick={onOpenPreview} className="underline cursor-pointer">
                        Open
                    </button>
                </div>
                <audio
                    controls
                    controlsList={canDownload ? undefined : "nodownload"}
                    onContextMenu={canDownload ? undefined : (e) => e.preventDefault()}
                    src={mediaUrl}
                    className="w-full h-8"
                    preload="metadata"
                />
            </div>
        );
    }

    return (
        <div className="rounded-xl overflow-hidden border border-black/10 group/img relative cursor-pointer" onClick={onOpenPreview}>
            <img
                src={mediaUrl}
                alt={fileName || "Attachment"}
                draggable={canDownload}
                onContextMenu={canDownload ? undefined : (e) => e.preventDefault()}
                className="max-h-60 max-w-full rounded-xl object-cover hover:opacity-95 transition-opacity"
            />
            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/img:opacity-100 transition-opacity flex items-center justify-center gap-2 text-white">
                <span className="px-3 py-1.5 rounded-lg bg-black/60 text-xs font-semibold backdrop-blur-xs flex items-center gap-1.5">
                    <i className="fa-solid fa-expand"></i> In-App View
                </span>
            </div>
        </div>
    );
}

export default function ChatPage() {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const { hasModule, hasPermission } = usePermission();
    const user = useMemo(() => JSON.parse(localStorage.getItem("user") || "{}"), []);
    const activeCompanyId = localStorage.getItem("active_company_id") || user.company_id || "1";
    const activeCompanyName = useMemo(() => {
        return user.companies?.find(c => String(c.id) === String(activeCompanyId))?.name || user.organization_name || "Interlink";
    }, [user, activeCompanyId]);
    const isAdmin = user.role === "admin" || user.role === "super admin" || user.role === "super_admin";
    const canUseKnowledgeBase = hasModule("knowledge_base") && hasPermission("knowledge_base", "read");

    // Hardware Device ID for anti-leak watermark
    const [deviceId, setDeviceId] = useState("...");
    useEffect(() => {
        getDeviceId().then(id => setDeviceId(id)).catch(() => setDeviceId("Web-Browser"));
    }, []);

    // Conversations & Active Thread State
    const [conversations, setConversations] = useState([]);
    const [selectedConvId, setSelectedConvId] = useState(null);
    const [messages, setMessages] = useState([]);
    const [loadingConversations, setLoadingConversations] = useState(true);
    const [loadingMessages, setLoadingMessages] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [filterCategory, setFilterCategory] = useState("ALL"); // ALL | DIRECT | GROUP | BROADCAST | UNREAD

    // Live Presence State
    const [onlineUserIds, setOnlineUserIds] = useState([]);

    // Composer State
    const [messageText, setMessageText] = useState("");
    const [activeFormats, setActiveFormats] = useState({ bold: false, italic: false, code: false });
    const [linkPopover, setLinkPopover] = useState({ open: false, label: "", url: "https://" });
    const savedLinkRangeRef = useRef(null);
    const [sending, setSending] = useState(false);
    const [selectedFile, setSelectedFile] = useState(null);
    const [showEmojiPicker, setShowEmojiPicker] = useState(false);
    const [typingUser, setTypingUser] = useState(null);
    const [replyingToMsg, setReplyingToMsg] = useState(null);
    const [editingMsg, setEditingMsg] = useState(null);
    const [forwardingMsg, setForwardingMsg] = useState(null);

    // Side Panels
    const [mobileShowThread, setMobileShowThread] = useState(false);
    const [showDetailsPanel, setShowDetailsPanel] = useState(false);
    const [detailsTab, setDetailsTab] = useState("INFO"); // INFO | MEMBERS | FILES
    const [filesFilter, setFilesFilter] = useState("ALL"); // ALL | MEDIA | DOCS
    const [filesSearchQuery, setFilesSearchQuery] = useState("");
    const [showKbPanel, setShowKbPanel] = useState(false);
    const [showPinnedStrip, setShowPinnedStrip] = useState(false);

    // In-App File & Media Preview State
    const [previewFile, setPreviewFile] = useState(null);
    const [myChatPermissions, setMyChatPermissions] = useState(null);
    const canDownloadFiles = useMemo(() => {
        if (!myChatPermissions) return false;
        return Boolean(myChatPermissions.can_download_files && myChatPermissions.allow_file_downloads !== false);
    }, [myChatPermissions]);

    // Channel Participants State for Details Pane
    const [channelParticipants, setChannelParticipants] = useState([]);
    const [loadingParticipants, setLoadingParticipants] = useState(false);
    const [isAddMemberOpen, setIsAddMemberOpen] = useState(false);
    const [selectedNewMemberId, setSelectedNewMemberId] = useState("");

    // In-Chat & Cross-Conversation Search + Bookmarks
    const [showSearchInChat, setShowSearchInChat] = useState(false);
    const [chatMessageSearch, setChatMessageSearch] = useState("");
    const [crossSearchResults, setCrossSearchResults] = useState([]);
    const [crossSearching, setCrossSearching] = useState(false);
    const [bookmarks, setBookmarks] = useState([]);
    const [loadingBookmarks, setLoadingBookmarks] = useState(false);
    const [targetHighlightMsgId, setTargetHighlightMsgId] = useState(null);

    // Voice Note Recording State
    const [isRecordingAudio, setIsRecordingAudio] = useState(false);
    const [recordingSeconds, setRecordingSeconds] = useState(0);

    // Convert Message to Task Modal State
    const [taskTargetMsg, setTaskTargetMsg] = useState(null);
    const [exportingChat, setExportingChat] = useState(false);

    // Announcement Composer State
    const [isAnnouncementMode, setIsAnnouncementMode] = useState(false);
    const [announcementTitle, setAnnouncementTitle] = useState("");
    const [announcementPriority, setAnnouncementPriority] = useState("COMPANY_UPDATE");
    const [announcementPublishAt, setAnnouncementPublishAt] = useState("");
    const [announcementExpiry, setAnnouncementExpiry] = useState("");

    // Announcement Audit Modal State
    const [ackAuditModal, setAckAuditModal] = useState({ open: false, title: "", list: [], loading: false });

    // @Mention System State
    const [mentionQuery, setMentionQuery] = useState("");
    const [showMentionDropdown, setShowMentionDropdown] = useState(false);
    const [mentionedUserIds, setMentionedUserIds] = useState([]);
    const [mentionSelectedIndex, setMentionSelectedIndex] = useState(0);

    // Modals
    const [isDirectModalOpen, setIsDirectModalOpen] = useState(false);
    const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);
    const [isBroadcastModalOpen, setIsBroadcastModalOpen] = useState(false);

    // Directory, Departments & Projects
    const [availableUsers, setAvailableUsers] = useState([]);
    const [loadingUsers, setLoadingUsers] = useState(false);
    const [departments, setDepartments] = useState([]);
    const [projects, setProjects] = useState([]);

    // Forms
    const [groupForm, setGroupForm] = useState({
        title: "",
        description: "",
        isAdminOnly: false,
        targetDepartmentId: "",
        projectId: "",
        historicAccessOnRemove: "VISIBLE",
        memberIds: []
    });
    const [memberSearchQuery, setMemberSearchQuery] = useState("");
    const [broadcastForm, setBroadcastForm] = useState({
        title: "",
        description: "",
        broadcastPriority: "COMPANY_UPDATE",
        targetDepartmentId: ""
    });
    const [creatingChannel, setCreatingChannel] = useState(false);

    const textareaRef = useRef(null);
    const messagesContainerRef = useRef(null);
    const fileInputRef = useRef(null);
    const socketRef = useRef(null);
    const selectedConvIdRef = useRef(selectedConvId);
    const conversationsRef = useRef(conversations);
    const msgRefs = useRef({});
    const mediaRecorderRef = useRef(null);
    const audioChunksRef = useRef([]);
    const recordTimerRef = useRef(null);
    const audioStreamRef = useRef(null);

    useEffect(() => {
        selectedConvIdRef.current = selectedConvId;
    }, [selectedConvId]);

    useEffect(() => {
        conversationsRef.current = conversations;
    }, [conversations]);

    // Synthesized Web Audio chime
    const playNotificationChime = useCallback(() => {
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            const ctx = new AudioCtx();
            if (ctx.state === "suspended") ctx.resume();
            const now = ctx.currentTime;

            const osc1 = ctx.createOscillator();
            const gain1 = ctx.createGain();
            osc1.type = "sine";
            osc1.frequency.setValueAtTime(587.33, now);
            gain1.gain.setValueAtTime(0.08, now);
            gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
            osc1.connect(gain1);
            gain1.connect(ctx.destination);
            osc1.start(now);
            osc1.stop(now + 0.25);

            const osc2 = ctx.createOscillator();
            const gain2 = ctx.createGain();
            osc2.type = "sine";
            osc2.frequency.setValueAtTime(880, now + 0.08);
            gain2.gain.setValueAtTime(0.08, now + 0.08);
            gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
            osc2.connect(gain2);
            gain2.connect(ctx.destination);
            osc2.start(now + 0.08);
            osc2.stop(now + 0.35);
        } catch (_) {}
    }, []);

    // Auto-expanding rich-text composer height up to 160px
    const adjustTextareaHeight = useCallback(() => {
        if (textareaRef.current) {
            textareaRef.current.style.height = "auto";
            const scrollH = textareaRef.current.scrollHeight;
            textareaRef.current.style.height = `${Math.min(Math.max(scrollH, 42), 160)}px`;
        }
    }, []);

    // Serialize WYSIWYG contentEditable DOM into clean inline Markdown (`**bold**`, `*italic*`, `code`, [label](url))
    const serializeComposerToMarkdown = useCallback((rootEl) => {
        if (!rootEl) return "";
        const serializeNode = (node) => {
            if (!node) return "";
            if (node.nodeType === Node.TEXT_NODE) {
                return (node.nodeValue || "").replace(/\u00A0/g, " ");
            }
            if (node.nodeType !== Node.ELEMENT_NODE) return "";

            const tag = node.tagName.toUpperCase();
            if (tag === "BR") return "\n";
            if (node.dataset?.mention === "true") {
                return (node.textContent || "").replace(/\u00A0/g, " ");
            }

            const inner = Array.from(node.childNodes).map(serializeNode).join("");
            if (tag === "CODE") {
                return inner.trim() ? `\`${inner.replace(/`/g, "")}\`` : "";
            }
            if (tag === "A") {
                const href = node.getAttribute("href") || "";
                const label = inner.trim() || href;
                return href ? `[${label}](${href})` : label;
            }
            const fontWeight = node.style?.fontWeight;
            const isBold = tag === "B" || tag === "STRONG" || fontWeight === "bold" || Number(fontWeight) >= 600;
            const isItalic = tag === "I" || tag === "EM" || node.style?.fontStyle === "italic";
            if (isBold && isItalic) {
                return inner.trim() ? `***${inner}***` : inner;
            }
            if (isBold) {
                return inner.trim() ? `**${inner}**` : inner;
            }
            if (isItalic) {
                return inner.trim() ? `*${inner}*` : inner;
            }
            if (tag === "DIV" || tag === "P") {
                return inner;
            }
            return inner;
        };

        const parts = [];
        Array.from(rootEl.childNodes).forEach((child, idx) => {
            const tag = child.nodeType === Node.ELEMENT_NODE ? child.tagName.toUpperCase() : "";
            if (tag === "DIV" || tag === "P") {
                const content = serializeNode(child).replace(/\n+$/, "");
                if (parts.length > 0) parts.push("\n");
                parts.push(content);
            } else {
                const val = serializeNode(child);
                if (idx === rootEl.childNodes.length - 1 && tag === "BR") return;
                parts.push(val);
            }
        });
        return parts.join("").replace(/\u00A0/g, " ").replace(/\n{3,}/g, "\n\n");
    }, []);

    const updateActiveFormats = useCallback(() => {
        const el = textareaRef.current;
        if (!el || typeof window === "undefined") return;
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) {
            setActiveFormats({ bold: false, italic: false, code: false });
            return;
        }
        let inCode = false;
        let cur = sel.anchorNode;
        while (cur && cur !== el) {
            if (cur.nodeType === Node.ELEMENT_NODE && cur.tagName.toUpperCase() === "CODE") {
                inCode = true;
                break;
            }
            cur = cur.parentNode;
        }
        setActiveFormats({
            bold: Boolean(document.queryCommandState("bold")),
            italic: Boolean(document.queryCommandState("italic")),
            code: inCode
        });
    }, []);

    const placeCaretEnd = useCallback((el) => {
        if (!el) return;
        el.focus();
        const range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
    }, []);

    const getTextBeforeCaret = useCallback((el) => {
        if (!el) return "";
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) return "";
        const range = sel.getRangeAt(0).cloneRange();
        range.selectNodeContents(el);
        range.setEnd(sel.focusNode, sel.focusOffset);
        return range.toString().replace(/\u00A0/g, " ");
    }, []);

    useEffect(() => {
        if ("Notification" in window && Notification.permission === "default") {
            Notification.requestPermission().catch(() => {});
        }
    }, []);

    // Active conversation object
    const activeConv = useMemo(() => {
        return conversations.find(c => c.id === selectedConvId) || null;
    }, [conversations, selectedConvId]);

    // Unified @mention candidate pool (channel members + directory + @all for groups/broadcasts)
    const mentionCandidates = useMemo(() => {
        const candidatesMap = new Map();

        if (Array.isArray(channelParticipants) && channelParticipants.length > 0) {
            channelParticipants.forEach(p => {
                const uid = p.user_id || p.id;
                if (uid && uid !== user.id) {
                    candidatesMap.set(uid, {
                        id: uid,
                        user_id: uid,
                        name: p.name || p.username || "Colleague",
                        username: p.username || (p.name ? p.name.toLowerCase().replace(/\s+/g, "") : ""),
                        department_name: p.department_name
                    });
                }
            });
        }

        if (Array.isArray(availableUsers) && availableUsers.length > 0) {
            availableUsers.forEach(u => {
                const uid = u.id || u.user_id;
                if (uid && uid !== user.id && !candidatesMap.has(uid)) {
                    candidatesMap.set(uid, {
                        id: uid,
                        user_id: uid,
                        name: u.name || u.username || "Colleague",
                        username: u.username || (u.name ? u.name.toLowerCase().replace(/\s+/g, "") : ""),
                        department_name: u.department_name
                    });
                }
            });
        }

        const pool = Array.from(candidatesMap.values());

        if (activeConv && (activeConv.type === "GROUP" || activeConv.type === "BROADCAST")) {
            pool.unshift({
                id: "all",
                user_id: "all",
                name: "all",
                username: "all",
                department_name: "Notify everyone in this channel",
                isSpecial: true
            });
        }

        if (!mentionQuery) return pool.slice(0, 10);
        const q = mentionQuery.toLowerCase();
        return pool.filter(u =>
            (u.name && u.name.toLowerCase().includes(q)) ||
            (u.username && u.username.toLowerCase().includes(q)) ||
            (u.department_name && u.department_name.toLowerCase().includes(q))
        ).slice(0, 10);
    }, [channelParticipants, availableUsers, mentionQuery, activeConv, user.id]);

    // Unified known directory tokens for accurate multi-word @mention highlighting & resolution
    const knownMentionTargets = useMemo(() => {
        const list = [{ id: "all", name: "all", username: "all" }];
        const seen = new Set(["all"]);
        [...(channelParticipants || []), ...(availableUsers || [])].forEach(u => {
            const uid = u.user_id || u.id;
            if (!uid || seen.has(uid)) return;
            seen.add(uid);
            list.push({
                id: uid,
                name: (u.name || "").trim(),
                username: (u.username || "").trim()
            });
        });
        if (user?.id && !seen.has(user.id)) {
            list.push({ id: user.id, name: (user.name || "").trim(), username: (user.username || "").trim() });
        }
        return list;
    }, [channelParticipants, availableUsers, user?.id, user?.name, user?.username]);

    const mentionSplitRegex = useMemo(() => {
        const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const tokens = [];
        knownMentionTargets.forEach(t => {
            if (t.name) tokens.push(t.name);
            if (t.username) tokens.push(t.username);
        });
        const uniqueSorted = [...new Set(tokens.filter(Boolean))].sort((a, b) => b.length - a.length);
        if (uniqueSorted.length > 0) {
            const knownAlternation = uniqueSorted.map(escapeRe).join("|");
            return new RegExp(`(@(?:${knownAlternation})(?![A-Za-z0-9_])|@[A-Za-z0-9_.]+)`, "gi");
        }
        return /(@[A-Za-z0-9_.]+)/g;
    }, [knownMentionTargets]);

    const resolveMentionIdsFromText = useCallback((text) => {
        if (!text) return [];
        const matches = text.match(mentionSplitRegex) || [];
        const ids = [];
        matches.forEach(rawTag => {
            const needle = rawTag.slice(1).trim().toLowerCase();
            if (!needle) return;
            if (needle === "all") {
                ids.push("all");
                return;
            }
            const found = knownMentionTargets.find(
                t => (t.name && t.name.toLowerCase() === needle) || (t.username && t.username.toLowerCase() === needle)
            );
            if (found && found.id && found.id !== user.id) {
                ids.push(found.id);
            }
        });
        return [...new Set(ids)];
    }, [mentionSplitRegex, knownMentionTargets, user.id]);

    // Parse inline Markdown (`code`, [label](url), **bold**, *italic*) + @mention pills safely in JSX
    const renderMentionText = useCallback((chunkText, isMine, keyPrefix) => {
        const parts = chunkText.split(mentionSplitRegex);
        return parts.map((part, idx) => {
            if (part && part.startsWith("@")) {
                const tagContent = part.slice(1).trim().toLowerCase();
                const myName = (user.name || "").toLowerCase();
                const myUsername = (user.username || "").toLowerCase();
                const isMe =
                    tagContent === "all" ||
                    (myName && tagContent === myName) ||
                    (myUsername && tagContent === myUsername);

                return (
                    <span
                        key={`${keyPrefix}-m-${idx}`}
                        className={`inline-flex items-center gap-0.5 font-bold px-1.5 py-0.5 rounded-md text-[11px] mx-0.5 transition-colors ${
                            isMine
                                ? "bg-white/25 text-white border border-white/30"
                                : isMe
                                ? "bg-amber-100 text-amber-900 border border-amber-300 font-extrabold shadow-2xs"
                                : "bg-blue-50 text-[#0056cf] border border-blue-200"
                        }`}
                    >
                        <i className="fa-solid fa-at text-[9px] opacity-75"></i>
                        <span>{part.slice(1)}</span>
                    </span>
                );
            }
            return part;
        });
    }, [mentionSplitRegex, user.name, user.username]);

    const renderMessageContent = useCallback((text, isMine) => {
        if (!text) return null;
        // Tokenize code spans, safe https/http links, ***bold+italic***, **bold**, and *italic*
        const tokenRegex = /(`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g;
        const segments = text.split(tokenRegex);
        return segments.map((seg, idx) => {
            if (!seg) return null;
            if (seg.startsWith("`") && seg.endsWith("`") && seg.length > 2) {
                return (
                    <code
                        key={`c-${idx}`}
                        className={`px-1.5 py-0.5 rounded font-mono text-[11px] ${
                            isMine ? "bg-white/20 text-white" : "bg-slate-100 text-rose-700 border border-slate-200"
                        }`}
                    >
                        {seg.slice(1, -1)}
                    </code>
                );
            }
            if (seg.startsWith("[")) {
                const linkMatch = seg.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
                if (linkMatch) {
                    return (
                        <a
                            key={`l-${idx}`}
                            href={linkMatch[2]}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`underline font-semibold ${isMine ? "text-sky-100 hover:text-white" : "text-[#0056cf] hover:text-blue-800"}`}
                        >
                            {linkMatch[1]}
                        </a>
                    );
                }
            }
            if (seg.startsWith("***") && seg.endsWith("***") && seg.length > 6) {
                return (
                    <strong key={`bi-${idx}`} className="font-bold italic">
                        {renderMentionText(seg.slice(3, -3), isMine, `bi-${idx}`)}
                    </strong>
                );
            }
            if (seg.startsWith("**") && seg.endsWith("**") && seg.length > 4) {
                return (
                    <strong key={`b-${idx}`} className="font-bold">
                        {renderMentionText(seg.slice(2, -2), isMine, `b-${idx}`)}
                    </strong>
                );
            }
            if (seg.startsWith("*") && seg.endsWith("*") && seg.length > 2) {
                return (
                    <em key={`i-${idx}`} className="italic">
                        {renderMentionText(seg.slice(1, -1), isMine, `i-${idx}`)}
                    </em>
                );
            }
            return <React.Fragment key={`t-${idx}`}>{renderMentionText(seg, isMine, `t-${idx}`)}</React.Fragment>;
        });
    }, [renderMentionText]);

    // Load Conversations List
    const fetchConversationsList = useCallback(async ({ silent = false } = {}) => {
        try {
            if (!silent) setLoadingConversations(true);
            const res = await getConversations();
            if (res.data?.success && Array.isArray(res.data.conversations)) {
                setConversations(res.data.conversations);
                if (!selectedConvIdRef.current && res.data.conversations.length > 0) {
                    setSelectedConvId(res.data.conversations[0].id);
                }
            }
        } catch (err) {
            console.error("Error loading conversations:", err);
            if (!silent) toast.error("Failed to load conversations");
        } finally {
            if (!silent) setLoadingConversations(false);
        }
    }, []);

    // Connect Socket.IO once on mount
    useEffect(() => {
        const socket = createInterlinkSocket();
        socketRef.current = socket;

        socket.on("connect", () => {
            if (selectedConvIdRef.current) {
                socket.emit("join_conversation", selectedConvIdRef.current);
            }
            socket.emit("get_online_users");
        });

        socket.on("online_users_list", ({ userIds }) => {
            if (Array.isArray(userIds)) setOnlineUserIds(userIds);
        });

        socket.on("presence_update", ({ userId: uid, online }) => {
            setOnlineUserIds(prev => {
                if (online) return [...new Set([...prev, uid])];
                return prev.filter(id => Number(id) !== Number(uid));
            });
        });

        socket.on("new_message", async (newMsg) => {
            let resolvedMsg = newMsg;
            if (newMsg?.kb_card?.requires_acl_check && newMsg.kb_card.id) {
                try {
                    const cardRes = await getKbArticleCard(newMsg.kb_card.id);
                    if (cardRes.data?.card) {
                        resolvedMsg = {
                            ...newMsg,
                            message_text: cardRes.data.restricted
                                ? "Shared a restricted Knowledge Base article."
                                : `Shared a Knowledge Base ${cardRes.data.card.article_type === "faq" ? "FAQ" : "article"}`,
                            kb_card: cardRes.data.card
                        };
                    }
                } catch (_) {
                    resolvedMsg = {
                        ...newMsg,
                        kb_card: { id: newMsg.kb_card.id, restricted: true, message: "Restricted Knowledge Article" }
                    };
                }
            }

            const isCurrentActive = String(resolvedMsg.conversation_id) === String(selectedConvIdRef.current);
            const isFromMe = String(resolvedMsg.sender_id) === String(user.id);
            const targetConv = conversationsRef.current.find(c => String(c.id) === String(resolvedMsg.conversation_id));
            const isMuted = Boolean(targetConv?.is_muted);
            let parsedMentions = resolvedMsg.mentions;
            if (typeof parsedMentions === "string") {
                try { parsedMentions = JSON.parse(parsedMentions); } catch (_) { parsedMentions = []; }
            }
            const amIMentioned = Array.isArray(parsedMentions) && parsedMentions.some(
                m => String(m) === "all" || Number(m) === Number(user.id)
            );

            if (isCurrentActive) {
                setMessages(prev => {
                    if (prev.some(m => String(m.id) === String(resolvedMsg.id))) return prev;
                    return [...prev, resolvedMsg];
                });
                if (!isFromMe) {
                    markConversationRead(resolvedMsg.conversation_id).catch(() => {});
                }
            }

            if (!isFromMe && !isMuted) {
                playNotificationChime();
                if (!isCurrentActive || document.hidden) {
                    toast.custom((t) => (
                        <div
                            onClick={() => {
                                setSelectedConvId(Number(resolvedMsg.conversation_id));
                                setMobileShowThread(true);
                                toast.dismiss(t.id);
                            }}
                            className={`max-w-md w-full bg-white shadow-xl rounded-2xl pointer-events-auto flex ring-1 ring-black/5 p-3.5 gap-3 cursor-pointer hover:bg-slate-50 transition-all border ${
                                amIMentioned ? "border-amber-300 ring-amber-200/60" : "border-slate-200"
                            } ${t.visible ? "animate-enter" : "animate-leave"}`}
                        >
                            <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 ${
                                amIMentioned ? "bg-amber-100 text-amber-800" : "bg-blue-50 text-[#2878C7]"
                            }`}>
                                {amIMentioned ? "@" : (resolvedMsg.sender_name || "U").charAt(0).toUpperCase()}
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-2">
                                    <p className="text-xs font-bold text-slate-900 truncate">
                                        {resolvedMsg.sender_name || "New Message"}
                                        {amIMentioned && (
                                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-extrabold uppercase">
                                                @Mentioned you
                                            </span>
                                        )}
                                    </p>
                                    <span className="text-[10px] text-blue-600 font-semibold shrink-0">Just now</span>
                                </div>
                                <p className="text-xs text-slate-500 truncate mt-0.5">
                                    {resolvedMsg.message_text || (resolvedMsg.file_name ? `📎 ${resolvedMsg.file_name}` : "Sent an attachment")}
                                </p>
                            </div>
                        </div>
                    ), { duration: 4500, position: "top-right" });

                    if (window.Notification && Notification.permission === "granted") {
                        try {
                            new Notification(
                                amIMentioned
                                    ? `${resolvedMsg.sender_name || "Colleague"} mentioned you`
                                    : (resolvedMsg.sender_name || "New Message"),
                                { body: resolvedMsg.message_text || "Sent an attachment" }
                            );
                        } catch (_) {}
                    }
                }
            }

            setConversations(prev => {
                const exists = prev.some(c => String(c.id) === String(resolvedMsg.conversation_id));
                if (!exists) {
                    fetchConversationsList({ silent: true });
                    return prev;
                }

                const updated = prev.map(c => {
                    if (String(c.id) === String(resolvedMsg.conversation_id)) {
                        return {
                            ...c,
                            last_message_id: resolvedMsg.id,
                            last_message_text: resolvedMsg.message_text,
                            last_message_type: resolvedMsg.message_type,
                            last_message_time: resolvedMsg.created_at,
                            last_message_sender_name: resolvedMsg.sender_name,
                            unread_count: (isCurrentActive || isFromMe) ? 0 : (Number(c.unread_count || 0) + 1),
                            unread_mentions_count: (isCurrentActive || isFromMe) ? 0 : (Number(c.unread_mentions_count || 0) + (amIMentioned ? 1 : 0))
                        };
                    }
                    return c;
                });

                return [...updated].sort((a, b) => {
                    if (a.is_pinned !== b.is_pinned) return b.is_pinned ? 1 : -1;
                    if (String(a.id) === String(resolvedMsg.conversation_id)) return -1;
                    if (String(b.id) === String(resolvedMsg.conversation_id)) return 1;
                    const timeA = a.last_message_time ? new Date(a.last_message_time).getTime() : 0;
                    const timeB = b.last_message_time ? new Date(b.last_message_time).getTime() : 0;
                    return timeB - timeA;
                });
            });
        });

        socket.on("conversation_read", ({ conversationId, userId: readerId, lastReadMessageId }) => {
            if (Number(readerId) === Number(user.id)) {
                setConversations(prev => prev.map(c =>
                    String(c.id) === String(conversationId) ? { ...c, unread_count: 0, unread_mentions_count: 0 } : c
                ));
                return;
            }
            setConversations(prev => prev.map(c => {
                if (String(c.id) === String(conversationId)) {
                    return {
                        ...c,
                        other_last_read_message_id: Math.max(Number(c.other_last_read_message_id || 0), Number(lastReadMessageId || 0)),
                        max_other_read_message_id: Math.max(Number(c.max_other_read_message_id || 0), Number(lastReadMessageId || 0))
                    };
                }
                return c;
            }));
        });

        socket.on("channel_settings_updated", (updatedChan) => {
            setConversations(prev => prev.map(c => {
                if (String(c.id) === String(updatedChan.id)) {
                    return {
                        ...c,
                        title: updatedChan.title ?? c.title,
                        description: updatedChan.description ?? c.description,
                        is_admin_only: Boolean(updatedChan.is_admin_only),
                        historic_access_on_remove: updatedChan.historic_access_on_remove || c.historic_access_on_remove
                    };
                }
                return c;
            }));
        });

        socket.on("user_typing", ({ conversationId, userName }) => {
            if (String(conversationId) === String(selectedConvIdRef.current)) {
                setTypingUser(userName);
            }
        });

        socket.on("user_stop_typing", ({ conversationId }) => {
            if (String(conversationId) === String(selectedConvIdRef.current)) {
                setTypingUser(null);
            }
        });

        socket.on("reaction_updated", ({ messageId, reactions }) => {
            setMessages(prev => prev.map(m => String(m.id) === String(messageId) ? { ...m, reactions } : m));
        });

        socket.on("message_edited", ({ messageId, messageText, isEdited }) => {
            setMessages(prev => prev.map(m => String(m.id) === String(messageId) ? { ...m, message_text: messageText, is_edited: isEdited } : m));
        });

        socket.on("message_deleted", ({ messageId }) => {
            setMessages(prev => prev.map(m => String(m.id) === String(messageId)
                ? { ...m, is_deleted: true, is_pinned: false, message_text: "This message was deleted", file_url: null, file_name: null }
                : m));
        });

        socket.on("message_pin_toggled", ({ messageId, isPinned }) => {
            setMessages(prev => prev.map(m => String(m.id) === String(messageId) ? { ...m, is_pinned: isPinned } : m));
        });

        socket.on("announcement_acknowledged", ({ messageId, ackCount }) => {
            setMessages(prev => prev.map(m => String(m.id) === String(messageId) ? { ...m, ack_count: ackCount } : m));
        });

        socket.on("chat_permissions_updated", () => {
            getMyChatPermissions()
                .then(res => {
                    if (res.data?.success && res.data.permissions) {
                        setMyChatPermissions(res.data.permissions);
                    }
                })
                .catch(() => {});
            getAvailableUsersForChat()
                .then(res => {
                    if (res.data?.success) setAvailableUsers(res.data.users || []);
                })
                .catch(() => {});
        });

        return () => {
            socket.disconnect();
        };
    }, [fetchConversationsList, playNotificationChime, user.id]);

    // Load Directory Users, Departments, Projects & My Effective Permissions
    const loadDirectoryUsers = useCallback(async () => {
        try {
            setLoadingUsers(true);
            const [usersRes, deptRes, projRes, permRes, onlineRes] = await Promise.all([
                getAvailableUsersForChat(),
                getDepartments(false, activeCompanyId),
                getProjects().catch(() => null),
                getMyChatPermissions().catch(() => null),
                getOnlineUsers().catch(() => null)
            ]);
            if (usersRes.data?.success) setAvailableUsers(usersRes.data.users || []);
            if (deptRes.data?.success) setDepartments(deptRes.data.departments || []);
            if (projRes?.data?.success && Array.isArray(projRes.data.projects)) {
                setProjects(projRes.data.projects);
            }
            if (permRes?.data?.success && permRes.data.permissions) {
                setMyChatPermissions(permRes.data.permissions);
            }
            if (onlineRes?.data?.success && Array.isArray(onlineRes.data.userIds)) {
                setOnlineUserIds(onlineRes.data.userIds);
            }
        } catch (err) {
            console.error("Error loading chat directory:", err);
        } finally {
            setLoadingUsers(false);
        }
    }, [activeCompanyId]);

    // Handle ?convId=...&msgId=... navigation from global TopBar search
    useEffect(() => {
        const cid = searchParams.get("convId");
        const mid = searchParams.get("msgId");
        if (cid) {
            const parsedCid = parseInt(cid, 10);
            if (!isNaN(parsedCid)) {
                setSelectedConvId(parsedCid);
                setMobileShowThread(true);
            }
            if (mid) {
                setTargetHighlightMsgId(parseInt(mid, 10));
            }
            setSearchParams({}, { replace: true });
        }
    }, [searchParams, setSearchParams]);

    // Fetch personal bookmarks
    const loadBookmarks = useCallback(async () => {
        try {
            setLoadingBookmarks(true);
            const res = await getBookmarkedChatMessages(100);
            if (res.data?.success && Array.isArray(res.data.bookmarks)) {
                setBookmarks(res.data.bookmarks);
            }
        } catch (err) {
            console.error("Failed to fetch bookmarks:", err);
        } finally {
            setLoadingBookmarks(false);
        }
    }, []);

    // Debounced cross-conversation search when typing in left sidebar search bar
    useEffect(() => {
        const q = searchQuery.trim();
        if (q.length < 2) {
            setCrossSearchResults([]);
            setCrossSearching(false);
            return;
        }
        let active = true;
        setCrossSearching(true);
        const timer = setTimeout(async () => {
            try {
                const res = await searchChatMessages(q, 20);
                if (active && res.data?.success && Array.isArray(res.data.messages)) {
                    setCrossSearchResults(res.data.messages);
                }
            } catch (_) {
                if (active) setCrossSearchResults([]);
            } finally {
                if (active) setCrossSearching(false);
            }
        }, 280);
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [searchQuery]);

    // Load bookmark list on mount
    useEffect(() => {
        loadBookmarks();
    }, [loadBookmarks]);

    useEffect(() => {
        fetchConversationsList();
        loadDirectoryUsers();
    }, [activeCompanyId, fetchConversationsList, loadDirectoryUsers]);

    // Load Messages when active conversation changes
    useEffect(() => {
        if (!selectedConvId) return;

        setReplyingToMsg(null);
        setEditingMsg(null);
        setShowSearchInChat(false);
        setChatMessageSearch("");

        if (socketRef.current) {
            socketRef.current.emit("join_conversation", selectedConvId);
        }

        getChannelParticipants(selectedConvId)
            .then(res => {
                if (res.data?.success && Array.isArray(res.data.participants)) {
                    setChannelParticipants(res.data.participants);
                }
            })
            .catch(() => {});

        const fetchMsg = async () => {
            try {
                setLoadingMessages(true);
                const res = await getMessages(selectedConvId, 100);
                if (res.data?.success && Array.isArray(res.data.messages)) {
                    setMessages(res.data.messages);
                }
                await markConversationRead(selectedConvId);
                setConversations(prev => prev.map(c => c.id === selectedConvId ? { ...c, unread_count: 0, unread_mentions_count: 0 } : c));
            } catch (err) {
                console.error("Error loading messages:", err);
                toast.error(err.response?.data?.message || "Unable to load messages");
                setMessages([]);
            } finally {
                setLoadingMessages(false);
            }
        };

        fetchMsg();

        return () => {
            if (socketRef.current) {
                socketRef.current.emit("leave_conversation", selectedConvId);
            }
        };
    }, [selectedConvId]);

    // Keep outer page pinned at top; ONLY scroll the internal messages container cleanly
    useEffect(() => {
        window.scrollTo(0, 0);
    }, []);

    // Close open dialogs/popovers on Escape key
    useEffect(() => {
        const hasOpenOverlay =
            isGroupModalOpen ||
            isDirectModalOpen ||
            isBroadcastModalOpen ||
            ackAuditModal.open ||
            Boolean(taskTargetMsg) ||
            Boolean(previewFile) ||
            showEmojiPicker;

        if (!hasOpenOverlay) return;

        const handleEscKey = (e) => {
            if (e.key !== "Escape") return;
            if (previewFile) {
                setPreviewFile(null);
                return;
            }
            if (taskTargetMsg) {
                setTaskTargetMsg(null);
                return;
            }
            if (ackAuditModal.open) {
                setAckAuditModal({ open: false, title: "", list: [], loading: false });
                return;
            }
            if (isGroupModalOpen) {
                setIsGroupModalOpen(false);
                return;
            }
            if (isDirectModalOpen) {
                setIsDirectModalOpen(false);
                return;
            }
            if (isBroadcastModalOpen) {
                setIsBroadcastModalOpen(false);
                return;
            }
            if (showEmojiPicker) {
                setShowEmojiPicker(false);
                return;
            }
            if (showDetailsPanel) {
                setShowDetailsPanel(false);
                return;
            }
            if (showKbPanel) {
                setShowKbPanel(false);
            }
        };

        window.addEventListener("keydown", handleEscKey);
        return () => window.removeEventListener("keydown", handleEscKey);
    }, [
        isGroupModalOpen,
        isDirectModalOpen,
        isBroadcastModalOpen,
        ackAuditModal.open,
        taskTargetMsg,
        previewFile,
        showEmojiPicker,
        showDetailsPanel,
        showKbPanel
    ]);

    // Scroll to specific message by ID (for Reply quote click, Search hit, Bookmark, or Pinned bar click)
    const scrollToMessage = useCallback((targetId) => {
        const el = msgRefs.current[targetId];
        const container = messagesContainerRef.current;
        if (el && container) {
            const topOffset = el.offsetTop - container.offsetTop - 24;
            container.scrollTo({ top: Math.max(0, topOffset), behavior: "smooth" });
            el.classList.add("ring-2", "ring-[#2878C7]", "rounded-2xl");
            setTimeout(() => {
                el.classList.remove("ring-2", "ring-[#2878C7]", "rounded-2xl");
            }, 1600);
        }
    }, []);

    const prevScrollConvIdRef = useRef(null);
    const prevLastMsgIdRef = useRef(null);

    useEffect(() => {
        const container = messagesContainerRef.current;
        if (!container || loadingMessages) return;

        if (targetHighlightMsgId && msgRefs.current[targetHighlightMsgId]) {
            scrollToMessage(targetHighlightMsgId);
            setTargetHighlightMsgId(null);
            prevScrollConvIdRef.current = selectedConvId;
            prevLastMsgIdRef.current = messages[messages.length - 1]?.id ?? null;
            return;
        }

        const lastMsg = messages[messages.length - 1] || null;
        const lastId = lastMsg?.id ?? null;
        const convChanged = String(prevScrollConvIdRef.current) !== String(selectedConvId);
        const hasNewLastMsg = lastId !== null && String(lastId) !== String(prevLastMsgIdRef.current);
        const isNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 160;
        const isMineNew = hasNewLastMsg && String(lastMsg?.sender_id) === String(user.id);

        if (convChanged || isMineNew || (hasNewLastMsg && isNearBottom)) {
            container.scrollTop = container.scrollHeight;
        }

        prevScrollConvIdRef.current = selectedConvId;
        prevLastMsgIdRef.current = lastId;
    }, [messages, selectedConvId, loadingMessages, targetHighlightMsgId, scrollToMessage, user.id]);

    // File helpers
    const getFullFileUrl = (url) => {
        if (!url) return "";
        if (url.startsWith("http://") || url.startsWith("https://")) return url;
        const originFallback =
            typeof window !== "undefined" && window.location.origin !== "null"
                ? window.location.origin
                : "https://myinterlink.in";
        const apiBase = (import.meta.env.VITE_SOCKET_URL || "").trim()
            || (import.meta.env.VITE_API_URL ? import.meta.env.VITE_API_URL.replace(/\/api\/?$/, "") : null)
            || originFallback;
        return `${apiBase}${url.startsWith("/") ? "" : "/"}${url}`;
    };

    const isImageFile = (fileName, mime) => {
        if (mime && mime.startsWith("image/")) return true;
        if (!fileName) return false;
        return /\.(jpg|jpeg|png|gif|webp|svg|bmp)$/i.test(fileName);
    };

    const isPdfFile = (fileName, mime) => {
        if (mime === "application/pdf") return true;
        if (!fileName) return false;
        return /\.pdf$/i.test(fileName);
    };

    const isAudioFile = (fileName, mime) => {
        if (mime && mime.startsWith("audio/")) return true;
        if (!fileName) return false;
        return /\.(webm|ogg|mp3|wav|m4a)$/i.test(fileName) && fileName.toLowerCase().includes("voice-note") || /\.(mp3|wav|ogg|m4a)$/i.test(fileName);
    };

    const handleToggleBookmark = async (msg) => {
        try {
            const res = await toggleBookmarkChatMessage(msg.id);
            if (res.data?.success) {
                const isNowBookmarked = Boolean(res.data.bookmarked);
                setMessages(prev => prev.map(m => String(m.id) === String(msg.id) ? { ...m, bookmarked_by_me: isNowBookmarked } : m));
                toast.success(isNowBookmarked ? "Message saved to bookmarks" : "Bookmark removed");
                loadBookmarks();
                window.dispatchEvent(new CustomEvent("chat_bookmarks_updated"));
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Unable to bookmark message");
        }
    };

    const handleExportConversation = async (format = "json") => {
        if (!selectedConvId) return;
        try {
            setExportingChat(true);
            const res = await exportChatConversation(selectedConvId, format);
            const blobUrl = URL.createObjectURL(res.data);
            const a = document.createElement("a");
            a.href = blobUrl;
            a.download = `chat-export-${selectedConvId}.${format}`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(blobUrl);
            toast.success(`Exported conversation as ${format.toUpperCase()}`);
        } catch (err) {
            let errMsg = "Export failed or disabled by policy";
            if (err.response?.data instanceof Blob) {
                try {
                    const txt = await err.response.data.text();
                    const parsed = JSON.parse(txt);
                    if (parsed?.message) errMsg = parsed.message;
                } catch (_) {}
            } else if (err.response?.data?.message) {
                errMsg = err.response.data.message;
            }
            toast.error(errMsg);
        } finally {
            setExportingChat(false);
        }
    };

    const handleOpenConvertToTask = (msg) => {
        setTaskTargetMsg(msg);
    };

    const syncComposerState = useCallback(() => {
        const el = textareaRef.current;
        if (!el) return;
        const serialized = serializeComposerToMarkdown(el);
        setMessageText(serialized);
        adjustTextareaHeight();
        updateActiveFormats();

        const textBeforeCursor = getTextBeforeCaret(el);
        const match = textBeforeCursor.match(/(?:^|\s)@([a-zA-Z0-9_]*)$/);
        if (match) {
            setMentionQuery(match[1]);
            setShowMentionDropdown(true);
            setMentionSelectedIndex(0);
        } else {
            setShowMentionDropdown(false);
            setMentionQuery("");
        }

        if (socketRef.current && selectedConvId && myChatPermissions?.typing_indicators_enabled !== false) {
            socketRef.current.emit("typing", {
                conversationId: selectedConvId,
                userName: user.name || "Colleague"
            });
        }
    }, [serializeComposerToMarkdown, adjustTextareaHeight, updateActiveFormats, getTextBeforeCaret, selectedConvId, myChatPermissions?.typing_indicators_enabled, user.name]);

    const insertPlainTextAtCaret = useCallback((text) => {
        const el = textareaRef.current;
        if (!el) return;
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) {
            placeCaretEnd(el);
        }
        document.execCommand("insertText", false, text);
        syncComposerState();
    }, [placeCaretEnd, syncComposerState]);

    const applyRichFormat = useCallback((type) => {
        const el = textareaRef.current;
        if (!el) return;
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) {
            placeCaretEnd(el);
        }

        if (type === "bold") {
            document.execCommand("bold");
            syncComposerState();
            return;
        }
        if (type === "italic") {
            document.execCommand("italic");
            syncComposerState();
            return;
        }
        if (type === "code") {
            const curSel = window.getSelection();
            if (!curSel || curSel.rangeCount === 0) return;
            const range = curSel.getRangeAt(0);
            let existingCode = range.commonAncestorContainer;
            while (existingCode && existingCode !== el) {
                if (existingCode.nodeType === Node.ELEMENT_NODE && existingCode.tagName.toUpperCase() === "CODE") break;
                existingCode = existingCode.parentNode;
            }
            if (existingCode && existingCode !== el && existingCode.tagName?.toUpperCase() === "CODE") {
                const txt = document.createTextNode(existingCode.textContent || "");
                existingCode.replaceWith(txt);
                const nextRange = document.createRange();
                nextRange.selectNodeContents(txt);
                nextRange.collapse(false);
                curSel.removeAllRanges();
                curSel.addRange(nextRange);
            } else {
                const selectedStr = range.toString();
                const codeEl = document.createElement("code");
                codeEl.className = "px-1.5 py-0.5 rounded bg-slate-100 text-rose-700 border border-slate-200 font-mono text-[12px]";
                codeEl.textContent = selectedStr || "code";
                range.deleteContents();
                range.insertNode(codeEl);
                const space = document.createTextNode("\u00A0");
                codeEl.after(space);
                const nextRange = document.createRange();
                if (!selectedStr) {
                    nextRange.selectNodeContents(codeEl);
                } else {
                    nextRange.setStartAfter(space);
                    nextRange.collapse(true);
                }
                curSel.removeAllRanges();
                curSel.addRange(nextRange);
            }
            syncComposerState();
            return;
        }
        if (type === "link") {
            const curSel = window.getSelection();
            savedLinkRangeRef.current = curSel && curSel.rangeCount > 0 ? curSel.getRangeAt(0).cloneRange() : null;
            const selectedStr = savedLinkRangeRef.current ? savedLinkRangeRef.current.toString().trim() : "";
            setLinkPopover({ open: true, label: selectedStr, url: "https://" });
        }
    }, [placeCaretEnd, syncComposerState]);

    const handleInsertRichLink = useCallback((e) => {
        if (e) e.preventDefault();
        const el = textareaRef.current;
        const cleanUrl = (linkPopover.url || "").trim();
        const cleanLabel = (linkPopover.label || "").trim() || cleanUrl;
        if (!cleanUrl || !/^https?:\/\/\S+/i.test(cleanUrl)) {
            toast.error("Enter a valid http:// or https:// URL");
            return;
        }
        if (el) {
            el.focus();
            const sel = window.getSelection();
            if (savedLinkRangeRef.current) {
                sel.removeAllRanges();
                sel.addRange(savedLinkRangeRef.current);
            } else {
                placeCaretEnd(el);
            }
            const range = sel.getRangeAt(0);
            const anchor = document.createElement("a");
            anchor.href = cleanUrl;
            anchor.target = "_blank";
            anchor.rel = "noopener noreferrer";
            anchor.className = "underline font-semibold text-[#0056cf]";
            anchor.textContent = cleanLabel;
            range.deleteContents();
            range.insertNode(anchor);
            const space = document.createTextNode("\u00A0");
            anchor.after(space);
            const nextRange = document.createRange();
            nextRange.setStartAfter(space);
            nextRange.collapse(true);
            sel.removeAllRanges();
            sel.addRange(nextRange);
            syncComposerState();
        }
        savedLinkRangeRef.current = null;
        setLinkPopover({ open: false, label: "", url: "https://" });
    }, [linkPopover, placeCaretEnd, syncComposerState]);

    const handleStopVoiceRecording = useCallback(() => {
        if (recordTimerRef.current) {
            clearInterval(recordTimerRef.current);
            recordTimerRef.current = null;
        }
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
            mediaRecorderRef.current.stop();
        }
        setIsRecordingAudio(false);
    }, []);

    const handleStartVoiceRecording = async () => {
        if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
            toast.error("Voice recording is not supported in this browser");
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            audioStreamRef.current = stream;
            const mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
            const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
            audioChunksRef.current = [];

            recorder.ondataavailable = (ev) => {
                if (ev.data && ev.data.size > 0) {
                    audioChunksRef.current.push(ev.data);
                }
            };

            recorder.onstop = () => {
                const finalMime = recorder.mimeType || "audio/webm";
                const blob = new Blob(audioChunksRef.current, { type: finalMime });
                const ext = finalMime.includes("ogg") ? "ogg" : "webm";
                const voiceFile = new File([blob], `voice-note-${Date.now()}.${ext}`, { type: finalMime });
                setSelectedFile(voiceFile);
                if (audioStreamRef.current) {
                    audioStreamRef.current.getTracks().forEach(t => t.stop());
                    audioStreamRef.current = null;
                }
            };

            mediaRecorderRef.current = recorder;
            recorder.start();
            setRecordingSeconds(0);
            setIsRecordingAudio(true);
            recordTimerRef.current = setInterval(() => {
                setRecordingSeconds(s => s + 1);
            }, 1000);
        } catch (err) {
            toast.error("Microphone permission denied or unavailable");
        }
    };

    useEffect(() => {
        return () => {
            if (recordTimerRef.current) clearInterval(recordTimerRef.current);
            if (audioStreamRef.current) {
                audioStreamRef.current.getTracks().forEach(t => t.stop());
            }
        };
    }, []);

    const getFileIcon = (fileName) => {
        if (!fileName) return "fa-solid fa-file-lines text-slate-400";
        const ext = fileName.split(".").pop().toLowerCase();
        if (["pdf"].includes(ext)) return "fa-solid fa-file-pdf text-rose-500";
        if (["xlsx", "xls", "csv", "tsv"].includes(ext)) return "fa-solid fa-file-excel text-emerald-600";
        if (["docx", "doc"].includes(ext)) return "fa-solid fa-file-word text-blue-600";
        if (["pptx", "ppt"].includes(ext)) return "fa-solid fa-file-powerpoint text-orange-600";
        if (["xml", "json", "html", "sql", "js", "ts", "py"].includes(ext)) return "fa-solid fa-file-code text-amber-600";
        if (["mp4", "webm", "mov"].includes(ext)) return "fa-solid fa-file-video text-purple-600";
        if (["mp3", "wav", "ogg"].includes(ext)) return "fa-solid fa-file-audio text-purple-600";
        if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return "fa-solid fa-file-zipper text-yellow-600";
        return "fa-solid fa-file-lines text-slate-500";
    };

    const handleOpenFilePreview = (msg) => {
        setPreviewFile({
            messageId: msg.id,
            url: getFullFileUrl(msg.file_url),
            name: msg.file_name || "Attachment",
            size: msg.file_size,
            mime: msg.file_mime,
            isImage: isImageFile(msg.file_name, msg.file_mime),
            isPdf: isPdfFile(msg.file_name, msg.file_mime)
        });
    };

    const getConvDisplay = (conv) => {
        if (!conv) return { name: "Chat", subtitle: "", initial: "C", isDirect: false };
        if (conv.type === "DIRECT") {
            return {
                name: conv.other_user_name || "Direct Message",
                subtitle: conv.other_user_department || conv.other_user_role || "Colleague",
                initial: (conv.other_user_name || "U").charAt(0).toUpperCase(),
                isDirect: true
            };
        }
        const projectSuffix = conv.project_name ? ` • 📁 ${conv.project_name}` : "";
        return {
            name: conv.title || "Group Channel",
            subtitle: conv.type === "BROADCAST"
                ? (conv.target_department_name ? `${conv.target_department_name} Broadcast` : "Company Announcement")
                : `${conv.member_count} members${projectSuffix}`,
            initial: (conv.title || "G").charAt(0).toUpperCase(),
            isDirect: false
        };
    };

    const activeDisplay = getConvDisplay(activeConv);
    const totalUnreadCount = useMemo(() => {
        return conversations.reduce((acc, c) => acc + (Number(c.unread_count) || 0), 0);
    }, [conversations]);
    const unreadConversationsCount = useMemo(() => {
        return conversations.filter(c => Number(c.unread_count) > 0).length;
    }, [conversations]);

    useEffect(() => {
        return () => {
            document.title = "Interlink - Enterprise Collaboration Suite";
        };
    }, []);

    useEffect(() => {
        if (totalUnreadCount > 0) {
            document.title = `(${totalUnreadCount}) Messages - Interlink`;
        } else {
            document.title = "Chat & Messaging - Interlink";
        }
        window.dispatchEvent(
            new CustomEvent("chat_unread_updated", {
                detail: { unreadConversationsCount, totalUnreadCount }
            })
        );
    }, [totalUnreadCount, unreadConversationsCount]);

    const pinnedMessages = useMemo(() => {
        return messages.filter(m => m.is_pinned && !m.is_deleted);
    }, [messages]);

    const filteredConversations = useMemo(() => {
        return conversations.filter(c => {
            const display = getConvDisplay(c);
            const matchesSearch = display.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                (c.last_message_text && c.last_message_text.toLowerCase().includes(searchQuery.toLowerCase()));

            if (!matchesSearch) return false;

            if (filterCategory === "DIRECT") return c.type === "DIRECT";
            if (filterCategory === "GROUP") return c.type === "GROUP";
            if (filterCategory === "BROADCAST") return c.type === "BROADCAST";
            if (filterCategory === "UNREAD") return Number(c.unread_count) > 0;
            return true;
        });
    }, [conversations, searchQuery, filterCategory]);

    const handleSelectFilter = (category) => {
        setFilterCategory(category);
        if (category === "UNREAD") {
            return;
        }
        const matches = conversations.filter(c => {
            if (category === "DIRECT") return c.type === "DIRECT";
            if (category === "GROUP") return c.type === "GROUP";
            if (category === "BROADCAST") return c.type === "BROADCAST";
            return true;
        });

        if (matches.length > 0) {
            if (!matches.some(c => c.id === selectedConvId)) {
                setSelectedConvId(matches[0].id);
            }
        } else {
            setSelectedConvId(null);
        }
    };

    // Send or Save Edited Message Handler
    const handleSendMessage = async (e) => {
        if (e) e.preventDefault();
        const trimmed = messageText.trim();

        if (editingMsg) {
            if (!trimmed) {
                toast.error("Message text cannot be empty");
                return;
            }
            if (trimmed === (editingMsg.message_text || "").trim()) {
                setEditingMsg(null);
                setMessageText("");
                if (textareaRef.current) {
                    textareaRef.current.innerHTML = "";
                    textareaRef.current.style.height = "42px";
                }
                return;
            }
            setSending(true);
            try {
                const res = await editChatMessage(editingMsg.id, trimmed);
                if (res.data?.success) {
                    toast.success("Message updated");
                    setMessages(prev => prev.map(m => String(m.id) === String(editingMsg.id) ? { ...m, message_text: trimmed, is_edited: true } : m));
                    setEditingMsg(null);
                    setMessageText("");
                    setActiveFormats({ bold: false, italic: false, code: false });
                    if (textareaRef.current) {
                        textareaRef.current.innerHTML = "";
                        textareaRef.current.style.height = "42px";
                    }
                }
            } catch (err) {
                toast.error(err.response?.data?.message || "Failed to edit message");
            } finally {
                setSending(false);
            }
            return;
        }

        if (!trimmed && !selectedFile) return;

        setSending(true);
        try {
            const isAnnouncement = Boolean(isAnnouncementMode && announcementTitle.trim());
            const resolvedMentions = resolveMentionIdsFromText(trimmed);
            const finalMentions = resolvedMentions.length > 0 ? resolvedMentions : null;
            const res = await postChatMessage(selectedConvId, {
                messageText: trimmed,
                parentMessageId: replyingToMsg?.id || null,
                isAnnouncement,
                announcementTitle: isAnnouncement ? announcementTitle.trim() : null,
                announcementPriority: isAnnouncement ? announcementPriority : "COMPANY_UPDATE",
                publishAt: (isAnnouncement && announcementPublishAt) ? announcementPublishAt : null,
                announcementExpiry: (isAnnouncement && announcementExpiry) ? announcementExpiry : null,
                mentions: finalMentions
            }, selectedFile);

            if (res.data?.success && res.data.message) {
                const newMsg = res.data.message;
                const isScheduledFuture = isAnnouncement && announcementPublishAt && new Date(announcementPublishAt).getTime() > Date.now();
                if (isScheduledFuture) {
                    toast.success("Announcement scheduled for future delivery");
                }
                setMessages(prev => prev.some(m => String(m.id) === String(newMsg.id)) ? prev : [...prev, newMsg]);
                setMessageText("");
                setActiveFormats({ bold: false, italic: false, code: false });
                setReplyingToMsg(null);
                if (textareaRef.current) {
                    textareaRef.current.innerHTML = "";
                    textareaRef.current.style.height = "42px";
                }
                setSelectedFile(null);
                setAnnouncementTitle("");
                setAnnouncementPublishAt("");
                setAnnouncementExpiry("");
                setIsAnnouncementMode(false);
                setMentionedUserIds([]);
                setShowMentionDropdown(false);
                if (fileInputRef.current) fileInputRef.current.value = "";
                socketRef.current?.emit("stop_typing", { conversationId: selectedConvId });

                setConversations(prev => {
                    const updated = prev.map(c => {
                        if (String(c.id) === String(selectedConvId)) {
                            return {
                                ...c,
                                last_message_id: newMsg.id,
                                last_message_text: newMsg.message_text,
                                last_message_type: newMsg.message_type,
                                last_message_time: newMsg.created_at,
                                last_message_sender_name: user.name || "Me",
                                unread_count: 0
                            };
                        }
                        return c;
                    });
                    return [...updated].sort((a, b) => {
                        if (a.is_pinned !== b.is_pinned) return b.is_pinned ? 1 : -1;
                        if (String(a.id) === String(selectedConvId)) return -1;
                        if (String(b.id) === String(selectedConvId)) return 1;
                        const timeA = a.last_message_time ? new Date(a.last_message_time).getTime() : 0;
                        const timeB = b.last_message_time ? new Date(b.last_message_time).getTime() : 0;
                        return timeB - timeA;
                    });
                });
            }
        } catch (err) {
            console.error("Send message error:", err);
            toast.error(err.response?.data?.message || "Failed to send message");
        } finally {
            setSending(false);
        }
    };

    // Share Knowledge Article Card into Active Chat
    const handleSendKbCard = async (article) => {
        if (!selectedConvId || !article?.id) return;
        try {
            setSending(true);
            const res = await postChatMessage(selectedConvId, {
                messageText: `Shared Knowledge Base ${article.article_type === "faq" ? "FAQ" : "article"}: ${article.title}`,
                messageType: "KB_ARTICLE",
                kbArticleId: article.id
            });
            if (res.data?.success && res.data.message) {
                const newMsg = res.data.message;
                setMessages(prev => prev.some(m => String(m.id) === String(newMsg.id)) ? prev : [...prev, newMsg]);
                toast.success("Article card shared in chat");
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to share Knowledge Base article");
        } finally {
            setSending(false);
        }
    };

    const handleInsertKbLink = (article, shareUrl) => {
        const snippet = `${article.title}: ${shareUrl}`;
        const el = textareaRef.current;
        if (el) {
            placeCaretEnd(el);
            const prefix = serializeComposerToMarkdown(el).trim() ? "\n" : "";
            document.execCommand("insertText", false, prefix + snippet);
            syncComposerState();
        }
    };

    const kbContextText = useMemo(() => {
        return messages
            .slice(-4)
            .filter(m => !m.is_deleted && m.message_text)
            .map(m => m.message_text)
            .join(" ");
    }, [messages]);

    // Fetch Channel Participants
    const fetchParticipants = useCallback(async () => {
        if (!selectedConvId || !activeConv || activeConv.type === "DIRECT") return;
        try {
            setLoadingParticipants(true);
            const res = await getChannelParticipants(selectedConvId);
            if (res.data?.success) {
                setChannelParticipants(res.data.participants || []);
            }
        } catch (err) {
            console.error("Error loading participants:", err);
        } finally {
            setLoadingParticipants(false);
        }
    }, [selectedConvId, activeConv]);

    useEffect(() => {
        if (showDetailsPanel && activeConv && activeConv.type !== "DIRECT") {
            fetchParticipants();
        }
    }, [showDetailsPanel, selectedConvId, activeConv, fetchParticipants]);

    const handleAddMember = async (e) => {
        if (e) e.preventDefault();
        if (!selectedNewMemberId) {
            toast.error("Please select a colleague to add");
            return;
        }
        try {
            const res = await addChannelParticipant(selectedConvId, selectedNewMemberId, "MEMBER");
            if (res.data?.success) {
                toast.success("Member added to channel");
                setSelectedNewMemberId("");
                setIsAddMemberOpen(false);
                fetchParticipants();
                fetchConversationsList();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to add member");
        }
    };

    const handleToggleParticipantRole = async (member) => {
        const nextRole = member.role === "ADMIN" ? "MEMBER" : "ADMIN";
        try {
            const res = await updateChannelParticipantRole(selectedConvId, member.user_id, nextRole);
            if (res.data?.success) {
                toast.success(`${member.name} is now ${nextRole}`);
                fetchParticipants();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update role");
        }
    };

    const handleRemoveMember = async (memberUserId, memberName) => {
        if (!window.confirm(`Are you sure you want to remove ${memberName || "this user"} from this channel?`)) return;
        try {
            const res = await removeChannelParticipant(selectedConvId, memberUserId);
            if (res.data?.success) {
                toast.success("Member removed from channel");
                fetchParticipants();
                fetchConversationsList();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to remove member");
        }
    };

    const handleUpdateChannelGovernance = async (patch) => {
        if (!activeConv) return;
        try {
            const res = await updateChannelSettings(activeConv.id, patch);
            if (res.data?.success) {
                toast.success("Channel governance updated");
                fetchConversationsList();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update channel settings");
        }
    };

    const handleToggleConvPreference = async (conv, field) => {
        const nextVal = !conv[field];
        try {
            await updateConversationPreferences(conv.id, { [field]: nextVal });
            setConversations(prev => {
                const updated = prev.map(c => c.id === conv.id ? { ...c, [field]: nextVal } : c);
                return [...updated].sort((a, b) => {
                    if (a.is_pinned !== b.is_pinned) return b.is_pinned ? 1 : -1;
                    const tA = a.last_message_time ? new Date(a.last_message_time).getTime() : 0;
                    const tB = b.last_message_time ? new Date(b.last_message_time).getTime() : 0;
                    return tB - tA;
                });
            });
        } catch (err) {
            toast.error("Failed to update conversation preference");
        }
    };

    // Insert @mention pill directly at exact DOM caret position inside WYSIWYG composer
    const handleSelectMention = (candidate) => {
        const el = textareaRef.current;
        if (!el) return;
        el.focus();

        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
            const node = sel.anchorNode;
            const offset = sel.anchorOffset;
            if (node.nodeType === Node.TEXT_NODE) {
                const textBefore = (node.nodeValue || "").slice(0, offset);
                const atMatch = textBefore.match(/(?:^|\s)@([a-zA-Z0-9_]*)$/);
                if (atMatch) {
                    const matchStart = textBefore.lastIndexOf("@");
                    const replaceRange = document.createRange();
                    replaceRange.setStart(node, matchStart);
                    replaceRange.setEnd(node, offset);
                    replaceRange.deleteContents();
                    sel.removeAllRanges();
                    sel.addRange(replaceRange);
                }
            }
        } else {
            placeCaretEnd(el);
        }

        const displayName = candidate.name || candidate.username;
        const pill = document.createElement("span");
        pill.dataset.mention = "true";
        pill.contentEditable = "false";
        pill.className = "inline-block font-bold text-[#0056cf] bg-blue-50 border border-blue-200 px-1.5 py-0.2 rounded-md mx-0.5 text-[12px] select-none";
        pill.textContent = `@${displayName}`;

        const curRange = window.getSelection().getRangeAt(0);
        curRange.insertNode(pill);
        const trailingSpace = document.createTextNode("\u00A0");
        pill.after(trailingSpace);
        const afterRange = document.createRange();
        afterRange.setStartAfter(trailingSpace);
        afterRange.collapse(true);
        const curSel = window.getSelection();
        curSel.removeAllRanges();
        curSel.addRange(afterRange);

        const uid = candidate.id === "all" ? "all" : (candidate.user_id || candidate.id);
        if (uid) setMentionedUserIds(prev => [...new Set([...prev, uid])]);
        setShowMentionDropdown(false);
        setMentionQuery("");
        syncComposerState();
    };

    // Reactions, Edits, Deletes, Pins, Announcements, Reports
    const handleReaction = async (messageId, emoji) => {
        try {
            const res = await toggleReaction(messageId, emoji, selectedConvId);
            if (res.data?.success) {
                setMessages(prev => prev.map(m => String(m.id) === String(messageId) ? { ...m, reactions: res.data.reactions } : m));
            }
        } catch (err) {
            console.error("Reaction error:", err);
        }
    };

    const handleEditMessage = (msg) => {
        setReplyingToMsg(null);
        setSelectedFile(null);
        setIsAnnouncementMode(false);
        setEditingMsg(msg);
        const text = msg.message_text || "";
        setMessageText(text);
        if (textareaRef.current) {
            textareaRef.current.textContent = text;
            adjustTextareaHeight();
            placeCaretEnd(textareaRef.current);
        }
    };

    const handleDeleteMessage = async (msg) => {
        if (!window.confirm("Are you sure you want to delete this message?")) return;
        try {
            const res = await deleteChatMessage(msg.id);
            if (res.data?.success) {
                toast.success("Message deleted");
                setMessages(prev => prev.map(m => String(m.id) === String(msg.id)
                    ? { ...m, is_deleted: true, is_pinned: false, message_text: "This message was deleted", file_url: null, file_name: null }
                    : m));
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to delete message");
        }
    };

    const handleTogglePinMessage = async (msg) => {
        try {
            const res = await togglePinChatMessage(msg.id);
            if (res.data?.success) {
                const nextPinned = res.data.result?.isPinned ?? !msg.is_pinned;
                toast.success(nextPinned ? "Message pinned" : "Message unpinned");
                setMessages(prev => prev.map(m => String(m.id) === String(msg.id) ? { ...m, is_pinned: nextPinned } : m));
            }
        } catch (err) {
            toast.error("Failed to pin message");
        }
    };

    const handleAcknowledge = async (msg) => {
        try {
            const res = await acknowledgeAnnouncement(msg.id);
            if (res.data?.success) {
                toast.success("Announcement acknowledged");
                const ackCount = res.data.result?.ackCount ?? ((msg.ack_count || 0) + 1);
                setMessages(prev => prev.map(m => String(m.id) === String(msg.id)
                    ? { ...m, ack_count: ackCount, acknowledged_by_me: true }
                    : m));
            }
        } catch (err) {
            toast.error("Failed to acknowledge announcement");
        }
    };

    const handleOpenAckAudit = async (msg) => {
        setAckAuditModal({ open: true, title: msg.announcement_title || "Announcement Acknowledgements", list: [], loading: true });
        try {
            const res = await getAnnouncementAcks(msg.id);
            if (res.data?.success) {
                setAckAuditModal({ open: true, title: msg.announcement_title || "Announcement Acknowledgements", list: res.data.acknowledgements || [], loading: false });
            }
        } catch (_) {
            setAckAuditModal(prev => ({ ...prev, loading: false }));
        }
    };

    const handleReportMessage = async (msg) => {
        const reason = window.prompt("Reason for reporting this message:");
        if (!reason || !reason.trim()) return;
        try {
            const res = await reportChatMessage(msg.id, reason.trim());
            if (res.data?.success) {
                toast.success("Report submitted to administrators for moderation review");
            }
        } catch (err) {
            toast.error("Failed to submit report");
        }
    };

    // Start Direct Chat / Create Group / Create Broadcast
    const handleStartDirectChat = async (targetUser) => {
        try {
            const res = await startDirectChat(targetUser.id);
            if (res.data?.success) {
                setIsDirectModalOpen(false);
                await fetchConversationsList();
                setSelectedConvId(res.data.conversationId);
                setMobileShowThread(true);
                toast.success(`Chat opened with ${targetUser.name}`);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Could not open chat");
        }
    };

    const handleCreateGroup = async (e) => {
        e.preventDefault();
        if (!groupForm.title.trim()) {
            toast.error("Group title is required");
            return;
        }
        setCreatingChannel(true);
        try {
            const res = await createChannel({
                type: "GROUP",
                title: groupForm.title.trim(),
                description: groupForm.description.trim() || null,
                isAdminOnly: groupForm.isAdminOnly,
                targetDepartmentId: groupForm.targetDepartmentId || null,
                projectId: groupForm.projectId || null,
                historicAccessOnRemove: groupForm.historicAccessOnRemove || "VISIBLE",
                memberIds: groupForm.memberIds
            });
            if (res.data?.success) {
                toast.success("Group channel created!");
                setIsGroupModalOpen(false);
                setGroupForm({ title: "", description: "", isAdminOnly: false, targetDepartmentId: "", projectId: "", historicAccessOnRemove: "VISIBLE", memberIds: [] });
                await fetchConversationsList();
                setSelectedConvId(res.data.conversationId);
                setMobileShowThread(true);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create group");
        } finally {
            setCreatingChannel(false);
        }
    };

    const handleCreateBroadcast = async (e) => {
        e.preventDefault();
        if (!broadcastForm.title.trim()) {
            toast.error("Broadcast channel name is required");
            return;
        }
        setCreatingChannel(true);
        try {
            const res = await createChannel({
                type: "BROADCAST",
                title: broadcastForm.title.trim(),
                description: broadcastForm.description.trim() || null,
                isAdminOnly: true,
                broadcastPriority: broadcastForm.broadcastPriority,
                targetDepartmentId: broadcastForm.targetDepartmentId || null
            });
            if (res.data?.success) {
                toast.success("Broadcast announcement channel created!");
                setIsBroadcastModalOpen(false);
                setBroadcastForm({ title: "", description: "", broadcastPriority: "COMPANY_UPDATE", targetDepartmentId: "" });
                await fetchConversationsList();
                setSelectedConvId(res.data.conversationId);
                setMobileShowThread(true);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create broadcast channel");
        } finally {
            setCreatingChannel(false);
        }
    };

    // Access checks for composer & channel governance
    const canSendMessages = isAdmin
        ? true
        : Boolean(
              myChatPermissions &&
                  myChatPermissions.can_send_messages !== false &&
                  hasPermission("chat", "write")
          );
    const isReadOnlyByPermission = Boolean(myChatPermissions) && !canSendMessages;
    const isRemovedParticipant = activeConv?.participant_status === "REMOVED";
    const isLockedFromPosting = useMemo(() => {
        if (!activeConv) return false;
        if (activeConv.is_admin_only && !isAdmin && activeConv.user_role !== "ADMIN") return true;
        return false;
    }, [activeConv, isAdmin]);

    const isBlockedDirect = useMemo(() => {
        if (!activeConv || activeConv.type !== "DIRECT" || isAdmin || !myChatPermissions || myChatPermissions.is_admin) {
            return false;
        }
        return myChatPermissions.can_direct_chat === false;
    }, [activeConv, isAdmin, myChatPermissions]);

    const isBlockedByDepartmentPolicy = useMemo(() => {
        if (!activeConv || activeConv.type !== "DIRECT" || isAdmin || !myChatPermissions || myChatPermissions.is_admin) {
            return false;
        }
        if (myChatPermissions.raw_chat_scope === "COMPANY_WIDE") return false;
        const scope = myChatPermissions.chat_scope || "DEPARTMENT_ONLY";
        const myDepts = Array.isArray(myChatPermissions.department_ids) && myChatPermissions.department_ids.length > 0
            ? myChatPermissions.department_ids.map(Number)
            : (myChatPermissions.department_id || user.department_id ? [Number(myChatPermissions.department_id || user.department_id)] : []);
        const otherDept = activeConv.other_user_department_id ? Number(activeConv.other_user_department_id) : null;

        if (myDepts.length === 0 || otherDept === null) return true;

        const internalAllowed = Array.isArray(myChatPermissions.internal_allowed_department_ids)
            ? myChatPermissions.internal_allowed_department_ids.map(Number)
            : myDepts;

        if (myDepts.includes(otherDept)) {
            return !internalAllowed.includes(otherDept);
        }
        if (scope === "COMPANY_WIDE") return false;
        if (scope === "MULTI_DEPARTMENT") {
            const allowedIds = Array.isArray(myChatPermissions.allowed_department_ids)
                ? myChatPermissions.allowed_department_ids.map(Number)
                : [];
            return !allowedIds.includes(otherDept);
        }
        return true;
    }, [activeConv, isAdmin, myChatPermissions, user.department_id]);

    const canSendFiles = Boolean(myChatPermissions?.can_send_files);
    const canCreateDirect = Boolean(myChatPermissions?.can_direct_chat);
    const canCreateGroup = Boolean(myChatPermissions?.can_create_group);
    const canCreateBroadcast = Boolean(myChatPermissions?.can_create_broadcast);
    const watermarkEnabled = myChatPermissions?.chat_watermark_enabled !== false;
    const presenceEnabled = myChatPermissions?.presence_enabled !== false;
    const readReceiptsEnabled = myChatPermissions?.read_receipts_enabled !== false;

    const filteredSharedFiles = useMemo(() => {
        return messages.filter(m => {
            if (!m.file_url || m.is_deleted) return false;
            const img = isImageFile(m.file_name, m.file_mime);
            if (filesFilter === "MEDIA" && !img) return false;
            if (filesFilter === "DOCS" && img) return false;
            if (filesSearchQuery.trim() && !(m.file_name || "").toLowerCase().includes(filesSearchQuery.toLowerCase())) return false;
            return true;
        });
    }, [messages, filesFilter, filesSearchQuery]);

    const watermarkProps = useMemo(() => ({
        userName: user.name || "Authorized User",
        userHandle: user.username || "",
        userId: user.id || "",
        userEmail: user.email || "",
        deviceId,
        companyName: activeCompanyName,
        contextRef: activeConv ? `Conv #${activeConv.id} • ${activeDisplay.name}` : "Interlink Chat"
    }), [user, deviceId, activeCompanyName, activeConv, activeDisplay.name]);

    const renderPriorityBadge = (priority) => {
        if (priority === "URGENT") {
            return <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 border border-rose-200 text-[9px] font-black uppercase">Urgent</span>;
        }
        if (priority === "POLICY_CHANGE") {
            return <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 border border-purple-200 text-[9px] font-black uppercase">Policy</span>;
        }
        if (priority === "COMPANY_UPDATE") {
            return <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200 text-[9px] font-black uppercase">Update</span>;
        }
        return null;
    };

    const isSidePanelOpen = Boolean(activeConv && (showDetailsPanel || (showKbPanel && canUseKnowledgeBase)));
    const showThreadOnMobile = Boolean(mobileShowThread && activeConv);

    return (
        <div className="h-full flex-1 min-h-0 flex bg-[#F6F8FB] overflow-hidden relative">
            {/* ── Left Column: Conversations Inbox (NO watermark here) ─────── */}
            <div className={`${showThreadOnMobile ? "hidden md:flex" : "flex"} w-full ${isSidePanelOpen ? "md:w-72 lg:w-64 xl:w-72" : "md:w-72 lg:w-80 xl:w-96"} flex-col bg-white border-r border-slate-200 shrink-0 min-h-0 transition-all duration-200`}>
                {/* Header */}
                <div className="p-3 sm:p-4 border-b border-slate-100 space-y-3 shrink-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <h2 className="text-lg font-black org-accent-text tracking-tight">Messages</h2>
                            <ThemedBadge
                                tone="accent"
                                size="xs"
                                title="Unread conversations"
                                className="px-2 font-extrabold"
                            >
                                {unreadConversationsCount}
                            </ThemedBadge>
                        </div>

                        <div className="flex items-center gap-1.5">
                            {filterCategory === "GROUP" ? (
                                canCreateGroup && (
                                    <ThemedButton
                                        variant="primary"
                                        size="sm"
                                        onClick={() => { loadDirectoryUsers(); setIsGroupModalOpen(true); }}
                                        className="font-bold"
                                        title="Create Group Channel"
                                    >
                                        <i className="fa-solid fa-users text-xs"></i>
                                        <span>Create Group</span>
                                    </ThemedButton>
                                )
                            ) : filterCategory === "BROADCAST" ? (
                                canCreateBroadcast && (
                                    <button
                                        onClick={() => { loadDirectoryUsers(); setIsBroadcastModalOpen(true); }}
                                        className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
                                        title="Create Broadcast Announcement"
                                    >
                                        <i className="fa-solid fa-bullhorn text-xs"></i>
                                        <span>New Broadcast</span>
                                    </button>
                                )
                            ) : filterCategory === "DIRECT" ? (
                                canCreateDirect && (
                                    <ThemedButton
                                        variant="primary"
                                        size="sm"
                                        onClick={() => { loadDirectoryUsers(); setIsDirectModalOpen(true); }}
                                        className="font-bold"
                                        title="Direct Message"
                                    >
                                        <i className="fa-solid fa-user-plus text-xs"></i>
                                        <span>New Direct</span>
                                    </ThemedButton>
                                )
                            ) : (
                                <div className="flex items-center gap-1.5">
                                    {canCreateDirect && (
                                        <ThemedButton
                                            variant="soft"
                                            tone="accent"
                                            size="sm"
                                            onClick={() => { loadDirectoryUsers(); setIsDirectModalOpen(true); }}
                                            className="px-2.5 font-bold"
                                            title="Direct Message"
                                        >
                                            <i className="fa-solid fa-user-plus text-[10px]"></i>
                                            <span>Direct</span>
                                        </ThemedButton>
                                    )}
                                    {canCreateGroup && (
                                        <ThemedButton
                                            variant="primary"
                                            size="sm"
                                            onClick={() => { loadDirectoryUsers(); setIsGroupModalOpen(true); }}
                                            className="px-2.5 font-bold"
                                            title="Create Group"
                                        >
                                            <i className="fa-solid fa-users text-[10px]"></i>
                                            <span>Create Group</span>
                                        </ThemedButton>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Search Input */}
                    <div className="relative">
                        <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search chats, colleagues, or messages..."
                            className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 text-xs org-focus-accent focus:bg-white transition-all placeholder:text-slate-400 font-medium"
                        />
                    </div>

                    {/* Filter Pills */}
                    <div
                        role="group"
                        aria-label="Conversation filters"
                        className="flex flex-wrap items-center gap-1.5 pb-1 text-[11px] font-bold"
                    >
                        {[
                            { key: "ALL", label: "All" },
                            { key: "DIRECT", label: "Direct" },
                            { key: "GROUP", label: "Groups" },
                            { key: "BROADCAST", label: "Broadcasts" },
                            { key: "UNREAD", label: "Unread", count: unreadConversationsCount },
                            { key: "BOOKMARKS", label: "Saved", count: bookmarks.length }
                        ].map(tab => (
                            <button
                                key={tab.key}
                                type="button"
                                aria-label={tab.count > 0 ? `${tab.label} (${tab.count})` : tab.label}
                                aria-pressed={filterCategory === tab.key}
                                onClick={() => {
                                    if (tab.key === "BOOKMARKS") {
                                        setFilterCategory("BOOKMARKS");
                                        loadBookmarks();
                                    } else {
                                        handleSelectFilter(tab.key);
                                    }
                                }}
                                className={`px-2.5 py-1 rounded-lg transition-all shrink-0 cursor-pointer flex items-center gap-1.5 ${
                                    filterCategory === tab.key
                                        ? "shadow-xs"
                                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                }`}
                                style={
                                    filterCategory === tab.key
                                        ? {
                                              backgroundColor: "var(--org-rail-accent, #17365D)",
                                              color: "var(--org-rail-accent-text, #FFFFFF)",
                                          }
                                        : undefined
                                }
                            >
                                <span>{tab.label}</span>
                                {tab.count > 0 && (
                                    <span
                                        className={`px-1.5 py-0.2 rounded-full text-[9px] font-black ${
                                            filterCategory === tab.key
                                                ? "bg-white/90 org-accent-text"
                                                : "org-chat-unread-pill"
                                        }`}
                                    >
                                        {tab.count}
                                    </span>
                                )}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Conversations / Bookmarks / Search List */}
                <div className="flex-1 overflow-y-auto divide-y divide-slate-50">
                    {filterCategory === "BOOKMARKS" ? (
                        loadingBookmarks ? (
                            <div className="p-8 text-center text-slate-400 text-xs flex flex-col items-center gap-2">
                                <i className="fa-solid fa-spinner fa-spin text-lg text-[#2878C7]"></i>
                                <span>Loading saved bookmarks...</span>
                            </div>
                        ) : bookmarks.length === 0 ? (
                            <div className="p-8 text-center text-slate-400 space-y-2">
                                <div className="w-12 h-12 rounded-2xl bg-slate-50 flex items-center justify-center text-slate-300 text-xl mx-auto">
                                    <i className="fa-regular fa-bookmark"></i>
                                </div>
                                <p className="text-xs font-semibold text-slate-600">No saved bookmarks yet</p>
                                <p className="text-[11px] text-slate-400">Hover any message in chat and click the bookmark icon to save it here.</p>
                            </div>
                        ) : (
                            bookmarks.map((bm) => (
                                <div
                                    key={`bm-${bm.id}`}
                                    onClick={() => {
                                        setTargetHighlightMsgId(bm.id);
                                        setSelectedConvId(bm.conversation_id);
                                        setMobileShowThread(true);
                                    }}
                                    className="p-3.5 hover:bg-blue-50/60 cursor-pointer transition-colors space-y-1"
                                >
                                    <div className="flex items-center justify-between gap-2 text-[10px]">
                                        <span className="font-bold text-[#0056cf] truncate">
                                            {bm.conversation_title || bm.other_user_name || (bm.conversation_type === "DIRECT" ? "Direct Message" : "Channel")}
                                        </span>
                                        <span className="text-slate-400 shrink-0">
                                            {new Date(bm.created_at).toLocaleDateString()}
                                        </span>
                                    </div>
                                    <p className="text-xs text-slate-800 font-semibold truncate">
                                        {bm.sender_name}: <span className="font-normal text-slate-600">{bm.announcement_title || bm.message_text || bm.file_name}</span>
                                    </p>
                                </div>
                            ))
                        )
                    ) : loadingConversations ? (
                        <div className="p-8 text-center text-slate-400 text-xs flex flex-col items-center gap-2">
                            <i className="fa-solid fa-spinner fa-spin text-lg text-[#2878C7]"></i>
                            <span>Loading conversations...</span>
                        </div>
                    ) : filteredConversations.length === 0 && crossSearchResults.length === 0 ? (
                        <div className="p-8 text-center text-slate-400 space-y-2">
                            <div className="w-12 h-12 rounded-2xl bg-slate-50 flex items-center justify-center text-slate-300 text-xl mx-auto">
                                <i className="fa-regular fa-comments"></i>
                            </div>
                            <p className="text-xs font-semibold text-slate-600">No conversations found</p>
                            <p className="text-[11px] text-slate-400">
                                {searchQuery.trim()
                                    ? "Try a different search term or clear your search filter."
                                    : filterCategory === "GROUP"
                                    ? (canCreateGroup ? "Click Create Group above to start a group channel." : "No group channels available yet.")
                                    : filterCategory === "DIRECT"
                                    ? (canCreateDirect ? "Click New Direct above to message a colleague." : "No direct conversations available yet.")
                                    : filterCategory === "BROADCAST"
                                    ? (canCreateBroadcast ? "Click New Broadcast above to create a broadcast channel." : "No broadcast channels available yet.")
                                    : filterCategory === "UNREAD"
                                    ? "You're all caught up with no unread conversations."
                                    : canCreateDirect && canCreateGroup
                                    ? "Click Direct or Create Group above to begin chatting."
                                    : canCreateDirect
                                    ? "Click Direct above to begin chatting."
                                    : canCreateGroup
                                    ? "Click Create Group above to begin chatting."
                                    : "No conversations available yet."}
                            </p>
                        </div>
                    ) : (
                        <>
                        {filteredConversations.map(conv => {
                            const display = getConvDisplay(conv);
                            const isSelected = conv.id === selectedConvId;
                            const isBroadcast = conv.type === "BROADCAST";
                            const isGroup = conv.type === "GROUP";
                            const isDirectOnline = display.isDirect && presenceEnabled && onlineUserIds.includes(Number(conv.other_user_id));

                            return (
                                <div
                                    key={conv.id}
                                    onClick={() => {
                                        setSelectedConvId(conv.id);
                                        setMobileShowThread(true);
                                    }}
                                    className={`p-3.5 flex items-center gap-3 cursor-pointer transition-all hover:bg-slate-50 relative group/conv ${
                                        isSelected ? "org-chat-row-active" : ""
                                    }`}
                                >
                                    {/* Avatar */}
                                    <div className="relative shrink-0">
                                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm shadow-xs ${
                                            isBroadcast
                                                ? "bg-purple-100 text-purple-700 border border-purple-200"
                                                : isGroup
                                                ? "bg-emerald-100 text-emerald-700 border border-emerald-200"
                                                : "org-accent-icon-box border border-[var(--org-rail-accent-border,rgba(0,86,207,0.28))]"
                                        }`}>
                                            {isBroadcast ? (
                                                <i className="fa-solid fa-bullhorn text-sm"></i>
                                            ) : isGroup ? (
                                                <i className="fa-solid fa-users text-sm"></i>
                                            ) : (
                                                display.initial
                                            )}
                                        </div>
                                        {display.isDirect && presenceEnabled && (
                                            <span
                                                title={isDirectOnline ? "Online" : "Offline"}
                                                className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white ${
                                                    isDirectOnline ? "bg-emerald-500" : "bg-slate-300"
                                                }`}
                                            />
                                        )}
                                    </div>

                                    {/* Info */}
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center justify-between gap-1">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                                {conv.is_pinned && <i className="fa-solid fa-thumbtack text-[9px] text-amber-500 shrink-0"></i>}
                                                <span className={`text-xs font-bold truncate ${isSelected ? "text-[#17365D]" : "text-slate-800"}`}>
                                                    {display.name}
                                                </span>
                                                {conv.is_muted && <i className="fa-solid fa-bell-slash text-[9px] text-slate-400 shrink-0"></i>}
                                                {isBroadcast && (
                                                    <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-purple-100 text-purple-700 shrink-0">
                                                        Broadcast
                                                    </span>
                                                )}
                                            </div>
                                            {conv.last_message_time && (
                                                <span className="text-[10px] text-slate-400 shrink-0">
                                                    {new Date(conv.last_message_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                                                </span>
                                            )}
                                        </div>

                                        <p className="text-[11px] text-slate-500 truncate mt-0.5 font-medium">
                                            {conv.participant_status === "REMOVED" ? (
                                                <span className="text-amber-600 font-semibold">Removed (Read-only history)</span>
                                            ) : (
                                                <>
                                                    {conv.last_message_sender_name && <strong className="text-slate-700">{conv.last_message_sender_name}: </strong>}
                                                    {conv.last_message_text || (conv.last_message_type === "FILE" ? "📎 Shared attachment" : display.subtitle)}
                                                </>
                                            )}
                                        </p>
                                    </div>

                                    {/* Pin/Mute Hover Actions & Unread Badge */}
                                    <div className="flex items-center gap-1 shrink-0">
                                        <div className="hidden group-hover/conv:flex items-center gap-0.5">
                                            <button
                                                type="button"
                                                onClick={(e) => { e.stopPropagation(); handleToggleConvPreference(conv, "is_pinned"); }}
                                                className={`p-1 rounded hover:bg-slate-200 text-[10px] cursor-pointer ${conv.is_pinned ? "text-amber-600" : "text-slate-400"}`}
                                                title={conv.is_pinned ? "Unpin chat" : "Pin chat"}
                                            >
                                                <i className="fa-solid fa-thumbtack"></i>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={(e) => { e.stopPropagation(); handleToggleConvPreference(conv, "is_muted"); }}
                                                className={`p-1 rounded hover:bg-slate-200 text-[10px] cursor-pointer ${conv.is_muted ? "text-slate-700" : "text-slate-400"}`}
                                                title={conv.is_muted ? "Unmute notifications" : "Mute notifications"}
                                            >
                                                <i className={`fa-solid ${conv.is_muted ? "fa-bell-slash" : "fa-bell"}`}></i>
                                            </button>
                                        </div>

                                        {Number(conv.unread_mentions_count) > 0 && !conv.is_muted && (
                                            <span
                                                className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-extrabold"
                                                title="You were @mentioned in unread messages"
                                            >
                                                @
                                            </span>
                                        )}

                                        {conv.unread_count > 0 && !conv.is_muted && (
                                            <span className="px-1.5 py-0.5 rounded-full org-chat-unread-pill text-[10px] font-extrabold min-w-4 text-center">
                                                {conv.unread_count}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            );
                        })}

                        {searchQuery.trim().length >= 2 && (crossSearching || crossSearchResults.length > 0) && (
                            <div className="p-2 bg-slate-50/80 border-t border-slate-200 space-y-1">
                                <div className="px-2 py-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                                    <span>Messages Matching &ldquo;{searchQuery.trim()}&rdquo;</span>
                                    {crossSearching && <i className="fa-solid fa-spinner fa-spin text-[#0056cf]"></i>}
                                </div>
                                {crossSearchResults.map((hit) => (
                                    <div
                                        key={`hit-${hit.id}`}
                                        onClick={() => {
                                            setTargetHighlightMsgId(hit.id);
                                            setSelectedConvId(hit.conversation_id);
                                            setMobileShowThread(true);
                                        }}
                                        className="p-2.5 rounded-xl bg-white border border-slate-200/80 hover:border-[#2878C7] cursor-pointer transition-all space-y-0.5"
                                    >
                                        <div className="flex items-center justify-between gap-2 text-[10px]">
                                            <span className="font-bold text-[#17365D] truncate">
                                                {hit.conversation_title || hit.other_user_name || (hit.conversation_type === "DIRECT" ? "Direct Message" : "Channel")}
                                            </span>
                                            <span className="text-slate-400 shrink-0">{new Date(hit.created_at).toLocaleDateString()}</span>
                                        </div>
                                        <p className="text-[11px] text-slate-600 truncate">
                                            <strong className="text-slate-800">{hit.sender_name}:</strong> {hit.announcement_title || hit.message_text || hit.file_name}
                                        </p>
                                    </div>
                                ))}
                            </div>
                        )}
                        </>
                    )}
                </div>
            </div>

            {/* ── Center Column: Active Chat Thread ────────────────────── */}
            <div className={`${showThreadOnMobile ? "flex" : "hidden md:flex"} flex-1 flex-col bg-[#F6F8FB] min-w-0 min-h-0 overflow-hidden`}>
                {activeConv ? (
                    <>
                        {/* Chat Header */}
                        <div className="h-14 sm:h-16 px-3 sm:px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-2 shrink-0 shadow-xs min-w-0">
                            <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setMobileShowThread(false);
                                        setShowDetailsPanel(false);
                                        setShowKbPanel(false);
                                    }}
                                    className="md:hidden p-2 -ml-1 rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer shrink-0"
                                    title="Back to conversations"
                                    aria-label="Back to conversations"
                                >
                                    <i className="fa-solid fa-arrow-left text-sm"></i>
                                </button>
                                <div className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 ${
                                    activeConv.type === "BROADCAST"
                                        ? "bg-purple-100 text-purple-700 border border-purple-200"
                                        : activeConv.type === "GROUP"
                                        ? "bg-emerald-100 text-emerald-700 border border-emerald-200"
                                        : "bg-blue-100 text-[#2878C7] border border-blue-200"
                                }`}>
                                    {activeConv.type === "BROADCAST" ? (
                                        <i className="fa-solid fa-bullhorn text-sm"></i>
                                    ) : activeConv.type === "GROUP" ? (
                                        <i className="fa-solid fa-users text-sm"></i>
                                    ) : (
                                        activeDisplay.initial
                                    )}
                                </div>

                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <h3 className="text-sm font-bold text-slate-900 truncate min-w-0">
                                            {activeDisplay.name}
                                        </h3>
                                        {activeConv.is_admin_only && (
                                            <span
                                                title="Admin-Only Posting"
                                                className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-50 text-amber-700 border border-amber-200 shrink-0 whitespace-nowrap"
                                            >
                                                <i className="fa-solid fa-lock text-[9px] shrink-0"></i>
                                                <span className="hidden sm:inline">Admin-Only Posting</span>
                                            </span>
                                        )}
                                    </div>
                                    <span className="text-[11px] text-slate-400 block truncate">
                                        {typingUser && myChatPermissions?.typing_indicators_enabled !== false ? (
                                            <span className="text-[#2878C7] font-semibold flex items-center gap-1">
                                                <i className="fa-solid fa-ellipsis fa-fade"></i> {typingUser} is typing...
                                            </span>
                                        ) : activeDisplay.isDirect && presenceEnabled ? (
                                            <span className="flex items-center gap-1.5">
                                                <span className={`w-1.5 h-1.5 rounded-full ${onlineUserIds.includes(Number(activeConv.other_user_id)) ? "bg-emerald-500" : "bg-slate-300"}`}></span>
                                                <span>{onlineUserIds.includes(Number(activeConv.other_user_id)) ? "Online" : "Offline"} • {activeDisplay.subtitle}</span>
                                            </span>
                                        ) : (
                                            activeDisplay.subtitle
                                        )}
                                    </span>
                                </div>
                            </div>

                            {/* Header Actions */}
                            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                                {pinnedMessages.length > 0 && (
                                    <button
                                        onClick={() => setShowPinnedStrip(!showPinnedStrip)}
                                        className={`px-2 py-1.5 sm:px-2.5 sm:py-2 rounded-xl border transition-colors cursor-pointer flex items-center gap-1.5 text-xs font-bold ${
                                            showPinnedStrip ? "bg-amber-50 text-amber-700 border-amber-200" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                                        }`}
                                        title="Pinned Messages"
                                    >
                                        <i className="fa-solid fa-thumbtack text-xs text-amber-500"></i>
                                        <span className="hidden sm:inline">{pinnedMessages.length} Pinned</span>
                                    </button>
                                )}
                                <button
                                    onClick={() => {
                                        setShowSearchInChat(!showSearchInChat);
                                        if (showSearchInChat) setChatMessageSearch("");
                                    }}
                                    className={`p-1.5 sm:p-2 rounded-xl border transition-colors cursor-pointer ${
                                        showSearchInChat ? "org-accent-badge" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                                    }`}
                                    title="Search Messages"
                                >
                                    <i className="fa-solid fa-magnifying-glass text-sm"></i>
                                </button>
                                {canUseKnowledgeBase && (
                                    <ThemedButton
                                        variant={showKbPanel ? "primary" : "secondary"}
                                        size="sm"
                                        onClick={() => {
                                            setShowKbPanel(prev => !prev);
                                            if (!showKbPanel) setShowDetailsPanel(false);
                                        }}
                                        className="px-2 sm:px-2.5 sm:py-2 font-bold"
                                        title="Search & Suggest Knowledge Base Articles"
                                    >
                                        <i className="fa-solid fa-book-open text-xs"></i>
                                        <span className="hidden md:inline">Knowledge</span>
                                    </ThemedButton>
                                )}
                                <button
                                    onClick={() => {
                                        setShowDetailsPanel(!showDetailsPanel);
                                        if (!showDetailsPanel) setShowKbPanel(false);
                                    }}
                                    className={`p-1.5 sm:p-2 rounded-xl border transition-colors cursor-pointer ${
                                        showDetailsPanel ? "org-accent-badge" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                                    }`}
                                    title="Channel Info, Members & Files"
                                >
                                    <i className="fa-solid fa-circle-info text-sm"></i>
                                </button>
                            </div>
                        </div>

                        {/* Pinned Messages Strip */}
                        {showPinnedStrip && pinnedMessages.length > 0 && (
                            <div className="bg-amber-50/90 border-b border-amber-200 px-3 sm:px-6 py-2.5 space-y-1.5 max-h-32 overflow-y-auto shrink-0">
                                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-amber-800">
                                    <span>Pinned Messages ({pinnedMessages.length})</span>
                                    <button onClick={() => setShowPinnedStrip(false)} className="text-amber-600 hover:text-amber-900 cursor-pointer">
                                        Hide
                                    </button>
                                </div>
                                {pinnedMessages.map(pm => (
                                    <button
                                        key={pm.id}
                                        type="button"
                                        onClick={() => scrollToMessage(pm.id)}
                                        className="w-full text-left px-2.5 py-1.5 rounded-lg bg-white/80 hover:bg-white border border-amber-200/70 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer"
                                    >
                                        <span className="truncate text-slate-700">
                                            <strong className="text-amber-900 mr-1.5">{pm.sender_name}:</strong>
                                            {pm.announcement_title ? `[${pm.announcement_title}] ` : ""}{pm.message_text || pm.file_name}
                                        </span>
                                        <span className="text-[10px] text-[#2878C7] font-bold shrink-0">Jump</span>
                                    </button>
                                ))}
                            </div>
                        )}

                        {/* In-Chat Message Search Bar */}
                        {showSearchInChat && (
                            <div className="bg-white border-b border-slate-200 px-3 sm:px-6 py-2.5 flex items-center gap-2 sm:gap-3 shrink-0">
                                <i className="fa-solid fa-magnifying-glass text-slate-400 text-xs"></i>
                                <input
                                    type="text"
                                    value={chatMessageSearch}
                                    onChange={(e) => setChatMessageSearch(e.target.value)}
                                    placeholder="Filter messages in this conversation by keyword..."
                                    className="flex-1 text-xs outline-none bg-transparent text-slate-700 placeholder:text-slate-400 font-medium"
                                    autoFocus
                                />
                                {chatMessageSearch && (
                                    <span className="text-[11px] font-bold text-[#2878C7] bg-blue-50 px-2 py-0.5 rounded-full border border-blue-100">
                                        {messages.filter(m => (m.message_text || "").toLowerCase().includes(chatMessageSearch.toLowerCase()) || (m.file_name || "").toLowerCase().includes(chatMessageSearch.toLowerCase())).length} found
                                    </span>
                                )}
                                <button
                                    onClick={() => { setShowSearchInChat(false); setChatMessageSearch(""); }}
                                    className="text-slate-400 hover:text-slate-600 text-xs p-1 cursor-pointer"
                                    title="Close Search"
                                >
                                    <i className="fa-solid fa-xmark"></i>
                                </button>
                            </div>
                        )}

                        {/* Broadcast Notice Banner */}
                        {activeConv.is_admin_only && (
                            <div className="bg-amber-50/80 border-b border-amber-200/80 px-3 sm:px-4 py-2 flex items-center justify-between gap-2 text-xs text-amber-900 shrink-0">
                                <div className="flex items-center gap-2 font-medium min-w-0">
                                    <i className="fa-solid fa-bullhorn text-amber-600 shrink-0"></i>
                                    <span className="truncate sm:whitespace-normal">
                                        {activeConv.type === "BROADCAST"
                                            ? "Official Broadcast Channel: Only administrators can post announcements."
                                            : "Admin-Only Mode Enabled: Only group admins can send messages."}
                                    </span>
                                </div>
                                <span className="hidden sm:inline text-[10px] font-bold text-amber-700 uppercase tracking-wider shrink-0">
                                    Protected Channel
                                </span>
                            </div>
                        )}

                        {/* Watermarked Messages Viewport Wrapper (Watermark strictly ONLY in chat canvas) */}
                        <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden bg-[#F6F8FB]">
                            <DiagonalWatermarkOverlay
                                enabled={watermarkEnabled}
                                {...watermarkProps}
                            />

                            {/* Messages Timeline */}
                            <div
                                ref={messagesContainerRef}
                                className="relative z-[2] flex-1 overflow-y-auto p-3 sm:p-6 space-y-3 sm:space-y-4"
                            >
                                {loadingMessages ? (
                                    <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400">
                                        <i className="fa-solid fa-spinner fa-spin text-xl text-[#2878C7]"></i>
                                        <span className="text-xs font-semibold">Loading messages...</span>
                                    </div>
                                ) : messages.length === 0 ? (
                                    <div className="py-16 text-center text-slate-400 flex flex-col items-center justify-center gap-2">
                                        <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-[#2878C7] text-xl shadow-xs">
                                            <i className="fa-regular fa-paper-plane"></i>
                                        </div>
                                        <p className="text-sm font-bold text-slate-700">No messages in this conversation yet</p>
                                        
                                    </div>
                                ) : (
                                    (() => {
                                        const visibleMessages = chatMessageSearch
                                            ? messages.filter(m => (m.message_text || "").toLowerCase().includes(chatMessageSearch.toLowerCase()) || (m.file_name || "").toLowerCase().includes(chatMessageSearch.toLowerCase()))
                                            : messages;

                                        return visibleMessages.map((msg, idx) => {
                                            const isMine = msg.sender_id === user.id;
                                            const reactions = typeof msg.reactions === "string" ? JSON.parse(msg.reactions || "{}") : (msg.reactions || {});
                                            const isExpiredAnnouncement = Boolean(msg.announcement_expiry && new Date(msg.announcement_expiry).getTime() < Date.now());
                                            const isReadByRecipient = isMine && readReceiptsEnabled && (Number(activeConv.max_other_read_message_id || activeConv.other_last_read_message_id || 0) >= Number(msg.id));
                                            const currentDateKey = getChatDateKey(msg.created_at);
                                            const prevDateKey = idx > 0 ? getChatDateKey(visibleMessages[idx - 1].created_at) : "";
                                            const showDateDivider = Boolean(currentDateKey) && (idx === 0 || currentDateKey !== prevDateKey);
                                            const dateLabel = showDateDivider ? formatChatDateSeparator(msg.created_at) : "";

                                            return (
                                                <React.Fragment key={msg.id}>
                                                    {showDateDivider && dateLabel && (
                                                        <div className="flex items-center justify-center my-3" role="separator" aria-label={dateLabel}>
                                                            <span className="px-3 py-1 rounded-full bg-white/95 border border-slate-200/90 text-[11px] font-bold text-slate-500 shadow-2xs">
                                                                {dateLabel}
                                                            </span>
                                                        </div>
                                                    )}
                                                    <div
                                                        ref={(el) => { if (el) msgRefs.current[msg.id] = el; }}
                                                        className={`flex items-end gap-2.5 group/msg transition-all ${isMine ? "justify-end" : "justify-start"}`}
                                                    >
                                                {!isMine && (
                                                    <div className="w-8 h-8 rounded-xl bg-white border border-slate-200 text-slate-700 flex items-center justify-center font-bold text-xs shrink-0 shadow-xs mb-1">
                                                        {msg.sender_name ? msg.sender_name.charAt(0).toUpperCase() : "U"}
                                                    </div>
                                                )}

                                                <div className={`max-w-[85%] sm:max-w-[70%] lg:max-w-[65%] space-y-1 ${isMine ? "items-end" : "items-start"}`}>
                                                    {!isMine && activeConv.type !== "DIRECT" && (
                                                        <div className="flex items-center gap-1.5 px-1">
                                                            <span className="text-[11px] font-bold text-slate-700">{msg.sender_name}</span>
                                                            {msg.sender_department && (
                                                                <span className="text-[10px] text-slate-400">({msg.sender_department})</span>
                                                            )}
                                                        </div>
                                                    )}

                                                    {/* Message Bubble */}
                                                    <div
                                                        className={`p-3.5 rounded-2xl shadow-xs relative text-xs sm:text-sm leading-relaxed ${
                                                            isMine
                                                                ? "org-chat-bubble-mine rounded-br-xs"
                                                                : "bg-white/95 text-slate-800 border border-slate-200/90 rounded-bl-xs"
                                                        }`}
                                                    >
                                                        {(() => {
                                                            let meta = msg.metadata;
                                                            if (typeof meta === "string") {
                                                                try { meta = JSON.parse(meta); } catch (_) { meta = null; }
                                                            }
                                                            if (!meta?.forwarded) return null;
                                                            return (
                                                                <div className={`mb-1.5 flex items-center gap-1 text-[10px] font-semibold italic ${isMine ? "text-sky-100" : "text-slate-400"}`}>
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
                                                                onClick={() => scrollToMessage(msg.parent_message_id)}
                                                                className={`mb-2 p-2 rounded-xl border-l-4 text-xs cursor-pointer transition-colors ${
                                                                    isMine
                                                                        ? "bg-white/15 border-white/70 text-white hover:bg-white/20"
                                                                        : "bg-slate-50 org-chat-quote-border text-slate-700 hover:bg-slate-100"
                                                                }`}
                                                            >
                                                                <div className="font-bold text-[10px] opacity-90 flex items-center gap-1">
                                                                    <i className="fa-solid fa-reply text-[9px]"></i>
                                                                    <span>{msg.parent_sender_name || "Colleague"}</span>
                                                                </div>
                                                                <p className="truncate text-[11px] opacity-85 mt-0.5">
                                                                    {msg.parent_is_deleted
                                                                        ? "Original message was deleted"
                                                                        : (msg.parent_message_text || (msg.parent_file_name ? `📎 ${msg.parent_file_name}` : "Message"))}
                                                                </p>
                                                            </div>
                                                        )}

                                                        {/* File Attachment Card */}
                                                        {msg.file_url && (
                                                            <div className="mb-2">
                                                                {isImageFile(msg.file_name, msg.file_mime) ? (
                                                                    <ProtectedChatMedia
                                                                        messageId={msg.id}
                                                                        fileUrl={msg.file_url}
                                                                        fileName={msg.file_name}
                                                                        fileMime={msg.file_mime}
                                                                        isImage={true}
                                                                        isAudio={false}
                                                                        canDownload={canDownloadFiles}
                                                                        fallbackUrl={getFullFileUrl(msg.file_url)}
                                                                        onOpenPreview={() => handleOpenFilePreview(msg)}
                                                                    />
                                                                ) : isAudioFile(msg.file_name, msg.file_mime) ? (
                                                                    <ProtectedChatMedia
                                                                        messageId={msg.id}
                                                                        fileUrl={msg.file_url}
                                                                        fileName={msg.file_name}
                                                                        fileMime={msg.file_mime}
                                                                        isImage={false}
                                                                        isAudio={true}
                                                                        canDownload={canDownloadFiles}
                                                                        fallbackUrl={getFullFileUrl(msg.file_url)}
                                                                        onOpenPreview={() => handleOpenFilePreview(msg)}
                                                                    />
                                                                ) : (
                                                                    <div
                                                                        onClick={() => handleOpenFilePreview(msg)}
                                                                        className={`p-2.5 rounded-xl border flex items-center justify-between gap-3 cursor-pointer transition-all ${
                                                                            isMine
                                                                                ? "bg-white/10 border-white/20 text-white hover:bg-white/20"
                                                                                : "bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100"
                                                                        }`}
                                                                    >
                                                                        <div className="flex items-center gap-2.5 min-w-0">
                                                                            <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center text-sm shrink-0">
                                                                                <i className={getFileIcon(msg.file_name)}></i>
                                                                            </div>
                                                                            <div className="min-w-0">
                                                                                <span className="font-bold truncate block text-xs">
                                                                                    {msg.file_name || "Attachment"}
                                                                                </span>
                                                                                {msg.file_size && (
                                                                                    <span className="text-[10px] opacity-75">
                                                                                        {(msg.file_size / 1024).toFixed(1)} KB
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        </div>

                                                                        <span className={`text-[10px] font-bold px-2 py-1 rounded-md shrink-0 flex items-center gap-1 ${
                                                                            isMine ? "bg-white/20 text-white" : "bg-blue-50 text-[#0056cf]"
                                                                        }`}>
                                                                            <i className="fa-solid fa-eye text-[9px]"></i> View
                                                                        </span>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}

                                                        {/* Permission-Aware Knowledge Base Article Card */}
                                                        {msg.kb_card && !msg.is_deleted && (
                                                            <div className="mb-2">
                                                                {msg.kb_card.restricted ? (
                                                                    <div className="p-3 rounded-xl border border-amber-300/80 bg-amber-50 text-amber-900 text-xs flex items-center gap-2.5">
                                                                        <i className="fa-solid fa-lock text-amber-600 shrink-0"></i>
                                                                        <div>
                                                                            <p className="font-bold">Restricted Knowledge Article</p>
                                                                            <p className="text-[11px] opacity-80">You do not have permission to view this article.</p>
                                                                        </div>
                                                                    </div>
                                                                ) : (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => navigate(`/knowledge/articles/${msg.kb_card.id}`)}
                                                                        className="w-full text-left p-3 rounded-xl border border-[#E2E8F0] bg-white text-[#17212F] hover:border-[#2878C7] transition-all space-y-1.5 cursor-pointer shadow-2xs"
                                                                    >
                                                                        <div className="flex items-center justify-between gap-2">
                                                                            <span className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[#2878C7]">
                                                                                <i className="fa-solid fa-book-open"></i>
                                                                                {msg.kb_card.article_type === "faq" ? "FAQ" : "Knowledge Article"} • {msg.kb_card.category_name || "General"}
                                                                            </span>
                                                                            <i className="fa-solid fa-arrow-up-right-from-square text-[10px] text-slate-400"></i>
                                                                        </div>
                                                                        <p className="text-xs font-bold text-[#17365D] line-clamp-2">{msg.kb_card.title}</p>
                                                                        {msg.kb_card.summary && (
                                                                            <p className="text-[11px] text-[#5B6573] line-clamp-2">{msg.kb_card.summary}</p>
                                                                        )}
                                                                    </button>
                                                                )}
                                                            </div>
                                                        )}

                                                        {/* Announcement Banner */}
                                                        {Boolean(msg.is_announcement) && Boolean(msg.announcement_title) && (
                                                            <div className={`mb-2 pb-2 border-b space-y-1.5 text-xs ${isMine ? "border-white/25" : "border-amber-200/70"}`}>
                                                                <div className="flex items-center justify-between gap-2">
                                                                    <div className={`flex items-center gap-1.5 font-bold ${isMine ? "text-amber-100" : "text-amber-900"}`}>
                                                                        <i className="fa-solid fa-bullhorn text-amber-400 text-[11px]"></i>
                                                                        <span>{msg.announcement_title}</span>
                                                                        {renderPriorityBadge(msg.announcement_priority)}
                                                                    </div>
                                                                    {isExpiredAnnouncement && (
                                                                        <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[9px] font-bold">Expired</span>
                                                                    )}
                                                                </div>
                                                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                                                    <div className="flex items-center gap-1.5">
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleAcknowledge(msg)}
                                                                            className={`px-2 py-0.5 rounded-md font-bold text-[10px] transition-colors cursor-pointer flex items-center gap-1 ${
                                                                                msg.acknowledged_by_me
                                                                                    ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                                                                                    : "bg-amber-100 hover:bg-amber-200 text-amber-900"
                                                                            }`}
                                                                            title="Acknowledge announcement"
                                                                        >
                                                                            <span>{msg.acknowledged_by_me ? "✓ Acknowledged" : "✓ Acknowledge"}</span>
                                                                            {msg.ack_count > 0 && <span>({msg.ack_count})</span>}
                                                                        </button>
                                                                        {(isAdmin || activeConv.user_role === "ADMIN") && msg.ack_count > 0 && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => handleOpenAckAudit(msg)}
                                                                                className={`text-[10px] underline cursor-pointer ${isMine ? "text-white/80 hover:text-white" : "text-slate-500 hover:text-slate-700"}`}
                                                                            >
                                                                                View Audit
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                    {msg.announcement_expiry && (
                                                                        <span className={`text-[10px] ${isMine ? "text-white/75" : "text-slate-400"}`}>
                                                                            Expires {new Date(msg.announcement_expiry).toLocaleDateString()}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        )}

                                                        {/* Message Text */}
                                                        {msg.message_text && (
                                                            <p className={`whitespace-pre-wrap select-text ${msg.is_deleted ? "italic opacity-70" : ""}`}>
                                                                {msg.is_deleted ? msg.message_text : renderMessageContent(msg.message_text, isMine)}
                                                                {msg.is_edited && !msg.is_deleted && (
                                                                    <span className="ml-1.5 text-[9px] opacity-75">(edited)</span>
                                                                )}
                                                            </p>
                                                        )}

                                                        {/* Timestamp & Read Status */}
                                                        <div className={`flex items-center justify-end gap-1.5 mt-1 text-[10px] ${isMine ? "text-white/80" : "text-slate-400"}`}>
                                                            {msg.is_pinned && <i className="fa-solid fa-thumbtack text-[9px] text-amber-400"></i>}
                                                            <span>{new Date(msg.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                                                            {isMine && readReceiptsEnabled && (
                                                                <i
                                                                    title={isReadByRecipient ? "Read" : "Delivered"}
                                                                    className={`fa-solid ${isReadByRecipient ? "fa-check-double text-sky-200" : "fa-check text-white/70"} text-[9px]`}
                                                                />
                                                            )}
                                                        </div>
                                                    </div>

                                                    {/* Reaction Pill List */}
                                                    {Object.keys(reactions).length > 0 && (
                                                        <div className="flex items-center gap-1 flex-wrap pt-0.5">
                                                            {Object.entries(reactions).map(([emoji, userIds]) => (
                                                                <button
                                                                    key={emoji}
                                                                    onClick={() => handleReaction(msg.id, emoji)}
                                                                    className={`px-2 py-0.5 rounded-full text-xs border flex items-center gap-1 transition-all cursor-pointer ${
                                                                        userIds.includes(user.id)
                                                                            ? "bg-blue-50 border-blue-200 text-[#2878C7]"
                                                                            : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                                                                    }`}
                                                                >
                                                                    <span>{emoji}</span>
                                                                    <span className="text-[10px] font-bold">{userIds.length}</span>
                                                                </button>
                                                            ))}
                                                        </div>
                                                    )}

                                                    {/* Hover Quick Actions */}
                                                    {!msg.is_deleted && !isRemovedParticipant && (
                                                        <div className="flex flex-wrap items-center gap-1.5 opacity-85 sm:opacity-0 sm:group-hover/msg:opacity-100 transition-opacity text-slate-400 text-xs px-1">
                                                            {canSendMessages && (
                                                                <>
                                                                    {["👍", "❤️", "👏", "🎉"].map(em => (
                                                                        <button
                                                                            key={em}
                                                                            onClick={() => handleReaction(msg.id, em)}
                                                                            className="hover:scale-125 transition-transform cursor-pointer"
                                                                        >
                                                                            {em}
                                                                        </button>
                                                                    ))}

                                                                    <span className="text-slate-200">|</span>

                                                                    {!isLockedFromPosting && !isBlockedDirect && !isBlockedByDepartmentPolicy && (
                                                                        <button
                                                                            onClick={() => {
                                                                                setEditingMsg(null);
                                                                                setReplyingToMsg(msg);
                                                                                setTimeout(() => textareaRef.current?.focus(), 0);
                                                                            }}
                                                                            className="hover:text-[#2878C7] transition-colors cursor-pointer"
                                                                            title="Reply in thread"
                                                                        >
                                                                            <i className="fa-solid fa-reply text-[10px]"></i>
                                                                        </button>
                                                                    )}

                                                                    {!(msg.file_url && !canSendFiles) && (
                                                                        <button
                                                                            onClick={() => setForwardingMsg(msg)}
                                                                            className="hover:text-[#2878C7] transition-colors cursor-pointer"
                                                                            title="Forward message"
                                                                        >
                                                                            <i className="fa-solid fa-share text-[10px]"></i>
                                                                        </button>
                                                                    )}

                                                                    <button
                                                                        onClick={() => handleTogglePinMessage(msg)}
                                                                        className="hover:text-amber-500 transition-colors cursor-pointer"
                                                                        title={msg.is_pinned ? "Unpin message" : "Pin message"}
                                                                    >
                                                                        <i className={`fa-solid fa-thumbtack ${msg.is_pinned ? "text-amber-500" : ""}`}></i>
                                                                    </button>
                                                                </>
                                                            )}

                                                            <button
                                                                onClick={() => handleToggleBookmark(msg)}
                                                                className="hover:text-[#2878C7] transition-colors cursor-pointer"
                                                                title={msg.bookmarked_by_me ? "Remove bookmark" : "Bookmark message"}
                                                            >
                                                                <i className={`${msg.bookmarked_by_me ? "fa-solid text-[#2878C7]" : "fa-regular"} fa-bookmark text-[10px]`}></i>
                                                            </button>

                                                            <button
                                                                onClick={() => handleOpenConvertToTask(msg)}
                                                                className="hover:text-emerald-600 transition-colors cursor-pointer"
                                                                title="Convert message to Task"
                                                            >
                                                                <i className="fa-solid fa-list-check text-[10px]"></i>
                                                            </button>

                                                            {canSendMessages && isMine && myChatPermissions?.allow_message_editing !== false && !myChatPermissions?.legal_hold_enabled && (
                                                                <button
                                                                    onClick={() => handleEditMessage(msg)}
                                                                    className="hover:text-blue-500 transition-colors cursor-pointer"
                                                                    title="Edit message"
                                                                >
                                                                    <i className="fa-solid fa-pencil text-[10px]"></i>
                                                                </button>
                                                            )}

                                                            {canSendMessages && (isMine || isAdmin) && (myChatPermissions?.allow_message_deletion !== false || isAdmin) && (!myChatPermissions?.legal_hold_enabled || isAdmin) && (
                                                                <button
                                                                    onClick={() => handleDeleteMessage(msg)}
                                                                    className="hover:text-red-500 transition-colors cursor-pointer"
                                                                    title="Delete message"
                                                                >
                                                                    <i className="fa-solid fa-trash-can text-[10px]"></i>
                                                                </button>
                                                            )}

                                                            {!isMine && (
                                                                <button
                                                                    onClick={() => handleReportMessage(msg)}
                                                                    className="hover:text-amber-600 transition-colors cursor-pointer"
                                                                    title="Report message"
                                                                >
                                                                    <i className="fa-solid fa-flag text-[10px]"></i>
                                                                </button>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                                </React.Fragment>
                                        );
                                    });
                                    })()
                                )}
                            </div>
                        </div>

                        {/* Composer / Input Area */}
                        <div className="p-3 sm:p-4 bg-white border-t border-slate-200 shrink-0 min-w-0">
                            {isRemovedParticipant ? (
                                <div className="p-3 bg-amber-50 rounded-xl border border-amber-200/80 text-center text-xs text-amber-800 font-semibold flex items-center justify-center gap-2">
                                    <i className="fa-solid fa-user-slash text-amber-600"></i>
                                    <span>You were removed from this channel. Only historic messages prior to removal are visible.</span>
                                </div>
                            ) : isReadOnlyByPermission ? (
                                <div className="p-3 bg-rose-50/80 rounded-xl border border-rose-200/80 text-center text-xs text-rose-800 font-semibold flex items-center justify-center gap-2">
                                    <i className="fa-solid fa-comment-slash text-rose-600"></i>
                                    <span>Read-Only Mode: Messaging is disabled for your role or account by administrator policy.</span>
                                </div>
                            ) : isLockedFromPosting ? (
                                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 text-center text-xs text-slate-500 font-semibold flex items-center justify-center gap-2">
                                    <i className="fa-solid fa-lock text-slate-400"></i>
                                    <span>Only administrators can send messages in this channel.</span>
                                </div>
                            ) : isBlockedDirect ? (
                                <div className="p-3 bg-amber-50 rounded-xl border border-amber-200/80 text-center text-xs text-amber-800 font-semibold flex items-center justify-center gap-2">
                                    <i className="fa-solid fa-ban text-amber-600"></i>
                                    <span>Direct 1-on-1 messaging is disabled for your account by workspace policy.</span>
                                </div>
                            ) : isBlockedByDepartmentPolicy ? (
                                <div className="p-3 bg-amber-50 rounded-xl border border-amber-200/80 text-center text-xs text-amber-800 font-semibold flex items-center justify-center gap-2">
                                    <i className="fa-solid fa-shield-halved text-amber-600"></i>
                                    <span>Department Policy: Direct messaging is restricted for this colleague.</span>
                                </div>
                            ) : (
                                <form onSubmit={handleSendMessage} className="space-y-2 min-w-0">
                                    {/* Editing Message Banner */}
                                    {editingMsg && (
                                        <div className="px-3 py-2 bg-amber-50/80 rounded-xl border border-amber-200 flex items-center justify-between gap-2 text-xs">
                                            <div className="min-w-0 flex items-center gap-2">
                                                <i className="fa-solid fa-pencil text-amber-600"></i>
                                                <div className="min-w-0">
                                                    <span className="font-bold text-amber-900 block text-[11px]">
                                                        Editing message (press Esc to cancel)
                                                    </span>
                                                    <span className="text-amber-700 truncate block max-w-md text-[11px]">
                                                        {editingMsg.message_text}
                                                    </span>
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setEditingMsg(null);
                                                    setMessageText("");
                                                    if (textareaRef.current) {
                                                        textareaRef.current.innerHTML = "";
                                                        textareaRef.current.style.height = "42px";
                                                    }
                                                }}
                                                className="text-amber-600 hover:text-amber-900 p-1 cursor-pointer"
                                                title="Cancel editing"
                                            >
                                                <i className="fa-solid fa-xmark"></i>
                                            </button>
                                        </div>
                                    )}
                                    {/* Replying To Preview Bar */}
                                    {replyingToMsg && (
                                        <div className="px-3 py-2 bg-blue-50/70 rounded-xl border border-blue-200 flex items-center justify-between gap-2 text-xs">
                                            <div className="min-w-0 flex items-center gap-2">
                                                <i className="fa-solid fa-reply text-[#2878C7]"></i>
                                                <div className="min-w-0">
                                                    <span className="font-bold text-[#17365D] block text-[11px]">
                                                        Replying to {replyingToMsg.sender_name || "Colleague"}
                                                    </span>
                                                    <span className="text-slate-500 truncate block max-w-md text-[11px]">
                                                        {replyingToMsg.message_text || (replyingToMsg.file_name ? `📎 ${replyingToMsg.file_name}` : "Message")}
                                                    </span>
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setReplyingToMsg(null)}
                                                className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                                            >
                                                <i className="fa-solid fa-xmark"></i>
                                            </button>
                                        </div>
                                    )}

                                    {/* Official Announcement Composer */}
                                    {isAnnouncementMode && (
                                        <div className="p-3 bg-amber-50/70 rounded-xl border border-amber-200/80 space-y-2">
                                            <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                                                <span className="flex items-center gap-1.5">
                                                    <i className="fa-solid fa-bullhorn text-amber-600"></i>
                                                    Official Announcement Composer
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setIsAnnouncementMode(false);
                                                        setAnnouncementTitle("");
                                                        setAnnouncementPublishAt("");
                                                        setAnnouncementExpiry("");
                                                    }}
                                                    className="text-amber-600 hover:text-amber-800 text-[10px] cursor-pointer"
                                                >
                                                    Cancel
                                                </button>
                                            </div>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                                                <input
                                                    type="text"
                                                    value={announcementTitle}
                                                    onChange={(e) => setAnnouncementTitle(e.target.value)}
                                                    placeholder="Headline / Title (required)..."
                                                    className="w-full px-3 py-1.5 rounded-lg border border-amber-200 bg-white text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500"
                                                />
                                                <select
                                                    value={announcementPriority}
                                                    onChange={(e) => setAnnouncementPriority(e.target.value)}
                                                    className="w-full px-2.5 py-1.5 rounded-lg border border-amber-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500"
                                                >
                                                    <option value="COMPANY_UPDATE">Priority: Company Update</option>
                                                    <option value="URGENT">Priority: Urgent</option>
                                                    <option value="POLICY_CHANGE">Priority: Policy Change</option>
                                                    <option value="NORMAL">Priority: Normal</option>
                                                </select>
                                                <div className="flex items-center gap-1">
                                                    <span className="text-[10px] font-bold text-amber-800 shrink-0">Publish:</span>
                                                    <input
                                                        type="datetime-local"
                                                        value={announcementPublishAt}
                                                        onChange={(e) => setAnnouncementPublishAt(e.target.value)}
                                                        className="w-full px-2 py-1 rounded-lg border border-amber-200 bg-white text-[11px] text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500"
                                                        title="Optional scheduled publish time"
                                                    />
                                                </div>
                                                <div className="flex items-center gap-1">
                                                    <span className="text-[10px] font-bold text-amber-800 shrink-0">Expiry:</span>
                                                    <input
                                                        type="date"
                                                        value={announcementExpiry}
                                                        onChange={(e) => setAnnouncementExpiry(e.target.value)}
                                                        className="w-full px-2 py-1 rounded-lg border border-amber-200 bg-white text-[11px] text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500"
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {/* Selected File Badge */}
                                    {selectedFile && (
                                        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-[#2878C7] font-semibold">
                                            <i className="fa-solid fa-paperclip"></i>
                                            <span className="truncate max-w-xs">{selectedFile.name}</span>
                                            <button
                                                type="button"
                                                onClick={() => { setSelectedFile(null); if (fileInputRef.current) fileInputRef.current.value = ""; }}
                                                className="text-slate-400 hover:text-red-500 cursor-pointer"
                                            >
                                                <i className="fa-solid fa-xmark"></i>
                                            </button>
                                        </div>
                                    )}

                                    {/* Compact Formatting & Composer Action Bar */}
                                    <div className="relative flex flex-wrap items-center justify-between gap-1.5 px-0.5 min-w-0">
                                        {linkPopover.open && (
                                            <div className="absolute bottom-full mb-2 left-0 z-50 bg-white border border-slate-200 rounded-xl shadow-xl p-3 w-[calc(100vw-2rem)] max-w-80 sm:w-80 space-y-2">
                                                <div className="flex items-center justify-between">
                                                    <span className="text-[11px] font-bold text-slate-800">Insert Formatted Link</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => setLinkPopover({ open: false, label: "", url: "https://" })}
                                                        className="text-slate-400 hover:text-slate-600 text-xs cursor-pointer"
                                                    >
                                                        <i className="fa-solid fa-xmark"></i>
                                                    </button>
                                                </div>
                                                <input
                                                    type="text"
                                                    value={linkPopover.label}
                                                    onChange={(e) => setLinkPopover(prev => ({ ...prev, label: e.target.value }))}
                                                    placeholder="Display text (optional)"
                                                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#2878C7]"
                                                />
                                                <input
                                                    type="url"
                                                    value={linkPopover.url}
                                                    onChange={(e) => setLinkPopover(prev => ({ ...prev, url: e.target.value }))}
                                                    onKeyDown={(e) => {
                                                        if (e.key === "Enter") {
                                                            e.preventDefault();
                                                            handleInsertRichLink();
                                                        }
                                                    }}
                                                    placeholder="https://example.com"
                                                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#2878C7]"
                                                />
                                                <div className="flex justify-end gap-1.5 pt-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => setLinkPopover({ open: false, label: "", url: "https://" })}
                                                        className="px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                                                    >
                                                        Cancel
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={handleInsertRichLink}
                                                        className="px-3 py-1 text-[11px] font-bold bg-[#2878C7] text-white rounded-lg hover:bg-[#1e63a8] cursor-pointer"
                                                    >
                                                        Insert
                                                    </button>
                                                </div>
                                            </div>
                                        )}

                                        <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                                            <button
                                                type="button"
                                                onMouseDown={(e) => e.preventDefault()}
                                                onClick={() => applyRichFormat("bold")}
                                                className={`px-2 py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                                                    activeFormats.bold ? "bg-blue-100 text-[#0056cf]" : "hover:bg-slate-100"
                                                }`}
                                                title="Bold (Ctrl+B)"
                                            >
                                                B
                                            </button>
                                            <button
                                                type="button"
                                                onMouseDown={(e) => e.preventDefault()}
                                                onClick={() => applyRichFormat("italic")}
                                                className={`px-2 py-1 rounded-lg italic font-serif transition-colors cursor-pointer ${
                                                    activeFormats.italic ? "bg-blue-100 text-[#0056cf]" : "hover:bg-slate-100"
                                                }`}
                                                title="Italic (Ctrl+I)"
                                            >
                                                I
                                            </button>
                                            <button
                                                type="button"
                                                onMouseDown={(e) => e.preventDefault()}
                                                onClick={() => applyRichFormat("code")}
                                                className={`px-2 py-1 rounded-lg font-mono transition-colors cursor-pointer ${
                                                    activeFormats.code ? "bg-blue-100 text-[#0056cf]" : "hover:bg-slate-100"
                                                }`}
                                                title="Inline Code"
                                            >
                                                &lt;/&gt;
                                            </button>
                                            <button
                                                type="button"
                                                onMouseDown={(e) => e.preventDefault()}
                                                onClick={() => applyRichFormat("link")}
                                                className="px-2 py-1 rounded-lg hover:bg-slate-100 cursor-pointer"
                                                title="Insert Link"
                                            >
                                                <i className="fa-solid fa-link text-[10px]"></i>
                                            </button>

                                            <span className="h-3.5 w-px bg-slate-200 mx-0.5" aria-hidden="true"></span>

                                            <input
                                                type="file"
                                                ref={fileInputRef}
                                                onChange={(e) => setSelectedFile(e.target.files[0] || null)}
                                                className="hidden"
                                            />

                                            {canSendFiles && (
                                                <button
                                                    type="button"
                                                    onClick={() => fileInputRef.current?.click()}
                                                    className="p-1.5 rounded-lg text-slate-400 hover:text-[#2878C7] hover:bg-blue-50 transition-colors cursor-pointer"
                                                    title="Attach File / Document"
                                                >
                                                    <i className="fa-solid fa-paperclip text-xs"></i>
                                                </button>
                                            )}

                                            {canSendFiles && (
                                                <button
                                                    type="button"
                                                    onClick={isRecordingAudio ? handleStopVoiceRecording : handleStartVoiceRecording}
                                                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                                        isRecordingAudio ? "bg-rose-100 text-rose-700" : "text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                                    }`}
                                                    title={isRecordingAudio ? "Stop voice note recording" : "Record voice note"}
                                                >
                                                    <i className={`fa-solid ${isRecordingAudio ? "fa-stop" : "fa-microphone"} text-xs`}></i>
                                                </button>
                                            )}

                                            {(isAdmin || activeConv?.user_role === "ADMIN" || activeConv?.type === "BROADCAST") && (
                                                <button
                                                    type="button"
                                                    onClick={() => setIsAnnouncementMode(!isAnnouncementMode)}
                                                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                                        isAnnouncementMode ? "bg-amber-100 text-amber-700" : "text-slate-400 hover:text-amber-600 hover:bg-amber-50"
                                                    }`}
                                                    title="Make this an official announcement"
                                                >
                                                    <i className="fa-solid fa-bullhorn text-xs"></i>
                                                </button>
                                            )}

                                            {canUseKnowledgeBase && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setShowKbPanel(prev => !prev);
                                                        if (!showKbPanel) setShowDetailsPanel(false);
                                                    }}
                                                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                                        showKbPanel ? "bg-blue-100 text-[#17365D]" : "text-slate-400 hover:text-[#2878C7] hover:bg-blue-50"
                                                    }`}
                                                    title="Search & Suggest Knowledge Base Article"
                                                >
                                                    <i className="fa-solid fa-book-open text-xs"></i>
                                                </button>
                                            )}

                                            {/* @Mention Trigger Button */}
                                            <button
                                                type="button"
                                                onMouseDown={(e) => e.preventDefault()}
                                                onClick={() => {
                                                    const current = serializeComposerToMarkdown(textareaRef.current);
                                                    insertPlainTextAtCaret(current.endsWith(" ") || current === "" ? "@" : " @");
                                                    setShowMentionDropdown(true);
                                                    setMentionQuery("");
                                                    setMentionSelectedIndex(0);
                                                }}
                                                className="p-1.5 rounded-lg text-slate-400 hover:text-[#2878C7] hover:bg-blue-50 transition-colors cursor-pointer"
                                                title="Mention a colleague (@)"
                                            >
                                                <i className="fa-solid fa-at text-xs"></i>
                                            </button>

                                            <div className="relative">
                                                <button
                                                    type="button"
                                                    onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                                                    className="p-1.5 rounded-lg text-slate-400 hover:text-amber-500 hover:bg-amber-50 transition-colors cursor-pointer"
                                                    title="Add Emoji"
                                                >
                                                    <i className="fa-regular fa-face-smile text-xs"></i>
                                                </button>

                                                {showEmojiPicker && (
                                                    <div className="absolute bottom-full mb-2 left-0 z-50 bg-white border border-slate-200 rounded-2xl shadow-xl p-2.5 flex flex-wrap gap-2 text-lg w-max max-w-[calc(100vw-2rem)] sm:max-w-[240px] animate-in fade-in zoom-in-95">
                                                        {["👍", "❤️", "🔥", "🎉", "👏", "🙌", "✅", "🚀", "💡"].map(em => (
                                                            <button
                                                                key={em}
                                                                type="button"
                                                                onMouseDown={(e) => e.preventDefault()}
                                                                onClick={() => { insertPlainTextAtCaret(em); setShowEmojiPicker(false); }}
                                                                className="hover:scale-125 transition-transform cursor-pointer"
                                                            >
                                                                {em}
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                        {isRecordingAudio && (
                                            <button
                                                type="button"
                                                onClick={handleStopVoiceRecording}
                                                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold animate-pulse cursor-pointer"
                                            >
                                                <span className="w-2 h-2 rounded-full bg-rose-600"></span>
                                                <span>Recording 0:{String(recordingSeconds).padStart(2, "0")} &bull; Stop &amp; Attach</span>
                                            </button>
                                        )}
                                    </div>

                                    {/* Text Input Row */}
                                    <div className="flex items-end gap-2 min-w-0">
                                        <div className="relative flex-1 min-w-0">
                                            {/* @Mention Autocomplete Dropdown with Full Keyboard Navigation */}
                                            {showMentionDropdown && mentionCandidates.length > 0 && (
                                                <div className="absolute bottom-full mb-2 left-0 w-full max-w-80 bg-white rounded-2xl shadow-xl border border-slate-200 p-1.5 z-50 animate-in fade-in zoom-in-95">
                                                    <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100 flex items-center justify-between">
                                                        <span>Mention Colleague (↑↓ Enter/Tab)</span>
                                                        <span className="text-slate-300">@{mentionQuery || "all"}</span>
                                                    </div>
                                                    <div className="max-h-52 overflow-y-auto divide-y divide-slate-50">
                                                        {mentionCandidates.map((c, idx) => (
                                                            <button
                                                                key={c.id || c.user_id}
                                                                type="button"
                                                                onClick={() => handleSelectMention(c)}
                                                                onMouseEnter={() => setMentionSelectedIndex(idx)}
                                                                className={`w-full px-2.5 py-2 text-left flex items-center gap-2.5 rounded-xl transition-colors cursor-pointer ${
                                                                    mentionSelectedIndex === idx
                                                                        ? "bg-blue-50 border border-blue-200 text-[#0056cf]"
                                                                        : "hover:bg-slate-50 text-slate-700"
                                                                }`}
                                                            >
                                                                <div className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                                                                    c.isSpecial ? "bg-purple-100 text-purple-700" : "bg-blue-50 text-[#2878C7]"
                                                                }`}>
                                                                    {c.isSpecial ? "@" : (c.name || "U").charAt(0).toUpperCase()}
                                                                </div>
                                                                <div className="min-w-0">
                                                                    <span className="font-bold text-xs text-slate-800 block truncate">
                                                                        {c.isSpecial ? "@all" : c.name}
                                                                    </span>
                                                                    <span className="text-[10px] text-slate-400 block truncate">
                                                                        {c.isSpecial
                                                                            ? "Notify everyone in this channel"
                                                                            : `@${c.username || (c.name ? c.name.toLowerCase().replace(/\s+/g, "") : "")} ${c.department_name ? `• ${c.department_name}` : ""}`}
                                                                    </span>
                                                                </div>
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}

                                            <div className="relative">
                                                {!messageText && (
                                                    <span className="pointer-events-none absolute left-3.5 top-2.5 text-xs sm:text-sm text-slate-400 font-medium truncate right-3.5 select-none">
                                                        Message {activeDisplay.name}... (Type @ to tag, Shift+Enter for new line)
                                                    </span>
                                                )}
                                                <div
                                                    ref={textareaRef}
                                                    contentEditable
                                                    suppressContentEditableWarning
                                                    role="textbox"
                                                    aria-multiline="true"
                                                    aria-label={`Message ${activeDisplay.name}`}
                                                    onInput={syncComposerState}
                                                    onKeyUp={updateActiveFormats}
                                                    onMouseUp={updateActiveFormats}
                                                    onPaste={(e) => {
                                                        e.preventDefault();
                                                        const plain = e.clipboardData?.getData("text/plain") || "";
                                                        document.execCommand("insertText", false, plain);
                                                        syncComposerState();
                                                    }}
                                                    onKeyDown={(e) => {
                                                        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
                                                            e.preventDefault();
                                                            applyRichFormat("bold");
                                                            return;
                                                        }
                                                        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "i") {
                                                            e.preventDefault();
                                                            applyRichFormat("italic");
                                                            return;
                                                        }
                                                        if (e.key === "Escape") {
                                                            if (showMentionDropdown) {
                                                                e.preventDefault();
                                                                setShowMentionDropdown(false);
                                                                return;
                                                            }
                                                            if (editingMsg) {
                                                                e.preventDefault();
                                                                setEditingMsg(null);
                                                                setMessageText("");
                                                                if (textareaRef.current) {
                                                                    textareaRef.current.innerHTML = "";
                                                                    textareaRef.current.style.height = "42px";
                                                                }
                                                                return;
                                                            }
                                                        }
                                                        if (showMentionDropdown && mentionCandidates.length > 0) {
                                                            if (e.key === "ArrowDown") {
                                                                e.preventDefault();
                                                                setMentionSelectedIndex(prev => (prev + 1) % mentionCandidates.length);
                                                                return;
                                                            }
                                                            if (e.key === "ArrowUp") {
                                                                e.preventDefault();
                                                                setMentionSelectedIndex(prev => (prev - 1 + mentionCandidates.length) % mentionCandidates.length);
                                                                return;
                                                            }
                                                            if (e.key === "Enter" || e.key === "Tab") {
                                                                e.preventDefault();
                                                                const sel = mentionCandidates[mentionSelectedIndex] || mentionCandidates[0];
                                                                if (sel) handleSelectMention(sel);
                                                                return;
                                                            }
                                                        }
                                                        if (e.key === "Enter" && !e.shiftKey) {
                                                            e.preventDefault();
                                                            handleSendMessage();
                                                        }
                                                    }}
                                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white org-focus-accent text-xs sm:text-sm text-slate-800 font-medium max-h-40 overflow-y-auto whitespace-pre-wrap break-words transition-all"
                                                    style={{ minHeight: "42px" }}
                                                />
                                            </div>
                                        </div>

                                        <ThemedButton
                                            type="submit"
                                            variant="primary"
                                            disabled={!messageText.trim() && !selectedFile}
                                            loading={sending}
                                            className="p-2.5 w-10 h-10 shrink-0 shadow-md"
                                            title="Send message"
                                        >
                                            {sending ? (
                                                <i className="fa-solid fa-spinner fa-spin text-xs"></i>
                                            ) : (
                                                <i className="fa-solid fa-paper-plane text-xs"></i>
                                            )}
                                        </ThemedButton>
                                    </div>
                                </form>
                            )}
                        </div>
                    </>
                ) : (
                    <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400 space-y-4">
                        <div className="w-16 h-16 rounded-3xl bg-white border border-slate-200 flex items-center justify-center text-2xl shadow-sm">
                            {filterCategory === "GROUP" ? (
                                <i className="fa-solid fa-users text-emerald-600"></i>
                            ) : filterCategory === "BROADCAST" ? (
                                <i className="fa-solid fa-bullhorn text-purple-600"></i>
                            ) : (
                                <i className="fa-solid fa-comments org-accent-text"></i>
                            )}
                        </div>
                        <div>
                            <h3 className="text-base font-bold text-slate-800">
                                {filterCategory === "GROUP"
                                    ? "Team Group Channels"
                                    : filterCategory === "BROADCAST"
                                    ? "Official Broadcast Channels"
                                    : "Welcome to Interlink Chat"}
                            </h3>
                            <p className="text-xs text-slate-400 max-w-sm mt-1 leading-relaxed">
                                {filterCategory === "GROUP"
                                    ? "Select an existing group channel on the left or create a new group channel to collaborate with team members."
                                    : filterCategory === "BROADCAST"
                                    ? "Select an announcement channel to view executive notices and department broadcasts."
                                    : "Select a colleague or group channel from the left sidebar, or start a new direct conversation."}
                            </p>
                        </div>
                        <div className="flex items-center gap-2 pt-1">
                            {filterCategory === "GROUP" ? (
                                canCreateGroup && (
                                    <ThemedButton
                                        variant="primary"
                                        size="md"
                                        onClick={() => { loadDirectoryUsers(); setIsGroupModalOpen(true); }}
                                        className="py-2.5 font-bold shadow-md"
                                    >
                                        <i className="fa-solid fa-plus text-xs"></i>
                                        <span>Create Group Channel</span>
                                    </ThemedButton>
                                )
                            ) : filterCategory === "BROADCAST" ? (
                                canCreateBroadcast && (
                                    <button
                                        onClick={() => { loadDirectoryUsers(); setIsBroadcastModalOpen(true); }}
                                        className="px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs shadow-md shadow-purple-500/20 transition-all cursor-pointer flex items-center gap-2"
                                    >
                                        <i className="fa-solid fa-bullhorn text-xs"></i>
                                        <span>New Broadcast</span>
                                    </button>
                                )
                            ) : (
                                <>
                                    {canCreateDirect && (
                                        <ThemedButton
                                            variant="primary"
                                            size="md"
                                            onClick={() => { loadDirectoryUsers(); setIsDirectModalOpen(true); }}
                                            className="py-2.5 font-bold shadow-md"
                                        >
                                            <i className="fa-solid fa-user-plus text-xs"></i>
                                            <span>New Direct Chat</span>
                                        </ThemedButton>
                                    )}
                                    {canCreateGroup && (
                                        <button
                                            onClick={() => { loadDirectoryUsers(); setIsGroupModalOpen(true); }}
                                            className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs border border-slate-200 transition-all cursor-pointer flex items-center gap-2"
                                        >
                                            <i className="fa-solid fa-users text-xs"></i>
                                            <span>Create Group</span>
                                        </button>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {/* ── Mobile/Tablet Backdrop for Right Side Panels ── */}
            {isSidePanelOpen && (
                <div
                    onClick={() => {
                        setShowDetailsPanel(false);
                        setShowKbPanel(false);
                    }}
                    className="absolute inset-0 bg-slate-900/35 backdrop-blur-[1px] z-20 lg:hidden"
                    aria-hidden="true"
                />
            )}

            {/* ── Right Collapsible Column: Channel Details, Members & Shared Files (CHAT-04 / CHAT-07) ── */}
            {showDetailsPanel && activeConv && (
                <div className="w-full sm:w-80 lg:w-72 xl:w-80 bg-white border-l border-slate-200 flex flex-col shrink-0 min-h-0 animate-in slide-in-from-right-4 duration-200 absolute inset-y-0 right-0 z-30 shadow-2xl lg:static lg:shadow-none">
                    <div className="p-4 border-b border-slate-100 flex items-center justify-between shrink-0">
                        <h4 className="text-sm font-bold text-slate-800">Channel Details</h4>
                        <button
                            onClick={() => setShowDetailsPanel(false)}
                            className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
                        >
                            <i className="fa-solid fa-xmark text-sm"></i>
                        </button>
                    </div>

                    {/* Drawer Tabs */}
                    <div className="px-4 pt-2 border-b border-slate-100 flex gap-3 text-[11px] font-bold shrink-0">
                        {[
                            { id: "INFO", label: "Overview" },
                            ...(activeConv.type !== "DIRECT" ? [{ id: "MEMBERS", label: `Members (${channelParticipants.length})` }] : []),
                            { id: "FILES", label: `Files (${messages.filter(m => m.file_url && !m.is_deleted).length})` }
                        ].map(t => (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => setDetailsTab(t.id)}
                                className={`pb-2 border-b-2 transition-colors cursor-pointer ${
                                    detailsTab === t.id
                                        ? "border-[#2878C7] text-[#2878C7]"
                                        : "border-transparent text-slate-400 hover:text-slate-600"
                                }`}
                            >
                                {t.label}
                            </button>
                        ))}
                    </div>

                    <div className="p-5 overflow-y-auto space-y-5 text-xs flex-1">
                        {/* TAB: OVERVIEW */}
                        {detailsTab === "INFO" && (
                            <>
                                <div className="text-center space-y-2">
                                    <div className="w-14 h-14 rounded-2xl org-accent-icon-box flex items-center justify-center font-bold text-xl mx-auto border border-[var(--org-rail-accent-border,rgba(0,86,207,0.28))]">
                                        {activeDisplay.initial}
                                    </div>
                                    <h5 className="font-bold text-sm text-slate-900">{activeDisplay.name}</h5>
                                    <p className="text-slate-400">{activeConv.description || activeDisplay.subtitle}</p>
                                </div>

                                <div className="space-y-2 pt-3 border-t border-slate-100">
                                    <div className="flex justify-between text-slate-600">
                                        <span>Channel Type:</span>
                                        <strong className="capitalize text-slate-800">{activeConv.type.toLowerCase()}</strong>
                                    </div>
                                    {activeConv.target_department_name && (
                                        <div className="flex justify-between text-slate-600">
                                            <span>Department:</span>
                                            <strong className="text-slate-800">{activeConv.target_department_name}</strong>
                                        </div>
                                    )}
                                    {activeConv.project_name && (
                                        <div className="flex justify-between text-slate-600">
                                            <span>Linked Project:</span>
                                            <strong className="text-[#2878C7]">{activeConv.project_name}</strong>
                                        </div>
                                    )}
                                    <div className="flex justify-between text-slate-600">
                                        <span>Created:</span>
                                        <strong className="text-slate-800">{new Date(activeConv.created_at).toLocaleDateString()}</strong>
                                    </div>
                                </div>

                                {/* User Conversation Controls (Pin & Mute) */}
                                <div className="space-y-2 pt-3 border-t border-slate-100">
                                    <h6 className="font-bold text-slate-700 uppercase tracking-wider text-[10px]">My Preferences</h6>
                                    <button
                                        type="button"
                                        onClick={() => handleToggleConvPreference(activeConv, "is_pinned")}
                                        className="w-full p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 flex items-center justify-between cursor-pointer"
                                    >
                                        <span className="font-semibold text-slate-700 flex items-center gap-2">
                                            <i className="fa-solid fa-thumbtack text-amber-500"></i> Pin Conversation
                                        </span>
                                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${activeConv.is_pinned ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-500"}`}>
                                            {activeConv.is_pinned ? "Pinned" : "Off"}
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleToggleConvPreference(activeConv, "is_muted")}
                                        className="w-full p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 flex items-center justify-between cursor-pointer"
                                    >
                                        <span className="font-semibold text-slate-700 flex items-center gap-2">
                                            <i className="fa-solid fa-bell-slash text-slate-500"></i> Mute Notifications
                                        </span>
                                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${activeConv.is_muted ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-500"}`}>
                                            {activeConv.is_muted ? "Muted" : "Off"}
                                        </span>
                                    </button>
                                </div>

                                {/* Admin Channel Governance Settings (CHAT-04) */}
                                {activeConv.type !== "DIRECT" && (isAdmin || activeConv.user_role === "ADMIN" || activeConv.created_by === user.id) && (
                                    <div className="space-y-2.5 pt-3 border-t border-slate-100">
                                        <h6 className="font-bold text-slate-700 uppercase tracking-wider text-[10px]">
                                            Channel Governance (Admin)
                                        </h6>

                                        <label className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                                            <div>
                                                <span className="font-bold text-slate-800 block text-xs">Admin-Only Posting</span>
                                                <span className="text-[10px] text-slate-400">Only group admins can send messages</span>
                                            </div>
                                            <input
                                                type="checkbox"
                                                checked={Boolean(activeConv.is_admin_only)}
                                                disabled={activeConv.type === "BROADCAST"}
                                                onChange={(e) => handleUpdateChannelGovernance({ is_admin_only: e.target.checked })}
                                                className="w-4 h-4 rounded text-[#2878C7] border-slate-300"
                                            />
                                        </label>

                                        <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1">
                                            <span className="font-bold text-slate-800 block text-xs">Removed Member History</span>
                                            <select
                                                value={activeConv.historic_access_on_remove || "VISIBLE"}
                                                onChange={(e) => handleUpdateChannelGovernance({ historic_access_on_remove: e.target.value })}
                                                className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-medium"
                                            >
                                                <option value="VISIBLE">Keep pre-removal history readable</option>
                                                <option value="HIDDEN">Hide all historic messages on removal</option>
                                            </select>
                                        </div>
                                    </div>
                                )}

                                {/* Compliance History Export (Enabled via allow_chat_export policy) */}
                                {myChatPermissions?.allow_chat_export && (
                                    <div className="space-y-2 pt-3 border-t border-slate-100">
                                        <h6 className="font-bold text-slate-700 uppercase tracking-wider text-[10px]">
                                            Compliance Export
                                        </h6>
                                        <div className="grid grid-cols-2 gap-2">
                                            <button
                                                type="button"
                                                disabled={exportingChat}
                                                onClick={() => handleExportConversation("csv")}
                                                className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                                            >
                                                <i className="fa-solid fa-file-csv text-emerald-600"></i>
                                                <span>Export CSV</span>
                                            </button>
                                            <button
                                                type="button"
                                                disabled={exportingChat}
                                                onClick={() => handleExportConversation("json")}
                                                className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                                            >
                                                <i className="fa-solid fa-file-code text-[#0056cf]"></i>
                                                <span>Export JSON</span>
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </>
                        )}

                        {/* TAB: MEMBERS */}
                        {detailsTab === "MEMBERS" && activeConv.type !== "DIRECT" && (
                            <div className="space-y-3">
                                <div className="flex items-center justify-between">
                                    <h6 className="font-bold text-slate-700 uppercase tracking-wider text-[10px]">
                                        Participants ({channelParticipants.length})
                                    </h6>
                                    {(isAdmin || activeConv.user_role === "ADMIN" || activeConv.created_by === user.id) && (
                                        <ThemedButton
                                            variant="soft"
                                            tone="accent"
                                            size="xs"
                                            onClick={() => setIsAddMemberOpen(!isAddMemberOpen)}
                                            className="px-2 py-0.5 rounded-md font-bold text-[10px]"
                                        >
                                            <i className="fa-solid fa-user-plus text-[9px]"></i>
                                            <span>Add</span>
                                        </ThemedButton>
                                    )}
                                </div>

                                {isAddMemberOpen && (
                                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                                        <select
                                            value={selectedNewMemberId}
                                            onChange={(e) => setSelectedNewMemberId(e.target.value)}
                                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#2878C7]"
                                        >
                                            <option value="">-- Choose Colleague --</option>
                                            {availableUsers
                                                .filter(u => !channelParticipants.some(p => p.user_id === u.id))
                                                .map(u => (
                                                    <option key={u.id} value={u.id}>
                                                        {u.name} ({u.department_name || "General"})
                                                    </option>
                                                ))
                                            }
                                        </select>
                                        <div className="flex justify-end gap-1.5">
                                            <button
                                                type="button"
                                                onClick={() => { setIsAddMemberOpen(false); setSelectedNewMemberId(""); }}
                                                className="px-2.5 py-1 rounded-lg text-slate-500 hover:bg-slate-200 font-bold text-[10px] cursor-pointer"
                                            >
                                                Cancel
                                            </button>
                                            <button
                                                type="button"
                                                onClick={handleAddMember}
                                                disabled={!selectedNewMemberId}
                                                className="px-3 py-1 rounded-lg bg-[#2878C7] hover:bg-[#1e63a8] text-white font-bold text-[10px] disabled:opacity-50 cursor-pointer"
                                            >
                                                Add Member
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {loadingParticipants ? (
                                    <div className="py-4 text-center text-slate-400 text-xs">
                                        <i className="fa-solid fa-spinner fa-spin mr-1"></i> Loading members...
                                    </div>
                                ) : (
                                    <div className="space-y-1.5">
                                        {channelParticipants.map(p => {
                                            const canManageMembers = (isAdmin || activeConv.user_role === "ADMIN" || activeConv.created_by === user.id) && p.user_id !== user.id;
                                            return (
                                                <div
                                                    key={p.user_id}
                                                    className="flex items-center justify-between p-2 rounded-xl hover:bg-slate-50 border border-slate-100 transition-colors"
                                                >
                                                    <div className="flex items-center gap-2 min-w-0">
                                                        <div className="w-7 h-7 rounded-lg bg-blue-50 text-[#2878C7] flex items-center justify-center font-bold text-[11px] shrink-0">
                                                            {p.name ? p.name.charAt(0).toUpperCase() : "U"}
                                                        </div>
                                                        <div className="min-w-0">
                                                            <span className="font-semibold text-slate-800 text-xs block truncate max-w-[110px]">
                                                                {p.name} {p.user_id === user.id ? "(You)" : ""}
                                                            </span>
                                                            <span className="text-[10px] text-slate-400 block truncate">
                                                                {p.department_name || p.role}
                                                            </span>
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center gap-1 shrink-0">
                                                        {canManageMembers ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleToggleParticipantRole(p)}
                                                                className={`px-1.5 py-0.5 rounded text-[9px] font-bold cursor-pointer ${
                                                                    p.role === "ADMIN"
                                                                        ? "bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100"
                                                                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                                                }`}
                                                                title="Click to toggle Admin/Member role"
                                                            >
                                                                {p.role}
                                                            </button>
                                                        ) : (
                                                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                                                p.role === "ADMIN" ? "bg-amber-50 text-amber-700 border border-amber-200" : "bg-slate-100 text-slate-600"
                                                            }`}>
                                                                {p.role}
                                                            </span>
                                                        )}

                                                        {canManageMembers && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleRemoveMember(p.user_id, p.name)}
                                                                className="w-5 h-5 rounded hover:bg-red-50 text-slate-400 hover:text-red-500 flex items-center justify-center transition-colors cursor-pointer"
                                                                title="Remove member"
                                                            >
                                                                <i className="fa-solid fa-xmark text-xs"></i>
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        )}

                        {/* TAB: SHARED FILES & MEDIA (CHAT-07) */}
                        {detailsTab === "FILES" && (
                            <div className="space-y-3">
                                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-[11px] font-bold">
                                    {[
                                        { id: "ALL", label: "All" },
                                        { id: "MEDIA", label: "Media" },
                                        { id: "DOCS", label: "Documents" }
                                    ].map(ft => (
                                        <button
                                            key={ft.id}
                                            type="button"
                                            onClick={() => setFilesFilter(ft.id)}
                                            className={`flex-1 py-1 rounded-lg cursor-pointer transition-colors ${
                                                filesFilter === ft.id ? "bg-white text-[#17365D] shadow-2xs" : "text-slate-500"
                                            }`}
                                        >
                                            {ft.label}
                                        </button>
                                    ))}
                                </div>

                                <input
                                    type="text"
                                    value={filesSearchQuery}
                                    onChange={(e) => setFilesSearchQuery(e.target.value)}
                                    placeholder="Search shared files..."
                                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs focus:outline-none focus:ring-1 focus:ring-[#2878C7]"
                                />

                                {filteredSharedFiles.length === 0 ? (
                                    <p className="text-slate-400 italic text-[11px] py-4 text-center">No matching files shared in this channel.</p>
                                ) : (
                                    <div className="space-y-2">
                                        {filteredSharedFiles.map(f => (
                                            <button
                                                key={f.id}
                                                type="button"
                                                onClick={() => handleOpenFilePreview(f)}
                                                className="w-full text-left p-2.5 rounded-xl border border-slate-200/80 hover:bg-slate-50 flex items-center justify-between gap-2.5 transition-colors cursor-pointer"
                                            >
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <i className={`${getFileIcon(f.file_name)} shrink-0`}></i>
                                                    <div className="min-w-0">
                                                        <span className="truncate font-semibold text-slate-700 text-xs block">{f.file_name || "Document"}</span>
                                                        <span className="text-[10px] text-slate-400">
                                                            {f.sender_name} • {new Date(f.created_at).toLocaleDateString()}
                                                        </span>
                                                    </div>
                                                </div>
                                                <span className="text-[10px] text-blue-600 font-bold shrink-0">Preview</span>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* ── Right Collapsible Column: Knowledge Base Search & Suggestions ── */}
            {showKbPanel && canUseKnowledgeBase && activeConv && (
                <div className="w-full sm:w-80 lg:w-72 xl:w-80 border-l border-slate-200 shrink-0 min-h-0 animate-in slide-in-from-right-4 duration-200 absolute inset-y-0 right-0 z-30 shadow-2xl lg:static lg:shadow-none bg-white">
                    <KbSearchSuggestPanel
                        mode="chat"
                        contextText={kbContextText}
                        onSendCard={handleSendKbCard}
                        onInsertLink={handleInsertKbLink}
                        onClose={() => setShowKbPanel(false)}
                    />
                </div>
            )}

            {/* ── Modal: Announcement Acknowledgements Audit ─────────────── */}
            {ackAuditModal.open && (
                <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-amber-50/60">
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                <i className="fa-solid fa-clipboard-check text-amber-600"></i>
                                <span>{ackAuditModal.title}</span>
                            </h3>
                            <button onClick={() => setAckAuditModal({ open: false, title: "", list: [], loading: false })} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                                <i className="fa-solid fa-xmark"></i>
                            </button>
                        </div>
                        <div className="p-4 max-h-80 overflow-y-auto divide-y divide-slate-100 text-xs">
                            {ackAuditModal.loading ? (
                                <div className="py-8 text-center text-slate-400">Loading acknowledgements...</div>
                            ) : ackAuditModal.list.length === 0 ? (
                                <div className="py-8 text-center text-slate-400">No acknowledgements recorded yet.</div>
                            ) : (
                                ackAuditModal.list.map(a => (
                                    <div key={a.user_id} className="py-2 flex items-center justify-between">
                                        <div>
                                            <span className="font-bold text-slate-800 block">{a.name}</span>
                                            <span className="text-[10px] text-slate-400">{a.department_name || a.email}</span>
                                        </div>
                                        <span className="text-[10px] text-emerald-700 font-semibold">
                                            ✓ {new Date(a.acknowledged_at).toLocaleString()}
                                        </span>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* ── Modal: New Direct Message ─────────── */}
            {isDirectModalOpen && (
                <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden animate-in fade-in zoom-in-95">
                        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                            <div className="flex items-center gap-2">
                                <i className="fa-solid fa-user-plus text-[#2878C7]"></i>
                                <h3 className="text-sm font-bold text-slate-900">Direct Chat with Colleague</h3>
                            </div>
                            <button onClick={() => setIsDirectModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                                <i className="fa-solid fa-xmark"></i>
                            </button>
                        </div>

                        <div className="p-4 max-h-96 overflow-y-auto space-y-2">
                            <p className="text-xs text-slate-500 mb-3">
                                Select any authorized colleague from <strong>User Master</strong> to start a real-time conversation:
                            </p>

                            {loadingUsers ? (
                                <div className="py-8 text-center text-slate-400 text-xs">
                                    <i className="fa-solid fa-spinner fa-spin mr-1"></i> Loading users...
                                </div>
                            ) : availableUsers.length === 0 ? (
                                <p className="text-xs text-slate-400 italic text-center py-4">No authorized colleagues available.</p>
                            ) : (
                                availableUsers.map(u => (
                                    <div
                                        key={u.id}
                                        onClick={() => handleStartDirectChat(u)}
                                        className="p-3 rounded-xl border border-slate-200/70 hover:border-blue-300 hover:bg-blue-50/50 flex items-center justify-between cursor-pointer transition-all"
                                    >
                                        <div className="flex items-center gap-2.5">
                                            <div className="w-9 h-9 rounded-xl org-accent-icon-box flex items-center justify-center font-bold text-xs relative">
                                                {u.name ? u.name.charAt(0).toUpperCase() : "U"}
                                                {presenceEnabled && onlineUserIds.includes(Number(u.id)) && (
                                                    <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white"></span>
                                                )}
                                            </div>
                                            <div>
                                                <span className="text-xs font-bold text-slate-800 block">{u.name}</span>
                                                <span className="text-[10px] text-slate-400 font-medium">
                                                    {u.department_name || "General"} • {u.role}
                                                </span>
                                            </div>
                                        </div>

                                        <ThemedButton variant="soft" tone="accent" size="xs" className="font-bold">
                                            Message
                                        </ThemedButton>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* ── Modal: New Group / Department / Project Channel (CHAT-03) ───────────────────────────────────── */}
            {isGroupModalOpen && (
                <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto">
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full max-h-[calc(100vh-2rem)] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 my-auto">
                        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-emerald-50/50 shrink-0">
                            <div className="flex items-center gap-2">
                                <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center text-sm font-bold">
                                    <i className="fa-solid fa-users"></i>
                                </div>
                                <div>
                                    <h3 className="text-sm font-bold text-slate-900">Create Group / Team Channel</h3>
                                    <p className="text-[11px] text-slate-400">Link to departments or projects and configure posting rules</p>
                                </div>
                            </div>
                            <button onClick={() => setIsGroupModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer">
                                <i className="fa-solid fa-xmark text-lg"></i>
                            </button>
                        </div>

                        <form onSubmit={handleCreateGroup} className="flex flex-col flex-1 min-h-0">
                            <div className="p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
                            <div>
                                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                                    Channel Name <span className="text-red-500">*</span>
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={groupForm.title}
                                    onChange={(e) => setGroupForm({ ...groupForm, title: e.target.value })}
                                    placeholder="e.g. Frontend Engineering, Q4 Launch Project"
                                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm focus:ring-2 focus:ring-[#2878C7] focus:outline-none"
                                />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                                        Department Channel (Optional)
                                    </label>
                                    <select
                                        value={groupForm.targetDepartmentId}
                                        onChange={(e) => setGroupForm({ ...groupForm, targetDepartmentId: e.target.value })}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs focus:ring-2 focus:ring-[#2878C7] focus:outline-none"
                                    >
                                        <option value="">General Group</option>
                                        {departments.map(d => (
                                            <option key={d.id} value={d.id}>{d.department_name}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                                        Link to Project (Optional)
                                    </label>
                                    <select
                                        value={groupForm.projectId}
                                        onChange={(e) => setGroupForm({ ...groupForm, projectId: e.target.value })}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs focus:ring-2 focus:ring-[#2878C7] focus:outline-none"
                                    >
                                        <option value="">None</option>
                                        {projects.map(p => (
                                            <option key={p.id} value={p.id}>{p.name || p.title}</option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                                    Description / Purpose
                                </label>
                                <textarea
                                    rows={2}
                                    value={groupForm.description}
                                    onChange={(e) => setGroupForm({ ...groupForm, description: e.target.value })}
                                    placeholder="Brief outline of this group's goals..."
                                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-[#2878C7] focus:outline-none resize-none"
                                />
                            </div>

                            {/* Admin-Only Posting Rule + Historic Access */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <label className="flex items-center justify-between p-2.5 rounded-xl border border-amber-200 bg-amber-50/50 text-xs cursor-pointer">
                                    <div>
                                        <span className="font-bold text-amber-900 block">Only Admins Can Send</span>
                                        <span className="text-[10px] text-amber-700">Members can read & react only</span>
                                    </div>
                                    <input
                                        type="checkbox"
                                        checked={groupForm.isAdminOnly}
                                        onChange={(e) => setGroupForm({ ...groupForm, isAdminOnly: e.target.checked })}
                                        className="w-4 h-4 rounded text-[#2878C7] border-amber-300"
                                    />
                                </label>
                                <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/60">
                                    <span className="font-bold text-slate-700 block text-[11px] mb-0.5">Removed Member History</span>
                                    <select
                                        value={groupForm.historicAccessOnRemove}
                                        onChange={(e) => setGroupForm({ ...groupForm, historicAccessOnRemove: e.target.value })}
                                        className="w-full text-[11px] bg-white border border-slate-300 rounded-lg px-2 py-1"
                                    >
                                        <option value="VISIBLE">Keep pre-removal visible</option>
                                        <option value="HIDDEN">Hide all on removal</option>
                                    </select>
                                </div>
                            </div>

                            <div>
                                <div className="flex items-center justify-between mb-1.5">
                                    <label className="text-xs font-bold uppercase tracking-wider text-slate-700">
                                        Select Members
                                    </label>
                                    <span className="text-[11px] font-bold text-[#2878C7] bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200">
                                        {groupForm.memberIds.length} Selected
                                    </span>
                                </div>

                                <div className="relative mb-2">
                                    <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                                    <input
                                        type="text"
                                        value={memberSearchQuery}
                                        onChange={(e) => setMemberSearchQuery(e.target.value)}
                                        placeholder="Filter colleagues by name or department..."
                                        className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs focus:ring-2 focus:ring-[#2878C7] focus:bg-white focus:outline-none placeholder:text-slate-400"
                                    />
                                </div>

                                <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-xl p-2 space-y-1 divide-y divide-slate-100">
                                    {availableUsers
                                        .filter(u => !memberSearchQuery || u.name.toLowerCase().includes(memberSearchQuery.toLowerCase()) || (u.department_name && u.department_name.toLowerCase().includes(memberSearchQuery.toLowerCase())))
                                        .map(u => (
                                            <label key={u.id} className="flex items-center justify-between p-2 rounded-lg hover:bg-slate-50 text-xs cursor-pointer select-none">
                                                <div className="flex items-center gap-2.5">
                                                    <input
                                                        type="checkbox"
                                                        checked={groupForm.memberIds.includes(u.id)}
                                                        onChange={(e) => {
                                                            if (e.target.checked) {
                                                                setGroupForm({ ...groupForm, memberIds: [...groupForm.memberIds, u.id] });
                                                            } else {
                                                                setGroupForm({ ...groupForm, memberIds: groupForm.memberIds.filter(id => id !== u.id) });
                                                            }
                                                        }}
                                                        className="w-4 h-4 rounded text-[#2878C7] border-slate-300 focus:ring-[#2878C7]"
                                                    />
                                                    <div>
                                                        <span className="font-bold text-slate-800 block">{u.name}</span>
                                                        <span className="text-[10px] text-slate-400">@{u.username}</span>
                                                    </div>
                                                </div>
                                                <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                                                    {u.department_name || "General"}
                                                </span>
                                            </label>
                                        ))
                                    }
                                </div>
                            </div>

                            </div>

                            <div className="px-6 py-3.5 flex justify-end gap-2 border-t border-slate-100 bg-white shrink-0">
                                <ThemedButton
                                    variant="secondary"
                                    size="md"
                                    onClick={() => setIsGroupModalOpen(false)}
                                    className="font-bold text-slate-600"
                                >
                                    Cancel
                                </ThemedButton>
                                <ThemedButton
                                    type="submit"
                                    variant="primary"
                                    size="md"
                                    disabled={!groupForm.title.trim()}
                                    loading={creatingChannel}
                                    className="px-5 font-bold shadow-md"
                                >
                                    {creatingChannel ? <i className="fa-solid fa-spinner fa-spin text-xs"></i> : <i className="fa-solid fa-check text-xs"></i>}
                                    <span>Create Group Channel</span>
                                </ThemedButton>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ── Modal: New Broadcast Channel ──────────────────────────────── */}
            {isBroadcastModalOpen && (
                <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto">
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full max-h-[calc(100vh-2rem)] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 my-auto">
                        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-purple-50/50 shrink-0">
                            <div className="flex items-center gap-2">
                                <i className="fa-solid fa-bullhorn text-purple-600"></i>
                                <h3 className="text-sm font-bold text-slate-900">New Broadcast Announcement Channel</h3>
                            </div>
                            <button onClick={() => setIsBroadcastModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                                <i className="fa-solid fa-xmark"></i>
                            </button>
                        </div>

                        <form onSubmit={handleCreateBroadcast} className="flex flex-col flex-1 min-h-0">
                            <div className="p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                                        Broadcast Title <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={broadcastForm.title}
                                        onChange={(e) => setBroadcastForm({ ...broadcastForm, title: e.target.value })}
                                        placeholder="e.g. IT Security Bulletins, All-Hands Announcements"
                                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-purple-600 focus:outline-none"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                                        Target Audience Scope
                                    </label>
                                    <select
                                        value={broadcastForm.targetDepartmentId}
                                        onChange={(e) => setBroadcastForm({ ...broadcastForm, targetDepartmentId: e.target.value })}
                                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs focus:ring-2 focus:ring-purple-600 focus:outline-none"
                                    >
                                        <option value="">Company-Wide (All Employees in Workspace)</option>
                                        {departments.map(d => (
                                            <option key={d.id} value={d.id}>
                                                {d.department_name} Department Only
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                                        Priority Level
                                    </label>
                                    <select
                                        value={broadcastForm.broadcastPriority}
                                        onChange={(e) => setBroadcastForm({ ...broadcastForm, broadcastPriority: e.target.value })}
                                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs focus:ring-2 focus:ring-purple-600 focus:outline-none"
                                    >
                                        <option value="COMPANY_UPDATE">Company Update</option>
                                        <option value="POLICY_CHANGE">Policy Change</option>
                                        <option value="URGENT">Urgent Advisory</option>
                                        <option value="NORMAL">Standard Broadcast</option>
                                    </select>
                                </div>

                                <div className="p-3 bg-purple-50 rounded-xl border border-purple-200 text-xs text-purple-900 space-y-1">
                                    <div className="font-bold flex items-center gap-1.5">
                                        <i className="fa-solid fa-lock text-purple-600"></i>
                                        <span>Server-Enforced Broadcast Rule:</span>
                                    </div>
                                    <p className="text-[11px] text-purple-800 leading-relaxed">
                                        All targeted employees receive announcements, while only designated administrators can publish.
                                    </p>
                                </div>
                            </div>

                            <div className="px-6 py-3.5 flex justify-end gap-2 border-t border-slate-100 bg-white shrink-0">
                                <button
                                    type="button"
                                    onClick={() => setIsBroadcastModalOpen(false)}
                                    className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={creatingChannel}
                                    className="px-5 py-2 rounded-xl bg-purple-600 text-white text-xs font-bold shadow-md hover:bg-purple-700 cursor-pointer"
                                >
                                    {creatingChannel ? "Launching..." : "Launch Broadcast Channel"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ── Modal: Convert Chat Message to Task ─────────────────────── */}
            {taskTargetMsg && (
                <ConvertToTaskModal
                    message={taskTargetMsg}
                    conversation={activeConv}
                    projects={projects}
                    availableUsers={availableUsers}
                    onClose={() => setTaskTargetMsg(null)}
                />
            )}

            {/* ── Modal: Forward Message ─────────────────────────────────── */}
            {forwardingMsg && (
                <ForwardMessageModal
                    message={forwardingMsg}
                    conversations={conversations}
                    canSendFiles={canSendFiles}
                    canSendMessages={canSendMessages}
                    isAdmin={isAdmin}
                    onClose={() => setForwardingMsg(null)}
                    onSuccess={() => fetchConversationsList({ silent: true })}
                />
            )}

            {/* ── Modal: In-App Secure Document & Media Viewer ───────────── */}
            {previewFile && (
                <FilePreviewModal
                    file={previewFile}
                    canDownload={canDownloadFiles}
                    watermarkEnabled={watermarkEnabled}
                    watermarkProps={watermarkProps}
                    onClose={() => setPreviewFile(null)}
                />
            )}
        </div>
    );
}
