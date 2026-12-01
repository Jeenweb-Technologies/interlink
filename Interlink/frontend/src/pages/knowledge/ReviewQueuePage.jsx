import { useState, useEffect, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
    getKbReviewQueue,
    getKbReviewDetail,
    approveKbReview,
    requestKbReviewChanges,
    addKbReviewComment,
    resolveKbReviewComment,
    getKbStaleAlerts,
    snoozeKbStaleAlert,
    resolveKbStaleAlert,
    triggerKbStaleScan
} from "../../api/knowledgeBaseApi";
import {
    PriorityBadge,
    StatusBadge,
    KbLoadingSkeleton,
    KbEmptyState,
    KbErrorState
} from "../../components/knowledge/kbConstants";

const computeSimpleLineDiff = (oldText = "", newText = "") => {
    const oldLines = String(oldText || "").split(/\.\s+|\n/).filter(Boolean);
    const newLines = String(newText || "").split(/\.\s+|\n/).filter(Boolean);
    const oldSet = new Set(oldLines);
    const newSet = new Set(newLines);
    return {
        removed: oldLines.filter((l) => !newSet.has(l)),
        added: newLines.filter((l) => !oldSet.has(l))
    };
};

export default function ReviewQueuePage() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();

    const [activeTab, setActiveTab] = useState(searchParams.get("tab") === "stale" ? "stale" : "reviews");
    const [statusFilter, setStatusFilter] = useState("pending");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const [reviews, setReviews] = useState([]);
    const [canReview, setCanReview] = useState(false);
    const [selectedReviewId, setSelectedReviewId] = useState(null);
    const [reviewDetail, setReviewDetail] = useState(null);
    const [loadingDetail, setLoadingDetail] = useState(false);

    const [decisionNote, setDecisionNote] = useState("");
    const [commentText, setCommentText] = useState("");
    const [sectionRef, setSectionRef] = useState("");
    const [processing, setProcessing] = useState(false);

    // Stale alerts
    const [staleAlerts, setStaleAlerts] = useState([]);
    const [loadingStale, setLoadingStale] = useState(false);

    const loadReviews = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            const res = await getKbReviewQueue({ status: statusFilter });
            setReviews(res.data?.reviews || []);
            setCanReview(Boolean(res.data?.canReview));
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load review queue.");
        } finally {
            setLoading(false);
        }
    }, [statusFilter]);

    const loadStale = useCallback(async () => {
        try {
            setLoadingStale(true);
            const res = await getKbStaleAlerts({ scope: "all" });
            setStaleAlerts(res.data?.alerts || []);
        } catch {
            setStaleAlerts([]);
        } finally {
            setLoadingStale(false);
        }
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadReviews();
            loadStale();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadReviews, loadStale]);

    const handleSelectReview = async (revId) => {
        setSelectedReviewId(revId);
        setDecisionNote("");
        try {
            setLoadingDetail(true);
            const res = await getKbReviewDetail(revId);
            setReviewDetail(res.data);
        } catch {
            toast.error("Failed to load review diff.");
        } finally {
            setLoadingDetail(false);
        }
    };

    const handleApprove = async () => {
        if (!selectedReviewId) return;
        try {
            setProcessing(true);
            await approveKbReview(selectedReviewId, { decision_note: decisionNote.trim() || "Approved and published" });
            toast.success("Article approved and published!");
            setSelectedReviewId(null);
            setReviewDetail(null);
            loadReviews();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to approve.");
        } finally {
            setProcessing(false);
        }
    };

    const handleRequestChanges = async () => {
        if (!selectedReviewId) return;
        if (!decisionNote.trim()) {
            toast.error("Please enter a note explaining the requested changes.");
            return;
        }
        try {
            setProcessing(true);
            await requestKbReviewChanges(selectedReviewId, { decision_note: decisionNote.trim() });
            toast.success("Changes requested and author notified.");
            setSelectedReviewId(null);
            setReviewDetail(null);
            loadReviews();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to request changes.");
        } finally {
            setProcessing(false);
        }
    };

    const handleAddComment = async (e) => {
        e.preventDefault();
        if (!commentText.trim() || !selectedReviewId) return;
        try {
            const res = await addKbReviewComment(selectedReviewId, {
                comment_text: commentText.trim(),
                section_ref: sectionRef.trim() || null
            });
            setReviewDetail((prev) => ({
                ...prev,
                comments: [...(prev?.comments || []), res.data.comment]
            }));
            setCommentText("");
            setSectionRef("");
        } catch {
            toast.error("Failed to post comment.");
        }
    };

    const diff = reviewDetail?.submittedVersion
        ? computeSimpleLineDiff(reviewDetail?.publishedVersion?.content_text || "", reviewDetail.submittedVersion.content_text || "")
        : { added: [], removed: [] };

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-5" data-screen-id="KB-04">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={() => navigate("/knowledge")}
                        className="p-2 rounded-xl bg-white border border-[#E2E8F0] hover:border-[#2878C7] text-xs cursor-pointer"
                    >
                        <i className="fa-solid fa-arrow-left"></i>
                    </button>
                    <div>
                        <h1 className="text-xl font-extrabold text-[#17212F]">Review Queue &amp; Content Health</h1>
                        <p className="text-xs text-[#5B6573]">Approve submissions, inspect version diffs, and resolve stale-content alerts</p>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setActiveTab("reviews")}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                            activeTab === "reviews" ? "bg-[#17365D] text-white" : "bg-white border border-[#E2E8F0] text-[#5B6573]"
                        }`}
                    >
                        Approval Queue ({reviews.length})
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab("stale")}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                            activeTab === "stale" ? "bg-[#17365D] text-white" : "bg-white border border-[#E2E8F0] text-[#5B6573]"
                        }`}
                    >
                        Stale Content Alerts ({staleAlerts.length})
                    </button>
                </div>
            </div>

            {activeTab === "reviews" ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                    {/* Queue List */}
                    <div className="lg:col-span-5 space-y-3">
                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-3 flex items-center gap-1.5 overflow-x-auto">
                            {["pending", "changes_requested", "approved", "all"].map((st) => (
                                <button
                                    key={st}
                                    type="button"
                                    onClick={() => setStatusFilter(st)}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize cursor-pointer whitespace-nowrap ${
                                        statusFilter === st ? "bg-[#2878C7] text-white" : "text-[#5B6573] hover:bg-slate-100"
                                    }`}
                                >
                                    {st.replace("_", " ")}
                                </button>
                            ))}
                        </div>

                        {loading ? (
                            <KbLoadingSkeleton count={3} />
                        ) : error ? (
                            <KbErrorState message={error} onRetry={loadReviews} />
                        ) : reviews.length === 0 ? (
                            <KbEmptyState
                                title="Review queue is clear"
                                description="No article submissions match the current filter."
                                icon="fa-clipboard-check"
                            />
                        ) : (
                            <div className="space-y-2.5">
                                {reviews.map((rev) => (
                                    <button
                                        key={rev.id}
                                        type="button"
                                        onClick={() => handleSelectReview(rev.id)}
                                        className={`w-full text-left bg-white rounded-2xl border p-4 space-y-2 transition-all cursor-pointer ${
                                            selectedReviewId === rev.id ? "border-[#2878C7] ring-2 ring-[#2878C7]/15" : "border-[#E2E8F0] hover:border-[#2878C7]"
                                        }`}
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <StatusBadge status={rev.status === "pending" ? "in_review" : rev.status === "approved" ? "published" : rev.status} />
                                            <PriorityBadge priority={rev.priority} />
                                        </div>
                                        <h3 className="text-sm font-bold text-[#17212F] line-clamp-1">{rev.title}</h3>
                                        <p className="text-[11px] text-[#5B6573]">
                                            v{rev.version_number} • Submitted by <strong>{rev.submitter_name}</strong> • {rev.category_name || "General"}
                                        </p>
                                        {rev.submission_note && (
                                            <p className="text-[11px] text-[#17365D] bg-[#F6F8FB] px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] line-clamp-2">
                                                "{rev.submission_note}"
                                            </p>
                                        )}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Review Inspector & Diff Panel */}
                    <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E2E8F0] p-5 min-h-[420px]">
                        {!selectedReviewId ? (
                            <div className="h-full py-16 text-center space-y-2 text-[#5B6573]">
                                <i className="fa-solid fa-code-compare text-2xl text-slate-300"></i>
                                <p className="text-sm font-bold text-[#17212F]">Select a submission to review</p>
                                <p className="text-xs">Compare version diffs, leave inline review comments, and approve or request changes.</p>
                            </div>
                        ) : loadingDetail ? (
                            <KbLoadingSkeleton count={2} />
                        ) : reviewDetail ? (
                            <div className="space-y-5">
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
                                    <div>
                                        <h2 className="text-base font-extrabold text-[#17212F]">
                                            {reviewDetail.submittedVersion?.title || reviewDetail.review.current_title}
                                        </h2>
                                        <p className="text-xs text-[#5B6573]">
                                            Comparing submitted <strong>v{reviewDetail.review.version_number}</strong>
                                            {reviewDetail.publishedVersion ? ` against live v${reviewDetail.publishedVersion.version_number}` : " (New publication)"}
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => navigate(`/knowledge/articles/${reviewDetail.review.article_id}`)}
                                        className="px-3 py-1.5 rounded-xl bg-[#F6F8FB] border border-[#E2E8F0] text-xs font-bold text-[#2878C7] cursor-pointer"
                                    >
                                        Open Article
                                    </button>
                                </div>

                                {/* Version Diff Summary */}
                                {reviewDetail.publishedVersion && (
                                    <div className="rounded-xl border border-[#E2E8F0] bg-[#F6F8FB] p-3.5 space-y-2">
                                        <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-[#17365D]">
                                            Change Diff Summary
                                        </h4>
                                        {diff.removed.length === 0 && diff.added.length === 0 ? (
                                            <p className="text-xs text-[#5B6573]">No body text changes detected (metadata/tags updated).</p>
                                        ) : (
                                            <div className="space-y-1 max-h-40 overflow-y-auto text-xs font-mono">
                                                {diff.removed.map((line, i) => (
                                                    <div key={`r-${i}`} className="px-2 py-1 rounded bg-rose-50 text-rose-800 border border-rose-200">
                                                        - {line}
                                                    </div>
                                                ))}
                                                {diff.added.map((line, i) => (
                                                    <div key={`a-${i}`} className="px-2 py-1 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                                                        + {line}
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* Submitted Content Preview */}
                                <div className="rounded-xl border border-[#E2E8F0] p-4 max-h-64 overflow-y-auto">
                                    <div
                                        className="prose prose-xs max-w-none text-xs text-[#17212F]"
                                        dangerouslySetInnerHTML={{ __html: reviewDetail.submittedVersion?.content_html || "<p>FAQ / empty body</p>" }}
                                    />
                                </div>

                                {/* Inline Review Comments */}
                                <div className="space-y-2.5 pt-2 border-t border-[#E2E8F0]">
                                    <h4 className="text-xs font-bold text-[#17365D]">
                                        Review Comments ({reviewDetail.comments?.length || 0})
                                    </h4>
                                    <div className="space-y-2 max-h-40 overflow-y-auto">
                                        {(reviewDetail.comments || []).map((c) => (
                                            <div key={c.id} className="p-2.5 rounded-xl bg-[#F6F8FB] border border-[#E2E8F0] flex items-start justify-between gap-2 text-xs">
                                                <div>
                                                    <span className="font-bold text-[#17212F]">{c.author_name}</span>
                                                    {c.section_ref && (
                                                        <span className="ml-2 px-1.5 py-0.5 rounded bg-blue-100 text-[#17365D] text-[10px] font-semibold">
                                                            {c.section_ref}
                                                        </span>
                                                    )}
                                                    <p className="text-[#5B6573] mt-0.5">{c.comment_text}</p>
                                                </div>
                                                {!c.is_resolved ? (
                                                    <button
                                                        type="button"
                                                        onClick={async () => {
                                                            await resolveKbReviewComment(c.id);
                                                            handleSelectReview(selectedReviewId);
                                                        }}
                                                        className="text-[11px] font-bold text-emerald-700 hover:underline shrink-0 cursor-pointer"
                                                    >
                                                        Resolve
                                                    </button>
                                                ) : (
                                                    <span className="text-[10px] font-bold text-emerald-600 shrink-0">Resolved</span>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                    <form onSubmit={handleAddComment} className="flex gap-2">
                                        <input
                                            type="text"
                                            value={sectionRef}
                                            onChange={(e) => setSectionRef(e.target.value)}
                                            placeholder="Section (optional)"
                                            className="w-36 px-2.5 py-1.5 text-xs rounded-xl border border-[#E2E8F0]"
                                        />
                                        <input
                                            type="text"
                                            value={commentText}
                                            onChange={(e) => setCommentText(e.target.value)}
                                            placeholder="Add inline review note..."
                                            className="flex-1 px-3 py-1.5 text-xs rounded-xl border border-[#E2E8F0]"
                                        />
                                        <button type="submit" className="px-3 py-1.5 rounded-xl bg-[#17365D] text-white text-xs font-bold cursor-pointer">
                                            Comment
                                        </button>
                                    </form>
                                </div>

                                {/* Decision Actions */}
                                {canReview && reviewDetail.review.status === "pending" && (
                                    <div className="pt-3 border-t border-[#E2E8F0] space-y-2.5">
                                        <textarea
                                            rows={2}
                                            value={decisionNote}
                                            onChange={(e) => setDecisionNote(e.target.value)}
                                            placeholder="Decision note (required if requesting changes)..."
                                            className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                                        />
                                        <div className="flex justify-end gap-2">
                                            <button
                                                type="button"
                                                disabled={processing}
                                                onClick={handleRequestChanges}
                                                className="px-4 py-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-800 text-xs font-bold hover:bg-amber-100 cursor-pointer"
                                            >
                                                Request Changes
                                            </button>
                                            <button
                                                type="button"
                                                disabled={processing}
                                                onClick={handleApprove}
                                                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                                            >
                                                {processing ? "Processing..." : "Approve & Publish"}
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        ) : null}
                    </div>
                </div>
            ) : (
                /* Stale Content Alerts Tab */
                <div className="space-y-4">
                    <div className="flex items-center justify-between">
                        <p className="text-xs text-[#5B6573]">
                            Monitor articles whose scheduled review date has passed or that received negative reader feedback.
                        </p>
                        {canReview && (
                            <button
                                type="button"
                                onClick={async () => {
                                    const res = await triggerKbStaleScan();
                                    toast.success(`Scan complete (${res.data?.alertsCreated || 0} new alerts)`);
                                    loadStale();
                                }}
                                className="px-3.5 py-2 rounded-xl bg-white border border-[#E2E8F0] hover:border-[#2878C7] text-xs font-bold text-[#17212F] cursor-pointer"
                            >
                                <i className="fa-solid fa-radar mr-1.5 text-[#2878C7]"></i>
                                Run Freshness Scan
                            </button>
                        )}
                    </div>

                    {loadingStale ? (
                        <KbLoadingSkeleton count={3} />
                    ) : staleAlerts.length === 0 ? (
                        <KbEmptyState
                            title="All articles are fresh!"
                            description="No overdue reviews or low-helpfulness alerts right now."
                            icon="fa-circle-check"
                        />
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {staleAlerts.map((al) => (
                                <div key={al.id} className="bg-white rounded-2xl border border-amber-200 p-5 space-y-3">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold uppercase">
                                            {al.alert_type.replace("_", " ")}
                                        </span>
                                        <span className="text-[11px] text-[#5B6573]">Owner: {al.owner_name}</span>
                                    </div>
                                    <h3
                                        onClick={() => navigate(`/knowledge/articles/${al.article_id}`)}
                                        className="text-sm font-bold text-[#17212F] hover:text-[#2878C7] cursor-pointer"
                                    >
                                        {al.title}
                                    </h3>
                                    <p className="text-xs text-[#5B6573]">{al.message}</p>
                                    <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                                        <button
                                            type="button"
                                            onClick={async () => {
                                                await resolveKbStaleAlert(al.id);
                                                toast.success("Marked reviewed & resolved!");
                                                loadStale();
                                            }}
                                            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                                        >
                                            Mark Reviewed
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => navigate(`/knowledge/editor/${al.article_id}`)}
                                            className="px-3 py-1.5 rounded-xl bg-[#2878C7] text-white text-xs font-bold cursor-pointer"
                                        >
                                            Edit Article
                                        </button>
                                        <button
                                            type="button"
                                            onClick={async () => {
                                                await snoozeKbStaleAlert(al.id, 7);
                                                toast.success("Snoozed for 7 days");
                                                loadStale();
                                            }}
                                            className="px-3 py-1.5 rounded-xl bg-slate-100 text-[#5B6573] text-xs font-bold cursor-pointer"
                                        >
                                            Snooze 7d
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
