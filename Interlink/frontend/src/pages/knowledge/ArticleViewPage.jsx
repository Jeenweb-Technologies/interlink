import { useState, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { useParams, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
    getKbArticleById,
    getKbArticleVersion,
    restoreKbArticleVersion,
    archiveKbArticle,
    restoreKbArticle,
    submitKbFeedback,
    resolveKbFeedback,
    resolveKbStaleAlert,
    generateKbShareLink
} from "../../api/knowledgeBaseApi";
import {
    PriorityBadge,
    StatusBadge,
    VisibilityBadge,
    KbLoadingSkeleton,
    KbErrorState,
    KbPermissionDeniedState
} from "../../components/knowledge/kbConstants";
import KbEmailShareModal from "../../components/knowledge/KbEmailShareModal";

export default function ArticleViewPage() {
    const { id } = useParams();
    const navigate = useNavigate();

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);
    const [data, setData] = useState(null);

    // FAQ accordion state
    const [openFaqIndices, setOpenFaqIndices] = useState({});

    // Feedback form state
    const [selectedHelpful, setSelectedHelpful] = useState(null);
    const [reasonCode, setReasonCode] = useState("unclear");
    const [feedbackComment, setFeedbackComment] = useState("");
    const [submittingFb, setSubmittingFb] = useState(false);

    // Version history drawer
    const [showVersions, setShowVersions] = useState(false);
    const [inspectedVersion, setInspectedVersion] = useState(null);
    const [loadingVersion, setLoadingVersion] = useState(false);

    // Share via email modal
    const [showEmailModal, setShowEmailModal] = useState(false);

    const loadArticle = useCallback(async (trackView = true) => {
        try {
            setLoading(true);
            setError("");
            setPermissionDenied(false);
            const res = await getKbArticleById(id, trackView ? {} : { trackView: "false" });
            setData(res.data);
            if (res.data?.my_feedback) {
                setSelectedHelpful(Boolean(res.data.my_feedback.is_helpful));
                setReasonCode(res.data.my_feedback.reason_code || "unclear");
                setFeedbackComment(res.data.my_feedback.comment || "");
            }
            const faqLen = res.data?.article?.faq_items?.length || 0;
            if (faqLen > 0) {
                setOpenFaqIndices({ 0: true });
            }
        } catch (err) {
            if (err.response?.status === 403) {
                setPermissionDenied(true);
                setError(err.response?.data?.message || "");
            } else {
                setError(err.response?.data?.message || "Failed to load article.");
            }
        } finally {
            setLoading(false);
        }
    }, [id]);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadArticle();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadArticle]);

    const handleShareLink = async () => {
        try {
            const res = await generateKbShareLink(data.article.id, { channel: "copy_link" });
            await navigator.clipboard.writeText(res.data.shareUrl);
            toast.success(
                res.data.warning
                    ? "Permission-aware link copied. Restricted viewers will be blocked."
                    : "Share link copied to clipboard!"
            );
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to generate share link.");
        }
    };

    const handleFeedbackSubmit = async (isHelpful) => {
        setSelectedHelpful(isHelpful);
        if (isHelpful) {
            try {
                setSubmittingFb(true);
                const res = await submitKbFeedback(data.article.id, { is_helpful: true });
                toast.success(res.data?.message || "Feedback saved!");
                loadArticle(false);
            } catch (err) {
                toast.error(err.response?.data?.message || "Failed to submit feedback.");
            } finally {
                setSubmittingFb(false);
            }
        }
    };

    const handleSubmitNegativeFeedback = async (e) => {
        e.preventDefault();
        try {
            setSubmittingFb(true);
            const res = await submitKbFeedback(data.article.id, {
                is_helpful: false,
                reason_code: reasonCode,
                comment: feedbackComment.trim()
            });
            toast.success(res.data?.message || "Feedback recorded for owner review.");
            loadArticle(false);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to submit feedback.");
        } finally {
            setSubmittingFb(false);
        }
    };

    const handleInspectVersion = async (verNum) => {
        try {
            setLoadingVersion(true);
            const res = await getKbArticleVersion(data.article.id, verNum);
            setInspectedVersion(res.data.version);
        } catch {
            toast.error("Failed to load version snapshot.");
        } finally {
            setLoadingVersion(false);
        }
    };

    const handleRestoreVersion = async (verNum) => {
        try {
            const res = await restoreKbArticleVersion(data.article.id, verNum);
            toast.success(res.data?.message || `Restored v${verNum} as new draft.`);
            setShowVersions(false);
            setInspectedVersion(null);
            loadArticle(false);
        } catch (err) {
            toast.error(err.response?.data?.message || "Restore failed.");
        }
    };

    const handleArchiveToggle = async () => {
        try {
            if (data.article.status === "archived") {
                await restoreKbArticle(data.article.id);
                toast.success("Article restored to draft.");
            } else {
                await archiveKbArticle(data.article.id);
                toast.success("Article archived.");
            }
            loadArticle(false);
        } catch (err) {
            toast.error(err.response?.data?.message || "Action failed.");
        }
    };

    const handleMarkReviewed = async () => {
        try {
            const alertId = data.stale_alerts?.[0]?.id;
            if (alertId) {
                await resolveKbStaleAlert(alertId);
                toast.success("Article marked reviewed and review date extended.");
                loadArticle(false);
            } else {
                navigate(`/knowledge/editor/${data.article.id}`);
            }
        } catch {
            toast.error("Failed to mark reviewed.");
        }
    };

    if (loading) {
        return (
            <div className="p-6 max-w-6xl mx-auto">
                <KbLoadingSkeleton count={2} />
            </div>
        );
    }

    if (permissionDenied) {
        return <KbPermissionDeniedState message={error || undefined} onBack={() => navigate("/knowledge")} />;
    }

    if (error || !data?.article) {
        return (
            <div className="p-6 max-w-4xl mx-auto">
                <KbErrorState message={error || "Article not found."} onRetry={loadArticle} />
            </div>
        );
    }

    const { article, collections = [], feedback = [], versions = [], stale_alerts = [], capabilities = {} } = data;
    const toc = article.toc_json || [];

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6" data-screen-id="KB-02">
            <div className="max-w-7xl mx-auto space-y-5">
                {/* Top Breadcrumb & Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-[#5B6573]">
                        <button
                            type="button"
                            onClick={() => navigate("/knowledge")}
                            className="hover:text-[#2878C7] font-semibold cursor-pointer"
                        >
                            Knowledge Base
                        </button>
                        <span>/</span>
                        <button
                            type="button"
                            onClick={() =>
                                navigate(article.category_id ? `/knowledge/browse?categoryId=${article.category_id}` : "/knowledge/browse")
                            }
                            className="hover:text-[#2878C7] font-semibold cursor-pointer"
                        >
                            {article.category_name || "General"}
                        </button>
                        <span>/</span>
                        <span className="text-[#17212F] font-bold truncate max-w-xs">{article.title}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={handleShareLink}
                            className="px-3 py-1.5 rounded-xl bg-white border border-[#E2E8F0] hover:border-[#2878C7] text-xs font-bold text-[#17212F] cursor-pointer"
                        >
                            <i className="fa-solid fa-link mr-1.5 text-[#2878C7]"></i>
                            Share Link
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowEmailModal(true)}
                            className="px-3 py-1.5 rounded-xl bg-white border border-[#E2E8F0] hover:border-[#2878C7] text-xs font-bold text-[#17212F] cursor-pointer"
                        >
                            <i className="fa-solid fa-envelope mr-1.5 text-[#2878C7]"></i>
                            Email
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowVersions(true)}
                            className="px-3 py-1.5 rounded-xl bg-white border border-[#E2E8F0] hover:border-[#2878C7] text-xs font-bold text-[#17212F] cursor-pointer"
                        >
                            <i className="fa-solid fa-clock-rotate-left mr-1.5 text-slate-500"></i>
                            Versions ({versions.length})
                        </button>
                        {capabilities.canEdit && (
                            <>
                                <button
                                    type="button"
                                    onClick={() => navigate(`/knowledge/editor/${article.id}`)}
                                    className="px-3.5 py-1.5 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold cursor-pointer"
                                >
                                    <i className="fa-solid fa-pen mr-1.5"></i>
                                    Edit
                                </button>
                                <button
                                    type="button"
                                    onClick={handleArchiveToggle}
                                    className="px-3 py-1.5 rounded-xl bg-white border border-[#E2E8F0] hover:border-amber-400 text-xs font-bold text-[#5B6573] cursor-pointer"
                                >
                                    {article.status === "archived" ? "Restore" : "Archive"}
                                </button>
                            </>
                        )}
                    </div>
                </div>

                {/* Stale Content Banner */}
                {(article.is_stale || article.is_review_due_soon || stale_alerts.length > 0) && (
                    <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <i className="fa-solid fa-triangle-exclamation text-amber-600 text-base"></i>
                            <div>
                                <p className="text-xs font-bold text-amber-900">
                                    {article.is_stale ? "Stale Content Warning — Scheduled Review Overdue" : "Review Due Soon"}
                                </p>
                                <p className="text-[11px] text-amber-800">
                                    {stale_alerts[0]?.message ||
                                        `Scheduled review date: ${article.next_review_date ? new Date(article.next_review_date).toLocaleDateString() : "N/A"}. Owner: ${article.owner_name}`}
                                </p>
                            </div>
                        </div>
                        {capabilities.canEdit && (
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={handleMarkReviewed}
                                    className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                                >
                                    Mark Reviewed
                                </button>
                                <button
                                    type="button"
                                    onClick={() => navigate(`/knowledge/editor/${article.id}`)}
                                    className="px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-amber-900 text-xs font-bold cursor-pointer"
                                >
                                    Update Article
                                </button>
                            </div>
                        )}
                    </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    {/* Main Article Body */}
                    <article className="lg:col-span-9 space-y-5">
                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 sm:p-8 space-y-5 shadow-2xs">
                            <div className="space-y-3 border-b border-[#E2E8F0] pb-5">
                                <div className="flex flex-wrap items-center gap-2">
                                    <StatusBadge status={article.status} />
                                    <PriorityBadge priority={article.priority} />
                                    <VisibilityBadge visibility={article.visibility} />
                                    {article.article_type === "faq" && (
                                        <span className="px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200 text-[11px] font-bold">
                                            FAQ
                                        </span>
                                    )}
                                    <span className="text-[11px] font-mono text-[#5B6573] ml-auto">
                                        v{article.displayed_version || article.current_version}
                                    </span>
                                </div>

                                <h1 className="text-2xl sm:text-3xl font-extrabold text-[#17212F] leading-tight">
                                    {article.title}
                                </h1>

                                {article.summary && (
                                    <p className="text-sm text-[#5B6573] leading-relaxed">{article.summary}</p>
                                )}

                                <div className="flex flex-wrap items-center gap-4 text-xs text-[#5B6573] pt-1">
                                    <span>
                                        <i className="fa-regular fa-user mr-1.5 text-[#2878C7]"></i>
                                        Owner: <strong className="text-[#17212F]">{article.owner_name}</strong>
                                    </span>
                                    <span>
                                        <i className="fa-regular fa-calendar-check mr-1.5 text-emerald-600"></i>
                                        Review Date:{" "}
                                        <strong className="text-[#17212F]">
                                            {article.next_review_date ? new Date(article.next_review_date).toLocaleDateString() : "Not set"}
                                        </strong>
                                    </span>
                                    <span>
                                        <i className="fa-regular fa-eye mr-1.5"></i>
                                        {article.view_count || 0} views
                                    </span>
                                    <span>
                                        Updated {new Date(article.updated_at).toLocaleDateString()}
                                    </span>
                                </div>

                                {(article.labels?.length > 0 || article.tags?.length > 0 || collections.length > 0) && (
                                    <div className="flex flex-wrap gap-1.5 pt-2">
                                        {(article.labels || []).map((lbl, idx) => (
                                            <span
                                                key={`lbl-${idx}`}
                                                className="px-2.5 py-0.5 rounded-full text-[11px] font-bold text-white"
                                                style={{ backgroundColor: lbl.color || "#17365D" }}
                                            >
                                                {lbl.name || lbl}
                                            </span>
                                        ))}
                                        {(article.tags || []).map((t, idx) => (
                                            <button
                                                key={`tag-${idx}`}
                                                type="button"
                                                onClick={() => navigate(`/knowledge/browse?tag=${encodeURIComponent(t)}`)}
                                                className="px-2.5 py-0.5 rounded-full bg-[#F6F8FB] border border-[#E2E8F0] hover:border-[#2878C7] text-[11px] font-semibold text-[#5B6573] cursor-pointer"
                                            >
                                                #{t}
                                            </button>
                                        ))}
                                        {collections.map((col) => (
                                            <button
                                                key={col.id}
                                                type="button"
                                                onClick={() => navigate(`/knowledge/browse?collectionId=${col.id}`)}
                                                className="px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[11px] font-bold text-[#17365D] cursor-pointer"
                                            >
                                                <i className="fa-solid fa-layer-group mr-1 text-[10px]"></i>
                                                {col.name}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Rich HTML Content */}
                            {article.content_html && (
                                <div
                                    className="prose prose-slate max-w-none text-sm text-[#17212F] leading-relaxed [&_h1]:text-xl [&_h1]:font-extrabold [&_h1]:text-[#17365D] [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-[#17365D] [&_h2]:mt-5 [&_h3]:text-base [&_h3]:font-bold [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
                                    dangerouslySetInnerHTML={{ __html: article.content_html }}
                                />
                            )}

                            {/* FAQ Accordion Items */}
                            {article.article_type === "faq" && Array.isArray(article.faq_items) && article.faq_items.length > 0 && (
                                <div className="space-y-2.5 pt-2">
                                    <h2 className="text-base font-bold text-[#17365D]">Frequently Asked Questions</h2>
                                    {article.faq_items.map((item, idx) => {
                                        const isOpen = Boolean(openFaqIndices[idx]);
                                        return (
                                            <div key={idx} className="rounded-xl border border-[#E2E8F0] overflow-hidden">
                                                <button
                                                    type="button"
                                                    onClick={() => setOpenFaqIndices((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                                                    className="w-full px-4 py-3 bg-[#F6F8FB] hover:bg-slate-100 text-left flex items-center justify-between gap-3 cursor-pointer"
                                                >
                                                    <span className="text-xs sm:text-sm font-bold text-[#17212F]">
                                                        Q{idx + 1}. {item.question}
                                                    </span>
                                                    <i className={`fa-solid fa-chevron-down text-xs text-[#5B6573] transition-transform ${isOpen ? "rotate-180" : ""}`}></i>
                                                </button>
                                                {isOpen && (
                                                    <div className="p-4 bg-white text-xs sm:text-sm text-[#17212F] leading-relaxed border-t border-[#E2E8F0]">
                                                        {item.answer}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {/* Helpful / Not Helpful Feedback Widget */}
                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div>
                                    <h3 className="text-sm font-bold text-[#17212F]">Was this article helpful?</h3>
                                    <p className="text-xs text-[#5B6573]">
                                        {article.helpful_count || 0} found helpful • {article.not_helpful_count || 0} marked needs improvement
                                    </p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        disabled={submittingFb}
                                        onClick={() => handleFeedbackSubmit(true)}
                                        className={`px-4 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                                            selectedHelpful === true
                                                ? "bg-emerald-600 text-white border-emerald-600"
                                                : "bg-white text-[#17212F] border-[#E2E8F0] hover:border-emerald-500"
                                        }`}
                                    >
                                        <i className="fa-regular fa-thumbs-up"></i>
                                        Yes, Helpful
                                    </button>
                                    <button
                                        type="button"
                                        disabled={submittingFb}
                                        onClick={() => handleFeedbackSubmit(false)}
                                        className={`px-4 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                                            selectedHelpful === false
                                                ? "bg-rose-600 text-white border-rose-600"
                                                : "bg-white text-[#17212F] border-[#E2E8F0] hover:border-rose-500"
                                        }`}
                                    >
                                        <i className="fa-regular fa-thumbs-down"></i>
                                        Not Helpful
                                    </button>
                                </div>
                            </div>

                            {selectedHelpful === false && (
                                <form onSubmit={handleSubmitNegativeFeedback} className="p-4 rounded-xl bg-[#F6F8FB] border border-[#E2E8F0] space-y-3">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Reason</label>
                                            <select
                                                value={reasonCode}
                                                onChange={(e) => setReasonCode(e.target.value)}
                                                className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-white"
                                            >
                                                <option value="outdated">Information is outdated</option>
                                                <option value="unclear">Steps are unclear</option>
                                                <option value="incomplete">Missing details</option>
                                                <option value="incorrect">Factually incorrect</option>
                                                <option value="other">Other</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Details for Owner</label>
                                            <input
                                                type="text"
                                                value={feedbackComment}
                                                onChange={(e) => setFeedbackComment(e.target.value)}
                                                placeholder="What should be updated?"
                                                className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-white"
                                            />
                                        </div>
                                    </div>
                                    <div className="flex justify-end">
                                        <button
                                            type="submit"
                                            disabled={submittingFb}
                                            className="px-4 py-1.5 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold cursor-pointer"
                                        >
                                            Submit Feedback
                                        </button>
                                    </div>
                                </form>
                            )}

                            {/* Owner Feedback Log */}
                            {capabilities.canEdit && feedback.filter((f) => !f.is_helpful || f.comment).length > 0 && (
                                <div className="pt-3 border-t border-[#E2E8F0] space-y-2">
                                    <h4 className="text-xs font-bold text-[#17365D]">Reader Feedback Log</h4>
                                    {feedback
                                        .filter((f) => !f.is_helpful || f.comment)
                                        .map((fb) => (
                                            <div key={fb.id} className="p-3 rounded-xl bg-[#F6F8FB] border border-[#E2E8F0] flex items-start justify-between gap-3 text-xs">
                                                <div>
                                                    <span className="font-bold text-[#17212F]">{fb.user_name}</span>
                                                    {fb.reason_code && (
                                                        <span className="ml-2 px-2 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold uppercase">
                                                            {fb.reason_code}
                                                        </span>
                                                    )}
                                                    {fb.comment && <p className="text-[#5B6573] mt-1">{fb.comment}</p>}
                                                </div>
                                                {!fb.is_resolved ? (
                                                    <button
                                                        type="button"
                                                        onClick={async () => {
                                                            await resolveKbFeedback(fb.id);
                                                            toast.success("Marked resolved");
                                                            loadArticle(false);
                                                        }}
                                                        className="px-2.5 py-1 rounded-lg bg-white border border-[#E2E8F0] hover:border-emerald-500 text-[11px] font-bold text-emerald-700 shrink-0 cursor-pointer"
                                                    >
                                                        Resolve
                                                    </button>
                                                ) : (
                                                    <span className="text-[11px] font-bold text-emerald-600 shrink-0">Resolved</span>
                                                )}
                                            </div>
                                        ))}
                                </div>
                            )}
                        </div>
                    </article>

                    {/* Right Sticky Table of Contents & Metadata Rail */}
                    <aside className="lg:col-span-3 space-y-4 lg:sticky lg:top-20">
                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-3">
                            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#17365D]">
                                On This Page
                            </h3>
                            {toc.length === 0 ? (
                                <p className="text-xs text-[#5B6573]">No section headings.</p>
                            ) : (
                                <nav className="space-y-1.5">
                                    {toc.map((h) => (
                                        <a
                                            key={h.id}
                                            href={`#${h.id}`}
                                            className={`block text-xs hover:text-[#2878C7] text-[#5B6573] truncate ${
                                                h.level === 3 ? "pl-3 text-[11px]" : "font-semibold"
                                            }`}
                                        >
                                            {h.text}
                                        </a>
                                    ))}
                                </nav>
                            )}
                        </div>

                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-2 text-xs">
                            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#17365D]">Governance</h3>
                            <div className="flex justify-between">
                                <span className="text-[#5B6573]">Owner:</span>
                                <span className="font-bold text-[#17212F]">{article.owner_name}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-[#5B6573]">Review Cadence:</span>
                                <span className="font-semibold text-[#17212F]">Every {article.review_interval_days}d</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-[#5B6573]">Access:</span>
                                <span className="font-semibold text-[#17212F] capitalize">{article.visibility.replace("_", " ")}</span>
                            </div>
                        </div>
                    </aside>
                </div>
            </div>

            {/* Version History Drawer */}
            {showVersions && createPortal(
                <div className="fixed inset-0 z-[70] flex justify-end bg-slate-900/50">
                    <div className="bg-white w-full max-w-xl h-full flex flex-col shadow-2xl">
                        <div className="p-4 border-b border-[#E2E8F0] flex items-center justify-between bg-[#F6F8FB]">
                            <h3 className="text-sm font-bold text-[#17212F]">Version History ({versions.length})</h3>
                            <button
                                type="button"
                                onClick={() => {
                                    setShowVersions(false);
                                    setInspectedVersion(null);
                                }}
                                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                            >
                                <i className="fa-solid fa-xmark"></i>
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-4 space-y-3">
                            {inspectedVersion ? (
                                <div className="space-y-3">
                                    <div className="flex items-center justify-between">
                                        <button
                                            type="button"
                                            onClick={() => setInspectedVersion(null)}
                                            className="text-xs font-bold text-[#2878C7] cursor-pointer"
                                        >
                                            ← Back to version list
                                        </button>
                                        {capabilities.canEdit && (
                                            <button
                                                type="button"
                                                onClick={() => handleRestoreVersion(inspectedVersion.version_number)}
                                                className="px-3 py-1.5 rounded-xl bg-[#2878C7] text-white text-xs font-bold cursor-pointer"
                                            >
                                                Restore v{inspectedVersion.version_number}
                                            </button>
                                        )}
                                    </div>
                                    <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F6F8FB] space-y-2">
                                        <p className="text-xs font-bold text-[#17365D]">
                                            v{inspectedVersion.version_number} — {inspectedVersion.title}
                                        </p>
                                        <p className="text-[11px] text-[#5B6573]">
                                            {inspectedVersion.editor_name} • {new Date(inspectedVersion.created_at).toLocaleString()}
                                        </p>
                                        <div
                                            className="prose prose-xs max-w-none bg-white p-3 rounded-xl border border-[#E2E8F0] text-xs"
                                            dangerouslySetInnerHTML={{ __html: inspectedVersion.content_html || "" }}
                                        />
                                    </div>
                                </div>
                            ) : (
                                versions.map((v) => (
                                    <div
                                        key={v.id}
                                        className="p-3.5 rounded-xl border border-[#E2E8F0] hover:border-[#2878C7] flex items-center justify-between gap-3"
                                    >
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2">
                                                <span className="font-mono text-xs font-bold text-[#17365D]">v{v.version_number}</span>
                                                <StatusBadge status={v.status_snapshot} />
                                            </div>
                                            <p className="text-xs font-semibold text-[#17212F] truncate mt-1">
                                                {v.change_summary || v.title}
                                            </p>
                                            <p className="text-[11px] text-[#5B6573]">
                                                {v.editor_name} • {new Date(v.created_at).toLocaleString()}
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <button
                                                type="button"
                                                disabled={loadingVersion}
                                                onClick={() => handleInspectVersion(v.version_number)}
                                                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-[#17212F] cursor-pointer"
                                            >
                                                Inspect
                                            </button>
                                            {capabilities.canEdit && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleRestoreVersion(v.version_number)}
                                                    className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-xs font-bold text-[#2878C7] cursor-pointer"
                                                >
                                                    Restore
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>,
                document.body
            )}

            <KbEmailShareModal
                article={article}
                isOpen={showEmailModal}
                onClose={() => setShowEmailModal(false)}
            />
        </div>
    );
}
