import { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import DOMPurify from "dompurify";
import {
    ArrowLeft,
    Reply,
    ListChecks,
    Ticket,
    BookOpen,
    Download,
    CheckCircle2,
    Sparkles,
    Archive,
    ExternalLink
} from "lucide-react";
import toast from "react-hot-toast";
import {
    getMailMessageDetail,
    getMailKbSuggestions,
    confirmMailAction,
    getMailAttachmentBlob,
    updateMailMessageState
} from "../../api/mailApi";
import {
    MailModuleNav,
    MailLoadingSkeleton,
    MailErrorState
} from "./MailSharedComponents";

export default function MessageDetailPage() {
    const { connectionId, messageId } = useParams();
    const navigate = useNavigate();

    const [message, setMessage] = useState(null);
    const [capabilities, setCapabilities] = useState({});
    const [kbSuggestions, setKbSuggestions] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    // User-confirmed modal state
    const [confirmModal, setConfirmModal] = useState(null); // { type: 'CREATE_TASK' | 'CREATE_TICKET' | 'CREATE_KB_DRAFT', title, description, priority }
    const [submittingAction, setSubmittingAction] = useState(false);

    const loadDetail = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const [detRes, kbRes] = await Promise.all([
                getMailMessageDetail(connectionId, messageId),
                getMailKbSuggestions(connectionId, messageId).catch(() => ({ data: { suggestions: [] } }))
            ]);
            setMessage(detRes.data?.message || null);
            setCapabilities(detRes.data?.capabilities || {});
            setKbSuggestions(kbRes.data?.suggestions || []);
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load email details.");
        } finally {
            setLoading(false);
        }
    }, [connectionId, messageId]);

    useEffect(() => {
        const t = setTimeout(() => {
            loadDetail();
        }, 0);
        return () => clearTimeout(t);
    }, [loadDetail]);

    const openActionModal = (type) => {
        if (!message) return;
        setConfirmModal({
            type,
            title: message.subject || "",
            description: message.body_text || message.snippet || "",
            priority: "medium"
        });
    };

    const handleConfirmAction = async (e) => {
        e.preventDefault();
        if (!confirmModal) return;
        setSubmittingAction(true);
        try {
            const payload =
                confirmModal.type === "CREATE_TICKET"
                    ? { subject: confirmModal.title, description: confirmModal.description, priority: confirmModal.priority }
                    : confirmModal.type === "CREATE_KB_DRAFT"
                    ? { title: confirmModal.title, summary: confirmModal.description.slice(0, 240), content_html: `<p>${confirmModal.description}</p>` }
                    : { title: confirmModal.title, description: confirmModal.description, priority: confirmModal.priority };

            const res = await confirmMailAction(connectionId, messageId, confirmModal.type, payload);
            toast.success(
                confirmModal.type === "CREATE_TASK"
                    ? `Created Task ${res.data?.entity?.task_code}`
                    : confirmModal.type === "CREATE_TICKET"
                    ? `Created Ticket ${res.data?.entity?.ticket_code}`
                    : `Created KB Draft "${res.data?.entity?.title}"`
            );
            setConfirmModal(null);
            await loadDetail();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to execute action.");
        } finally {
            setSubmittingAction(false);
        }
    };

    const handleDownloadAttachment = async (att) => {
        try {
            const res = await getMailAttachmentBlob(connectionId, message.id, att.id);
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement("a");
            link.href = url;
            link.download = att.filename;
            link.click();
            window.URL.revokeObjectURL(url);
        } catch {
            toast.error("Failed to download attachment.");
        }
    };

    const handleArchive = async () => {
        try {
            await updateMailMessageState(connectionId, message.id, { isArchived: true });
            toast.success("Message archived.");
            navigate("/mail");
        } catch (err) {
            toast.error(err.response?.data?.message || "Archive failed.");
        }
    };

    const sanitizedHtml = message?.body_html_sanitized
        ? DOMPurify.sanitize(message.body_html_sanitized, { FORBID_TAGS: ["script", "iframe", "object", "embed"] })
        : "";

    return (
        <div className="min-h-screen bg-[#F6F8FB]">
            <MailModuleNav screenId="MAIL-03" />
            <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                        onClick={() => navigate("/mail")}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B6573] hover:text-[#17212F] cursor-pointer"
                    >
                        <ArrowLeft className="w-4 h-4" /> Back to Unified Mailbox
                    </button>
                    {message && (
                        <div className="flex items-center gap-2">
                            <button
                                onClick={() =>
                                    navigate(
                                        `/mail/compose?connectionId=${connectionId}&to=${encodeURIComponent(
                                            message.from_email || ""
                                        )}&subject=${encodeURIComponent(`Re: ${message.subject || ""}`)}&inReplyTo=${encodeURIComponent(
                                            message.internet_message_id || ""
                                        )}`
                                    )
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2878C7] text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
                            >
                                <Reply className="w-3.5 h-3.5" /> Reply
                            </button>
                            <button
                                disabled={capabilities.supportsArchive === false}
                                onClick={handleArchive}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-[#17212F] hover:bg-[#F6F8FB] disabled:opacity-40 cursor-pointer"
                            >
                                <Archive className="w-3.5 h-3.5" /> Archive
                            </button>
                        </div>
                    )}
                </div>

                {loading ? (
                    <MailLoadingSkeleton rows={6} />
                ) : error ? (
                    <MailErrorState message={error} onRetry={loadDetail} />
                ) : message ? (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                        {/* Main Email Content */}
                        <div className="lg:col-span-8 bg-white border border-[#E2E8F0] rounded-xl shadow-sm overflow-hidden">
                            <div className="p-5 border-b border-[#E2E8F0] space-y-2">
                                <h1 className="text-lg font-bold text-[#17212F]">{message.subject}</h1>
                                <div className="text-xs text-[#5B6573] space-y-1">
                                    <p>
                                        <strong className="text-[#17212F]">From:</strong> {message.from_name} &lt;{message.from_email}&gt;
                                    </p>
                                    <p>
                                        <strong className="text-[#17212F]">To:</strong>{" "}
                                        {(message.to || []).map((a) => a.email).join(", ") || "—"}
                                    </p>
                                    {message.cc?.length > 0 && (
                                        <p>
                                            <strong className="text-[#17212F]">CC:</strong> {message.cc.map((a) => a.email).join(", ")}
                                        </p>
                                    )}
                                    <p>
                                        <strong className="text-[#17212F]">Timestamp:</strong>{" "}
                                        {new Date(message.received_at || message.sent_at).toLocaleString()}
                                    </p>
                                </div>
                            </div>

                            <div className="p-5 text-sm text-[#17212F]">
                                {sanitizedHtml ? (
                                    <div className="prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: sanitizedHtml }} />
                                ) : (
                                    <pre className="whitespace-pre-wrap font-sans text-xs">{message.body_text || "No body content."}</pre>
                                )}
                            </div>

                            {message.attachments?.length > 0 && (
                                <div className="p-4 border-t border-[#E2E8F0] bg-[#F6F8FB]">
                                    <p className="text-xs font-bold text-[#17365D] mb-2">
                                        Attachments ({message.attachments.length})
                                    </p>
                                    <div className="flex flex-wrap gap-2">
                                        {message.attachments.map((att) => (
                                            <button
                                                key={att.id}
                                                onClick={() => handleDownloadAttachment(att)}
                                                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-[#E2E8F0] text-xs font-medium text-[#17212F] hover:border-[#2878C7] cursor-pointer"
                                            >
                                                <Download className="w-3.5 h-3.5 text-[#2878C7]" />
                                                <span>{att.filename}</span>
                                                <span className="text-[10px] text-[#5B6573]">
                                                    ({Math.max(1, Math.round((att.size_bytes || 0) / 1024))} KB)
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Right Rail: User-Confirmed Actions & KB Suggestions */}
                        <aside className="lg:col-span-4 space-y-4">
                            <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 space-y-2.5">
                                <h3 className="text-xs font-bold uppercase tracking-wider text-[#17365D]">
                                    User-Confirmed Actions
                                </h3>
                                <p className="text-[11px] text-[#5B6573]">
                                    Review and confirm before creating linked records in Interlink.
                                </p>
                                <button
                                    onClick={() => openActionModal("CREATE_TASK")}
                                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#17212F] hover:bg-[#F6F8FB] cursor-pointer"
                                >
                                    <ListChecks className="w-4 h-4 text-emerald-600" />
                                    <span>Convert Email to Task</span>
                                </button>
                                <button
                                    onClick={() => openActionModal("CREATE_TICKET")}
                                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#17212F] hover:bg-[#F6F8FB] cursor-pointer"
                                >
                                    <Ticket className="w-4 h-4 text-[#2878C7]" />
                                    <span>Convert Email to Support Ticket</span>
                                </button>
                                <button
                                    onClick={() => openActionModal("CREATE_KB_DRAFT")}
                                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#17212F] hover:bg-[#F6F8FB] cursor-pointer"
                                >
                                    <BookOpen className="w-4 h-4 text-indigo-600" />
                                    <span>Draft Knowledge Base Article</span>
                                </button>

                                {message.action_links?.length > 0 && (
                                    <div className="pt-2 border-t border-[#E2E8F0] space-y-1.5">
                                        <p className="text-[11px] font-bold text-[#5B6573]">Confirmed Links</p>
                                        {message.action_links.map((lk) => (
                                            <div key={lk.id} className="flex items-center justify-between text-xs text-emerald-700 bg-emerald-50 px-2.5 py-1.5 rounded-lg">
                                                <span className="inline-flex items-center gap-1.5">
                                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                                    {lk.action_type.replace(/_/g, " ")} #{lk.target_entity_id}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Knowledge Base Article Suggestions */}
                            <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 space-y-2.5">
                                <div className="flex items-center gap-1.5">
                                    <Sparkles className="w-4 h-4 text-[#2878C7]" />
                                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#17365D]">
                                        Suggested Knowledge Articles
                                    </h3>
                                </div>
                                {kbSuggestions.length === 0 ? (
                                    <p className="text-xs text-[#5B6573]">No matching knowledge articles found for this subject.</p>
                                ) : (
                                    <div className="space-y-2">
                                        {kbSuggestions.map((art) => (
                                            <button
                                                key={art.id}
                                                onClick={() => navigate(`/knowledge/articles/${art.id}`)}
                                                className="w-full text-left p-2.5 rounded-lg border border-[#E2E8F0] hover:border-[#2878C7] transition cursor-pointer"
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-xs font-semibold text-[#17212F] truncate">{art.title}</span>
                                                    <ExternalLink className="w-3 h-3 text-[#2878C7] shrink-0" />
                                                </div>
                                                {art.summary && (
                                                    <p className="text-[11px] text-[#5B6573] line-clamp-2 mt-0.5">{art.summary}</p>
                                                )}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </aside>
                    </div>
                ) : null}
            </div>

            {/* Confirmation Modal */}
            {confirmModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form
                        onSubmit={handleConfirmAction}
                        className="bg-white border border-[#E2E8F0] rounded-xl shadow-xl max-w-lg w-full p-5 space-y-4"
                    >
                        <h3 className="text-sm font-bold text-[#17365D]">
                            Confirm: {confirmModal.type.replace(/_/g, " ")}
                        </h3>
                        <div>
                            <label className="block text-xs font-semibold text-[#5B6573] mb-1">Title / Subject</label>
                            <input
                                type="text"
                                required
                                value={confirmModal.title}
                                onChange={(e) => setConfirmModal({ ...confirmModal, title: e.target.value })}
                                className="w-full text-xs border border-[#E2E8F0] rounded-lg px-3 py-2"
                            />
                        </div>
                        {confirmModal.type !== "CREATE_KB_DRAFT" && (
                            <div>
                                <label className="block text-xs font-semibold text-[#5B6573] mb-1">Priority</label>
                                <select
                                    value={confirmModal.priority}
                                    onChange={(e) => setConfirmModal({ ...confirmModal, priority: e.target.value })}
                                    className="w-full text-xs border border-[#E2E8F0] rounded-lg px-3 py-2"
                                >
                                    <option value="low">Low</option>
                                    <option value="medium">Medium</option>
                                    <option value="high">High</option>
                                    <option value="urgent">Urgent</option>
                                </select>
                            </div>
                        )}
                        <div>
                            <label className="block text-xs font-semibold text-[#5B6573] mb-1">Description / Content</label>
                            <textarea
                                rows={5}
                                value={confirmModal.description}
                                onChange={(e) => setConfirmModal({ ...confirmModal, description: e.target.value })}
                                className="w-full text-xs border border-[#E2E8F0] rounded-lg px-3 py-2"
                            />
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button
                                type="button"
                                onClick={() => setConfirmModal(null)}
                                className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#5B6573] cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={submittingAction}
                                className="px-4 py-2 rounded-lg bg-[#2878C7] text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                            >
                                {submittingAction ? "Creating..." : "Confirm & Create"}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
