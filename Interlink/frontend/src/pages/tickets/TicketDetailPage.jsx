import { useState, useEffect, useCallback, useMemo } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import toast from "react-hot-toast";
import { io as createSocketClient } from "socket.io-client";
import {
    getTicketById,
    getTicketMetadata,
    getTickets,
    updateTicket,
    addTicketComment,
    uploadTicketAttachments,
    deleteTicketAttachment,
    escalateTicket,
    mergeTicket,
    markDuplicateTicket,
    reopenTicket,
    linkTicketKbArticle,
    unlinkTicketKbArticle,
    createOrLinkTicketTask,
    unlinkTicketTask,
    getTicketAttachmentUrl
} from "../../api/ticketApi";
import {
    TicketStatusBadge,
    TicketPriorityBadge,
    TicketSlaPill,
    TicketStateWrapper
} from "../../components/tickets/TicketBadges";
import TicketKbSuggestionsPanel from "../../components/tickets/TicketKbSuggestionsPanel";
import FilePreviewModal from "../../components/FilePreviewModal";
import apiClient from "../../api/authApi";
import { usePermission } from "../../context/PermissionContext";

export default function TicketDetailPage() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { hasModule, hasPermission } = usePermission();
    const canUseKb = hasModule("knowledge_base") && hasPermission("knowledge_base", "read");

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [ticket, setTicket] = useState(null);
    const [metadata, setMetadata] = useState({
        permissions: {},
        categories: [],
        queues: [],
        slaPolicies: [],
        users: [],
        departments: [],
        labels: [],
        projects: []
    });

    const [activeTab, setActiveTab] = useState("conversation"); // conversation | tasks | audit
    const [replyBody, setReplyBody] = useState("");
    const [replyVisibility, setReplyVisibility] = useState("public_reply"); // public_reply | internal_note
    const [markResolvedOnReply, setMarkResolvedOnReply] = useState(false);
    const [replyFiles, setReplyFiles] = useState([]);
    const [postingReply, setPostingReply] = useState(false);

    // Modals & Preview
    const [previewFile, setPreviewFile] = useState(null);
    const [escalateModalOpen, setEscalateModalOpen] = useState(false);
    const [escalateReason, setEscalateReason] = useState("");
    const [escalateTargetId, setEscalateTargetId] = useState("");

    const [mergeModalOpen, setMergeModalOpen] = useState(false);
    const [mergeMode, setMergeMode] = useState("merge"); // merge | duplicate
    const [mergeSearch, setMergeSearch] = useState("");
    const [mergeCandidates, setMergeCandidates] = useState([]);
    const [selectedTargetTicketId, setSelectedTargetTicketId] = useState("");
    const [mergeReason, setMergeReason] = useState("");

    const [reopenModalOpen, setReopenModalOpen] = useState(false);
    const [reopenReason, setReopenReason] = useState("");

    const [taskModalOpen, setTaskModalOpen] = useState(false);
    const [newTaskTitle, setNewTaskTitle] = useState("");
    const [newTaskProjectId, setNewTaskProjectId] = useState("");
    const [newTaskPriority, setNewTaskPriority] = useState("medium");

    const isAgent = Boolean(ticket?.viewerCanInternal || metadata.permissions?.isAgent || metadata.permissions?.isAdmin);

    const loadData = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const [tRes, mRes] = await Promise.all([getTicketById(id), getTicketMetadata()]);
            if (tRes.data?.ticket) {
                setTicket(tRes.data.ticket);
            }
            if (mRes.data?.data) {
                setMetadata(mRes.data.data);
            }
        } catch (err) {
            if (err.response?.status === 403) {
                setPermissionDenied(true);
            } else {
                setError(err.response?.data?.message || "Failed to load ticket.");
            }
        } finally {
            setLoading(false);
        }
    }, [id]);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadData();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadData]);

    // Real-time Socket.IO room subscription for ticket updates
    useEffect(() => {
        const token = localStorage.getItem("token");
        if (!token || !id) return;
        const baseOrigin = (apiClient.defaults.baseURL || "http://localhost:5000/api").replace(/\/api\/?$/, "");
        const socket = createSocketClient(baseOrigin, {
            auth: { token },
            transports: ["polling", "websocket"]
        });

        socket.on("connect", () => {
            socket.emit("join_ticket", id);
        });
        socket.on("ticket_updated", (payload) => {
            if (String(payload?.ticketId) === String(id)) loadData();
        });
        socket.on("ticket_comment_added", (payload) => {
            if (String(payload?.ticketId) === String(id)) loadData();
        });

        return () => {
            socket.emit("leave_ticket", id);
            socket.disconnect();
        };
    }, [id, loadData]);

    // Search merge/duplicate candidate tickets
    useEffect(() => {
        if (!mergeModalOpen) return;
        const timer = setTimeout(async () => {
            try {
                const res = await getTickets({ search: mergeSearch.trim(), limit: 15 });
                setMergeCandidates((res.data?.tickets || []).filter((c) => String(c.id) !== String(id) && c.status !== "merged"));
            } catch {
                setMergeCandidates([]);
            }
        }, 250);
        return () => clearTimeout(timer);
    }, [mergeModalOpen, mergeSearch, id]);

    const handleFieldUpdate = async (patch, successMsg = "Ticket updated") => {
        try {
            await updateTicket(id, patch);
            toast.success(successMsg);
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Update failed");
        }
    };

    const handlePostComment = async (e) => {
        e.preventDefault();
        if (!replyBody.trim()) {
            toast.error("Please enter a comment or reply.");
            return;
        }
        setPostingReply(true);
        try {
            const fd = new FormData();
            fd.append("body", replyBody.trim());
            fd.append("visibility", isAgent ? replyVisibility : "public_reply");
            if (markResolvedOnReply && isAgent && replyVisibility === "public_reply") {
                fd.append("mark_resolved", "true");
                fd.append("is_resolution", "true");
            }
            replyFiles.forEach((f) => fd.append("attachments", f));

            await addTicketComment(id, fd);
            toast.success(replyVisibility === "internal_note" ? "Internal note added" : "Reply posted");
            setReplyBody("");
            setReplyFiles([]);
            setMarkResolvedOnReply(false);
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to post comment.");
        } finally {
            setPostingReply(false);
        }
    };

    const handleDirectUploadAttachments = async (e) => {
        const picked = Array.from(e.target.files || []);
        e.target.value = "";
        if (picked.length === 0) return;
        try {
            await uploadTicketAttachments(id, picked);
            toast.success(`Uploaded ${picked.length} attachment(s)`);
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Upload failed");
        }
    };

    const handleEscalateSubmit = async (e) => {
        e.preventDefault();
        try {
            await escalateTicket(id, {
                escalate_to_id: escalateTargetId || undefined,
                reason: escalateReason.trim() || "Manual escalation triggered"
            });
            toast.success("Ticket escalated");
            setEscalateModalOpen(false);
            setEscalateReason("");
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Escalation failed");
        }
    };

    const handleMergeSubmit = async (e) => {
        e.preventDefault();
        if (!selectedTargetTicketId) {
            toast.error("Select a target ticket first.");
            return;
        }
        try {
            if (mergeMode === "merge") {
                await mergeTicket(id, { target_ticket_id: Number(selectedTargetTicketId), reason: mergeReason });
                toast.success("Ticket merged");
            } else {
                await markDuplicateTicket(id, { target_ticket_id: Number(selectedTargetTicketId), close_ticket: true });
                toast.success("Marked as duplicate");
            }
            setMergeModalOpen(false);
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Action failed");
        }
    };

    const handleReopenSubmit = async (e) => {
        e.preventDefault();
        try {
            await reopenTicket(id, { reason: reopenReason.trim() || "Reopened for follow-up" });
            toast.success("Ticket reopened");
            setReopenModalOpen(false);
            setReopenReason("");
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to reopen ticket");
        }
    };

    const handleCreateLinkedTask = async (e) => {
        e.preventDefault();
        try {
            await createOrLinkTicketTask(id, {
                title: newTaskTitle.trim() || `[${ticket.ticket_code}] ${ticket.subject}`,
                project_id: newTaskProjectId ? Number(newTaskProjectId) : ticket.project_id || null,
                priority: newTaskPriority
            });
            toast.success("Linked task created");
            setTaskModalOpen(false);
            setNewTaskTitle("");
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create task");
        }
    };

    const handleAttachKbArticle = async (article) => {
        try {
            await linkTicketKbArticle(id, { article_id: article.id, link_type: "resolution_cited", is_helpful: true });
            toast.success(`Cited "${article.title}"`);
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to cite article");
        }
    };

    const openAttachmentPreview = (att) => {
        setPreviewFile({
            name: att.file_name,
            url: getTicketAttachmentUrl(att.file_path),
            size: att.file_size,
            mimeType: att.mime_type
        });
    };

    const linkedKbIds = useMemo(
        () => (ticket?.linkedKbArticles || []).map((k) => k.article_id),
        [ticket?.linkedKbArticles]
    );

    const toggleLabel = (labelId) => {
        if (!ticket) return;
        const currentIds = (ticket.labels || []).map((l) => l.id);
        const nextIds = currentIds.includes(labelId)
            ? currentIds.filter((x) => x !== labelId)
            : [...currentIds, labelId];
        handleFieldUpdate({ labels: nextIds }, "Labels updated");
    };

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-5">
            <TicketStateWrapper
                loading={loading && !ticket}
                error={error}
                permissionDenied={permissionDenied}
                isEmpty={!ticket}
                onRetry={loadData}
            >
                {ticket && (
                    <>
                        {/* Top Breadcrumb & Action Bar */}
                        <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                            <div className="space-y-1.5 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <button
                                        onClick={() => navigate("/tickets")}
                                        className="text-xs font-semibold text-[#5B6573] hover:text-[#17365D] cursor-pointer"
                                    >
                                        <i className="fa-solid fa-arrow-left mr-1" />
                                        Tickets
                                    </button>
                                    <span className="text-slate-300">/</span>
                                    <span className="font-mono text-xs font-bold text-[#2878C7] bg-blue-50 px-2 py-0.5 rounded">
                                        {ticket.ticket_code}
                                    </span>
                                    <TicketStatusBadge status={ticket.status} />
                                    <TicketPriorityBadge priority={ticket.priority} />
                                    <TicketSlaPill ticket={ticket} />
                                    {ticket.reopened_count > 0 && (
                                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                            Reopened ×{ticket.reopened_count}
                                        </span>
                                    )}
                                </div>

                                <h1 className="text-xl font-bold text-[#17212F] break-words">{ticket.subject}</h1>

                                <p className="text-xs text-[#5B6573]">
                                    Requested by <strong className="text-[#17212F]">{ticket.requester_name}</strong> •{" "}
                                    Created {new Date(ticket.created_at).toLocaleString()}
                                    {ticket.merged_into_ticket_id && (
                                        <span className="ml-2 text-purple-700 font-semibold">
                                            • Merged into{" "}
                                            <Link to={`/tickets/${ticket.merged_into_ticket_id}`} className="underline">
                                                {ticket.merged_into_code}
                                            </Link>
                                        </span>
                                    )}
                                    {ticket.duplicate_of_ticket_id && (
                                        <span className="ml-2 text-amber-700 font-semibold">
                                            • Duplicate of{" "}
                                            <Link to={`/tickets/${ticket.duplicate_of_ticket_id}`} className="underline">
                                                {ticket.duplicate_of_code}
                                            </Link>
                                        </span>
                                    )}
                                </p>
                            </div>

                            {/* Action Buttons */}
                            <div className="flex items-center gap-2 flex-wrap shrink-0">
                                {["resolved", "closed"].includes(ticket.status) && (
                                    <button
                                        onClick={() => setReopenModalOpen(true)}
                                        className="px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-semibold cursor-pointer"
                                    >
                                        <i className="fa-solid fa-rotate-left mr-1.5" />
                                        Reopen Ticket
                                    </button>
                                )}
                                {isAgent && !["resolved", "closed", "merged"].includes(ticket.status) && (
                                    <>
                                        <button
                                            onClick={() => handleFieldUpdate({ status: "resolved" }, "Ticket marked as Resolved")}
                                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                                        >
                                            <i className="fa-solid fa-check mr-1.5" />
                                            Resolve
                                        </button>
                                        <button
                                            onClick={() => setEscalateModalOpen(true)}
                                            className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold cursor-pointer"
                                        >
                                            <i className="fa-solid fa-fire mr-1.5" />
                                            Escalate
                                        </button>
                                    </>
                                )}
                                {isAgent && ticket.status !== "merged" && (
                                    <button
                                        onClick={() => setMergeModalOpen(true)}
                                        className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#17212F] text-xs font-semibold cursor-pointer"
                                    >
                                        <i className="fa-solid fa-code-merge mr-1.5 text-[#2878C7]" />
                                        Merge / Duplicate
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Split Workspace */}
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                            {/* Left 8 Cols: Description, Attachments, Tabs (Conversation / Tasks / Audit) */}
                            <div className="lg:col-span-8 space-y-4">
                                {/* Description & Attachments Card */}
                                <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-2xs space-y-4">
                                    <div className="text-sm text-[#17212F] whitespace-pre-wrap leading-relaxed">
                                        {ticket.description || <span className="italic text-[#94A3B8]">No description provided.</span>}
                                    </div>

                                    {/* Ticket Attachments */}
                                    <div className="pt-3 border-t border-[#EDF2F7]">
                                        <div className="flex items-center justify-between mb-2">
                                            <span className="text-xs font-bold text-[#5B6573]">
                                                Attachments ({ticket.attachments?.length || 0})
                                            </span>
                                            <label className="text-xs font-semibold text-[#2878C7] hover:underline cursor-pointer">
                                                <i className="fa-solid fa-paperclip mr-1" />
                                                Add Attachment
                                                <input type="file" multiple onChange={handleDirectUploadAttachments} className="hidden" />
                                            </label>
                                        </div>
                                        {ticket.attachments?.length > 0 && (
                                            <div className="flex flex-wrap gap-2">
                                                {ticket.attachments.map((att) => (
                                                    <div
                                                        key={att.id}
                                                        className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#F6F8FB] border border-[#E2E8F0] text-xs"
                                                    >
                                                        <button
                                                            type="button"
                                                            onClick={() => openAttachmentPreview(att)}
                                                            className="font-medium text-[#17365D] hover:text-[#2878C7] cursor-pointer flex items-center gap-1.5"
                                                        >
                                                            <i className="fa-regular fa-file-lines" />
                                                            {att.file_name}
                                                        </button>
                                                        {isAgent && (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    deleteTicketAttachment(id, att.id).then(() => {
                                                                        toast.success("Attachment removed");
                                                                        loadData();
                                                                    })
                                                                }
                                                                className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                                            >
                                                                <i className="fa-solid fa-xmark" />
                                                            </button>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Tabs Container */}
                                <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-2xs overflow-hidden">
                                    <div className="px-4 border-b border-[#E2E8F0] bg-[#F6F8FB] flex items-center gap-1 overflow-x-auto">
                                        {[
                                            { key: "conversation", label: `Conversation (${ticket.comments?.length || 0})`, icon: "fa-comments" },
                                            { key: "tasks", label: `Linked Tasks & Project (${ticket.linkedTasks?.length || 0})`, icon: "fa-list-check" },
                                            { key: "audit", label: `Audit Trail (${ticket.auditLogs?.length || 0})`, icon: "fa-clock-rotate-left" }
                                        ].map((tab) => (
                                            <button
                                                key={tab.key}
                                                onClick={() => setActiveTab(tab.key)}
                                                className={`px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                                                    activeTab === tab.key
                                                        ? "border-[#2878C7] text-[#17365D] bg-white"
                                                        : "border-transparent text-[#5B6573] hover:text-[#17212F]"
                                                }`}
                                            >
                                                <i className={`fa-solid ${tab.icon} mr-1.5`} />
                                                {tab.label}
                                            </button>
                                        ))}
                                    </div>

                                    {/* TAB 1: CONVERSATION & REPLY COMPOSER */}
                                    {activeTab === "conversation" && (
                                        <div className="p-5 space-y-5">
                                            {/* Comments Feed */}
                                            <div className="space-y-3.5">
                                                {ticket.comments?.length === 0 ? (
                                                    <p className="text-xs text-[#94A3B8] text-center py-4">
                                                        No replies or internal notes yet.
                                                    </p>
                                                ) : (
                                                    ticket.comments.map((c) => {
                                                        const isInternal = c.visibility === "internal_note";
                                                        return (
                                                            <div
                                                                key={c.id}
                                                                className={`p-4 rounded-xl border ${
                                                                    isInternal
                                                                        ? "bg-amber-50/70 border-amber-200"
                                                                        : "bg-[#F6F8FB] border-[#E2E8F0]"
                                                                }`}
                                                            >
                                                                <div className="flex items-center justify-between gap-2 mb-2">
                                                                    <div className="flex items-center gap-2">
                                                                        <span className="w-7 h-7 rounded-full bg-[#17365D] text-white text-[11px] font-bold flex items-center justify-center">
                                                                            {(c.author_name || "U")[0].toUpperCase()}
                                                                        </span>
                                                                        <div>
                                                                            <span className="text-xs font-bold text-[#17212F]">{c.author_name}</span>
                                                                            <span className="text-[11px] text-[#5B6573] ml-2">
                                                                                {new Date(c.created_at).toLocaleString()}
                                                                            </span>
                                                                        </div>
                                                                    </div>
                                                                    <div className="flex items-center gap-1.5">
                                                                        {Boolean(c.is_resolution) && (
                                                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                                                                                Resolution
                                                                            </span>
                                                                        )}
                                                                        <span
                                                                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                                                isInternal
                                                                                    ? "bg-amber-200/80 text-amber-900"
                                                                                    : "bg-blue-100 text-[#2878C7]"
                                                                            }`}
                                                                        >
                                                                            {isInternal ? (
                                                                                <>
                                                                                    <i className="fa-solid fa-lock mr-1" />
                                                                                    Internal Note (Agents Only)
                                                                                </>
                                                                            ) : (
                                                                                "Requester-Visible Reply"
                                                                            )}
                                                                        </span>
                                                                    </div>
                                                                </div>
                                                                <p className="text-xs sm:text-sm text-[#17212F] whitespace-pre-wrap">{c.body}</p>
                                                                {c.attachments?.length > 0 && (
                                                                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                                                                        {c.attachments.map((att) => (
                                                                            <button
                                                                                key={att.id}
                                                                                type="button"
                                                                                onClick={() => openAttachmentPreview(att)}
                                                                                className="px-2.5 py-1 rounded bg-white border border-[#E2E8F0] text-[11px] font-medium text-[#2878C7] hover:underline cursor-pointer"
                                                                            >
                                                                                <i className="fa-solid fa-paperclip mr-1" />
                                                                                {att.file_name}
                                                                            </button>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        );
                                                    })
                                                )}
                                            </div>

                                            {/* Reply / Internal Note Composer */}
                                            {ticket.status !== "merged" && (
                                                <form onSubmit={handlePostComment} className="pt-4 border-t border-[#E2E8F0] space-y-3">
                                                    {isAgent && (
                                                        <div className="flex items-center gap-2">
                                                            <button
                                                                type="button"
                                                                onClick={() => setReplyVisibility("public_reply")}
                                                                className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                                                                    replyVisibility === "public_reply"
                                                                        ? "bg-[#17365D] text-white border-[#17365D]"
                                                                        : "bg-white text-[#5B6573] border-[#E2E8F0]"
                                                                }`}
                                                            >
                                                                <i className="fa-solid fa-reply mr-1.5" />
                                                                Public Reply (Requester-Visible)
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setReplyVisibility("internal_note")}
                                                                className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                                                                    replyVisibility === "internal_note"
                                                                        ? "bg-amber-500 text-white border-amber-500"
                                                                        : "bg-white text-[#5B6573] border-[#E2E8F0]"
                                                                }`}
                                                            >
                                                                <i className="fa-solid fa-lock mr-1.5" />
                                                                Internal Note (Hidden from Requester)
                                                            </button>
                                                        </div>
                                                    )}

                                                    <textarea
                                                        rows={4}
                                                        value={replyBody}
                                                        onChange={(e) => setReplyBody(e.target.value)}
                                                        placeholder={
                                                            replyVisibility === "internal_note"
                                                                ? "Write an internal private note for support agents only..."
                                                                : "Write a reply visible to the requester..."
                                                        }
                                                        className={`w-full p-3 text-sm rounded-xl border focus:outline-none ${
                                                            replyVisibility === "internal_note"
                                                                ? "bg-amber-50/40 border-amber-300 focus:border-amber-500"
                                                                : "bg-white border-[#E2E8F0] focus:border-[#2878C7]"
                                                        }`}
                                                    />

                                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                                        <div className="flex items-center gap-3 flex-wrap">
                                                            <label className="text-xs font-semibold text-[#2878C7] hover:underline cursor-pointer">
                                                                <i className="fa-solid fa-paperclip mr-1" />
                                                                Attach Files ({replyFiles.length})
                                                                <input
                                                                    type="file"
                                                                    multiple
                                                                    onChange={(e) => setReplyFiles(Array.from(e.target.files || []))}
                                                                    className="hidden"
                                                                />
                                                            </label>

                                                            {isAgent && replyVisibility === "public_reply" && !["resolved", "closed"].includes(ticket.status) && (
                                                                <label className="flex items-center gap-1.5 text-xs font-semibold text-[#17212F] cursor-pointer">
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={markResolvedOnReply}
                                                                        onChange={(e) => setMarkResolvedOnReply(e.target.checked)}
                                                                        className="rounded border-slate-300"
                                                                    />
                                                                    Mark ticket as Resolved
                                                                </label>
                                                            )}
                                                        </div>

                                                        <button
                                                            type="submit"
                                                            disabled={postingReply}
                                                            className={`px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-60 ${
                                                                replyVisibility === "internal_note"
                                                                    ? "bg-amber-600 hover:bg-amber-700"
                                                                    : "bg-[#17365D] hover:bg-[#102642]"
                                                            }`}
                                                        >
                                                            {postingReply
                                                                ? "Sending..."
                                                                : replyVisibility === "internal_note"
                                                                ? "Save Internal Note"
                                                                : "Send Reply"}
                                                        </button>
                                                    </div>
                                                </form>
                                            )}
                                        </div>
                                    )}

                                    {/* TAB 2: LINKED TASKS & PROJECT */}
                                    {activeTab === "tasks" && (
                                        <div className="p-5 space-y-4">
                                            <div className="flex items-center justify-between flex-wrap gap-2">
                                                <div>
                                                    <h3 className="text-sm font-bold text-[#17212F]">Ticket-to-Task &amp; Project Links</h3>
                                                    <p className="text-xs text-[#5B6573]">
                                                        Track engineering or operational follow-up tasks linked to {ticket.ticket_code}.
                                                    </p>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setNewTaskTitle(`[${ticket.ticket_code}] ${ticket.subject}`);
                                                        setNewTaskProjectId(ticket.project_id ? String(ticket.project_id) : "");
                                                        setNewTaskPriority(ticket.priority || "medium");
                                                        setTaskModalOpen(true);
                                                    }}
                                                    className="px-3 py-1.5 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                                                >
                                                    <i className="fa-solid fa-plus mr-1" />
                                                    Create Linked Task
                                                </button>
                                            </div>

                                            {ticket.project_id && (
                                                <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-200 flex items-center justify-between text-xs">
                                                    <span>
                                                        <i className="fa-solid fa-diagram-project mr-1.5 text-[#2878C7]" />
                                                        Linked Project:{" "}
                                                        <Link to={`/projects/${ticket.project_id}`} className="font-bold text-[#17365D] hover:underline">
                                                            {ticket.project_code} — {ticket.project_name}
                                                        </Link>
                                                    </span>
                                                </div>
                                            )}

                                            {ticket.linkedTasks?.length === 0 ? (
                                                <p className="text-xs text-[#94A3B8] text-center py-6">
                                                    No tasks linked to this ticket yet.
                                                </p>
                                            ) : (
                                                <div className="divide-y divide-[#EDF2F7] border border-[#E2E8F0] rounded-xl">
                                                    {ticket.linkedTasks.map((tk) => (
                                                        <div key={tk.id} className="p-3 flex items-center justify-between gap-3 text-xs">
                                                            <div className="min-w-0">
                                                                <div className="flex items-center gap-2">
                                                                    <span className="font-mono font-bold text-[#2878C7]">{tk.task_code}</span>
                                                                    <span className="px-2 py-0.5 rounded bg-slate-100 text-[#17212F] font-semibold capitalize">
                                                                        {String(tk.status).replace(/_/g, " ")}
                                                                    </span>
                                                                </div>
                                                                <p className="font-semibold text-[#17212F] truncate mt-0.5">{tk.title}</p>
                                                                {tk.project_name && (
                                                                    <p className="text-[11px] text-[#5B6573]">Project: {tk.project_code} — {tk.project_name}</p>
                                                                )}
                                                            </div>
                                                            <div className="flex items-center gap-2 shrink-0">
                                                                <Link to="/tasks" className="text-[#2878C7] font-semibold hover:underline">
                                                                    Open Tasks
                                                                </Link>
                                                                {isAgent && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            unlinkTicketTask(id, tk.id).then(() => {
                                                                                toast.success("Task unlinked");
                                                                                loadData();
                                                                            })
                                                                        }
                                                                        className="text-rose-500 hover:text-rose-700 cursor-pointer"
                                                                        title="Unlink task"
                                                                    >
                                                                        <i className="fa-solid fa-link-slash" />
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* TAB 3: AUDIT TRAIL */}
                                    {activeTab === "audit" && (
                                        <div className="p-5">
                                            {ticket.auditLogs?.length === 0 ? (
                                                <p className="text-xs text-[#94A3B8] text-center py-6">No audit entries recorded.</p>
                                            ) : (
                                                <div className="space-y-3">
                                                    {ticket.auditLogs.map((log) => (
                                                        <div key={log.id} className="flex items-start gap-3 text-xs border-b border-[#EDF2F7] pb-3 last:border-b-0">
                                                            <div className="w-7 h-7 rounded-full bg-slate-100 text-[#17365D] flex items-center justify-center shrink-0 mt-0.5">
                                                                <i className="fa-solid fa-clock-rotate-left text-[11px]" />
                                                            </div>
                                                            <div className="min-w-0 flex-1">
                                                                <p className="font-semibold text-[#17212F]">{log.description}</p>
                                                                <p className="text-[11px] text-[#5B6573] mt-0.5">
                                                                    {log.actor_name || "System Automation"} • {new Date(log.created_at).toLocaleString()} •{" "}
                                                                    <span className="font-mono uppercase text-[10px]">{log.action}</span>
                                                                </p>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Right 4 Cols: Properties, SLA Info, Cited KB, KB Resolution Assistant */}
                            <div className="lg:col-span-4 space-y-4">
                                {/* Ticket Properties Card */}
                                <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 shadow-2xs space-y-3.5 text-xs">
                                    <h3 className="text-sm font-bold text-[#17212F] border-b border-[#EDF2F7] pb-2">
                                        Ticket Details
                                    </h3>

                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Status</label>
                                            <select
                                                disabled={!isAgent || ticket.status === "merged"}
                                                value={ticket.status}
                                                onChange={(e) => handleFieldUpdate({ status: e.target.value })}
                                                className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg bg-white disabled:bg-slate-50"
                                            >
                                                <option value="open">Open</option>
                                                <option value="in_progress">In Progress</option>
                                                <option value="pending_requester">Pending Requester</option>
                                                <option value="escalated">Escalated</option>
                                                <option value="resolved">Resolved</option>
                                                <option value="closed">Closed</option>
                                                {ticket.status === "merged" && <option value="merged">Merged</option>}
                                            </select>
                                        </div>

                                        <div>
                                            <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Priority</label>
                                            <select
                                                disabled={!isAgent}
                                                value={ticket.priority}
                                                onChange={(e) => handleFieldUpdate({ priority: e.target.value })}
                                                className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg bg-white disabled:bg-slate-50"
                                            >
                                                <option value="low">Low</option>
                                                <option value="medium">Medium</option>
                                                <option value="high">High</option>
                                                <option value="urgent">Urgent</option>
                                            </select>
                                        </div>
                                    </div>

                                    <div>
                                        <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Queue</label>
                                        <select
                                            disabled={!isAgent}
                                            value={ticket.queue_id || ""}
                                            onChange={(e) => handleFieldUpdate({ queue_id: e.target.value ? Number(e.target.value) : null })}
                                            className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg bg-white disabled:bg-slate-50"
                                        >
                                            <option value="">Unrouted</option>
                                            {metadata.queues.map((q) => (
                                                <option key={q.id} value={q.id}>{q.name}</option>
                                            ))}
                                        </select>
                                    </div>

                                    <div>
                                        <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Assignee</label>
                                        <select
                                            disabled={!isAgent}
                                            value={ticket.assignee_id || ""}
                                            onChange={(e) => handleFieldUpdate({ assignee_id: e.target.value ? Number(e.target.value) : null })}
                                            className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg bg-white disabled:bg-slate-50"
                                        >
                                            <option value="">Unassigned</option>
                                            {metadata.users.map((u) => (
                                                <option key={u.id} value={u.id}>{u.name}</option>
                                            ))}
                                        </select>
                                    </div>

                                    <div>
                                        <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Category</label>
                                        <select
                                            disabled={!isAgent}
                                            value={ticket.category_id || ""}
                                            onChange={(e) => handleFieldUpdate({ category_id: e.target.value ? Number(e.target.value) : null })}
                                            className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg bg-white disabled:bg-slate-50"
                                        >
                                            <option value="">Uncategorized</option>
                                            {metadata.categories.map((c) => (
                                                <option key={c.id} value={c.id}>{c.name}</option>
                                            ))}
                                        </select>
                                    </div>

                                    <div>
                                        <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Linked Project</label>
                                        <select
                                            disabled={!isAgent}
                                            value={ticket.project_id || ""}
                                            onChange={(e) => handleFieldUpdate({ project_id: e.target.value ? Number(e.target.value) : null })}
                                            className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg bg-white disabled:bg-slate-50"
                                        >
                                            <option value="">None</option>
                                            {metadata.projects.map((p) => (
                                                <option key={p.id} value={p.id}>{p.code} — {p.name}</option>
                                            ))}
                                        </select>
                                    </div>

                                    {/* Labels */}
                                    <div>
                                        <label className="block text-[11px] font-bold text-[#5B6573] mb-1.5">Labels</label>
                                        <div className="flex flex-wrap gap-1.5">
                                            {metadata.labels.map((lbl) => {
                                                const active = (ticket.labels || []).some((l) => l.id === lbl.id);
                                                return (
                                                    <button
                                                        key={lbl.id}
                                                        type="button"
                                                        disabled={!isAgent}
                                                        onClick={() => toggleLabel(lbl.id)}
                                                        className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                                                            isAgent ? "cursor-pointer" : "cursor-default"
                                                        }`}
                                                        style={{
                                                            backgroundColor: active ? lbl.color : `${lbl.color}15`,
                                                            borderColor: lbl.color,
                                                            color: active ? "#FFFFFF" : lbl.color
                                                        }}
                                                    >
                                                        {lbl.name}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    {/* SLA Target Summary */}
                                    <div className="pt-3 border-t border-[#EDF2F7] space-y-1.5">
                                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#5B6573]">
                                            SLA Policy: {ticket.sla_policy_name || "Standard"}
                                        </p>
                                        <div className="flex justify-between text-[11px]">
                                            <span className="text-[#5B6573]">First Response Due:</span>
                                            <span className="font-semibold text-[#17212F]">
                                                {ticket.first_response_at
                                                    ? "Responded"
                                                    : ticket.first_response_due_at
                                                    ? new Date(ticket.first_response_due_at).toLocaleString()
                                                    : "—"}
                                            </span>
                                        </div>
                                        <div className="flex justify-between text-[11px]">
                                            <span className="text-[#5B6573]">Resolution Due:</span>
                                            <span className="font-semibold text-[#17212F]">
                                                {ticket.resolution_due_at ? new Date(ticket.resolution_due_at).toLocaleString() : "—"}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                {/* Cited KB Resolution Articles */}
                                {canUseKb && ticket.linkedKbArticles?.length > 0 && (
                                    <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 shadow-2xs space-y-2">
                                        <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B6573]">
                                            Cited KB Articles
                                        </h3>
                                        {ticket.linkedKbArticles.map((kb) => (
                                            <div key={kb.link_id} className="flex items-center justify-between gap-2 text-xs p-2 rounded-lg bg-[#F6F8FB] border border-[#E2E8F0]">
                                                <Link to={`/knowledge/articles/${kb.article_id}`} className="font-semibold text-[#2878C7] hover:underline truncate">
                                                    {kb.title}
                                                </Link>
                                                {isAgent && (
                                                    <button
                                                        type="button"
                                                        onClick={() => unlinkTicketKbArticle(id, kb.article_id).then(loadData)}
                                                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                                    >
                                                        <i className="fa-solid fa-xmark" />
                                                    </button>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {/* KB Suggestions for Resolution */}
                                {isAgent && canUseKb && (
                                    <TicketKbSuggestionsPanel
                                        mode="resolve"
                                        subject={ticket.subject}
                                        description={ticket.description}
                                        categoryName={ticket.category_name || ""}
                                        linkedArticleIds={linkedKbIds}
                                        onInsertLinkToReply={(art, url) => {
                                            setReplyBody((prev) => `${prev ? `${prev}\n\n` : ""}Helpful guide: ${art.title}\n${url}`);
                                            setReplyVisibility("public_reply");
                                        }}
                                        onAttachResolutionArticle={handleAttachKbArticle}
                                    />
                                )}
                            </div>
                        </div>
                    </>
                )}
            </TicketStateWrapper>

            {/* File Preview Modal */}
            {previewFile && <FilePreviewModal file={previewFile} canDownload={true} onClose={() => setPreviewFile(null)} />}

            {/* Escalate Modal */}
            {escalateModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleEscalateSubmit} className="bg-white rounded-2xl border border-[#E2E8F0] max-w-md w-full p-5 space-y-4 shadow-2xl">
                        <h3 className="text-base font-bold text-[#17212F]">Escalate Ticket {ticket?.ticket_code}</h3>
                        <div>
                            <label className="block text-xs font-bold text-[#17212F] mb-1">Escalate To (Optional)</label>
                            <select
                                value={escalateTargetId}
                                onChange={(e) => setEscalateTargetId(e.target.value)}
                                className="w-full px-3 py-2 text-xs border border-[#E2E8F0] rounded-lg"
                            >
                                <option value="">Auto-resolve Queue Lead / Dept Head</option>
                                {metadata.users.map((u) => (
                                    <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-[#17212F] mb-1">Escalation Reason</label>
                            <textarea
                                rows={3}
                                value={escalateReason}
                                onChange={(e) => setEscalateReason(e.target.value)}
                                placeholder="Why is this ticket being escalated?"
                                className="w-full px-3 py-2 text-xs border border-[#E2E8F0] rounded-lg"
                            />
                        </div>
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setEscalateModalOpen(false)} className="px-3.5 py-1.5 rounded-lg border border-[#E2E8F0] text-xs font-semibold cursor-pointer">
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer">
                                Confirm Escalation
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Merge / Duplicate Modal */}
            {mergeModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleMergeSubmit} className="bg-white rounded-2xl border border-[#E2E8F0] max-w-lg w-full p-5 space-y-4 shadow-2xl">
                        <h3 className="text-base font-bold text-[#17212F]">Merge or Mark Duplicate</h3>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={() => setMergeMode("merge")}
                                className={`flex-1 py-2 rounded-lg text-xs font-bold border cursor-pointer ${
                                    mergeMode === "merge" ? "bg-[#17365D] text-white border-[#17365D]" : "bg-white text-[#5B6573] border-[#E2E8F0]"
                                }`}
                            >
                                Merge into Primary Ticket
                            </button>
                            <button
                                type="button"
                                onClick={() => setMergeMode("duplicate")}
                                className={`flex-1 py-2 rounded-lg text-xs font-bold border cursor-pointer ${
                                    mergeMode === "duplicate" ? "bg-[#17365D] text-white border-[#17365D]" : "bg-white text-[#5B6573] border-[#E2E8F0]"
                                }`}
                            >
                                Mark as Duplicate
                            </button>
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-[#17212F] mb-1">Find Target Ticket</label>
                            <input
                                type="text"
                                value={mergeSearch}
                                onChange={(e) => setMergeSearch(e.target.value)}
                                placeholder="Search by code or subject..."
                                className="w-full px-3 py-2 text-xs border border-[#E2E8F0] rounded-lg mb-2"
                            />
                            <div className="max-h-40 overflow-y-auto border border-[#E2E8F0] rounded-lg divide-y divide-[#EDF2F7]">
                                {mergeCandidates.map((c) => (
                                    <label key={c.id} className="flex items-center gap-2.5 p-2.5 text-xs hover:bg-[#F6F8FB] cursor-pointer">
                                        <input
                                            type="radio"
                                            name="targetTicket"
                                            checked={String(selectedTargetTicketId) === String(c.id)}
                                            onChange={() => setSelectedTargetTicketId(String(c.id))}
                                        />
                                        <span className="font-mono font-bold text-[#2878C7]">{c.ticket_code}</span>
                                        <span className="truncate text-[#17212F] flex-1">{c.subject}</span>
                                    </label>
                                ))}
                                {mergeCandidates.length === 0 && (
                                    <p className="p-3 text-xs text-[#94A3B8] text-center">No matching tickets found.</p>
                                )}
                            </div>
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-[#17212F] mb-1">Notes</label>
                            <input
                                type="text"
                                value={mergeReason}
                                onChange={(e) => setMergeReason(e.target.value)}
                                placeholder="Reason for merge or duplicate link..."
                                className="w-full px-3 py-2 text-xs border border-[#E2E8F0] rounded-lg"
                            />
                        </div>

                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setMergeModalOpen(false)} className="px-3.5 py-1.5 rounded-lg border border-[#E2E8F0] text-xs font-semibold cursor-pointer">
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer">
                                {mergeMode === "merge" ? "Merge Tickets" : "Mark Duplicate"}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Reopen Modal */}
            {reopenModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleReopenSubmit} className="bg-white rounded-2xl border border-[#E2E8F0] max-w-md w-full p-5 space-y-4 shadow-2xl">
                        <h3 className="text-base font-bold text-[#17212F]">Reopen {ticket?.ticket_code}</h3>
                        <p className="text-xs text-[#5B6573]">
                            Reopening resets the ticket to active status, increments the reopen counter, and refreshes the SLA target.
                        </p>
                        <textarea
                            rows={3}
                            required
                            value={reopenReason}
                            onChange={(e) => setReopenReason(e.target.value)}
                            placeholder="Explain why this issue needs further attention..."
                            className="w-full px-3 py-2 text-xs border border-[#E2E8F0] rounded-lg"
                        />
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setReopenModalOpen(false)} className="px-3.5 py-1.5 rounded-lg border border-[#E2E8F0] text-xs font-semibold cursor-pointer">
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold cursor-pointer">
                                Reopen Ticket
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Create Linked Task Modal */}
            {taskModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleCreateLinkedTask} className="bg-white rounded-2xl border border-[#E2E8F0] max-w-md w-full p-5 space-y-4 shadow-2xl">
                        <h3 className="text-base font-bold text-[#17212F]">Create Linked Task</h3>
                        <div>
                            <label className="block text-xs font-bold text-[#17212F] mb-1">Task Title</label>
                            <input
                                type="text"
                                required
                                value={newTaskTitle}
                                onChange={(e) => setNewTaskTitle(e.target.value)}
                                className="w-full px-3 py-2 text-xs border border-[#E2E8F0] rounded-lg"
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] mb-1">Project</label>
                                <select
                                    value={newTaskProjectId}
                                    onChange={(e) => setNewTaskProjectId(e.target.value)}
                                    className="w-full px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-lg"
                                >
                                    <option value="">No Project</option>
                                    {metadata.projects.map((p) => (
                                        <option key={p.id} value={p.id}>{p.code} — {p.name}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] mb-1">Priority</label>
                                <select
                                    value={newTaskPriority}
                                    onChange={(e) => setNewTaskPriority(e.target.value)}
                                    className="w-full px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-lg"
                                >
                                    <option value="low">Low</option>
                                    <option value="medium">Medium</option>
                                    <option value="high">High</option>
                                    <option value="urgent">Urgent</option>
                                </select>
                            </div>
                        </div>
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setTaskModalOpen(false)} className="px-3.5 py-1.5 rounded-lg border border-[#E2E8F0] text-xs font-semibold cursor-pointer">
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer">
                                Create &amp; Link Task
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
