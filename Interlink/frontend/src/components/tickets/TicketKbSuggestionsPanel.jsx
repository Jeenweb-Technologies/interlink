import { useState, useEffect, useCallback } from "react";
import toast from "react-hot-toast";
import { getTicketKbSuggestions, recordKbDeflection } from "../../api/ticketApi";
import { getKbArticleById, generateKbShareLink } from "../../api/knowledgeBaseApi";
import { usePermission } from "../../context/PermissionContext";

/**
 * Knowledge Base Suggestions Panel for Ticket Creation (Deflection) & Ticket Resolution
 */
export default function TicketKbSuggestionsPanel({
    mode = "create", // "create" | "resolve"
    subject = "",
    description = "",
    categoryId = null,
    categoryName = "",
    onViewedArticle = null,
    onDeflected = null,
    onInsertLinkToReply = null,
    onAttachResolutionArticle = null,
    linkedArticleIds = []
}) {
    const { hasModule, hasPermission } = usePermission();
    const isKbAvailable = hasModule("knowledge_base") && hasPermission("knowledge_base", "read");

    const [manualQuery, setManualQuery] = useState("");
    const [suggestions, setSuggestions] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [previewArticle, setPreviewArticle] = useState(null);
    const [loadingPreview, setLoadingPreview] = useState(false);

    const fetchSuggestions = useCallback(async () => {
        if (!isKbAvailable) {
            setSuggestions([]);
            return;
        }
        const hasContext =
            String(subject || "").trim().length >= 3 ||
            String(description || "").trim().length >= 5 ||
            String(manualQuery || "").trim().length >= 2 ||
            Boolean(categoryName);

        if (!hasContext && mode === "create") {
            setSuggestions([]);
            return;
        }

        setLoading(true);
        setError("");
        try {
            const res = await getTicketKbSuggestions({
                subject: String(subject || "").slice(0, 200),
                description: String(description || "").slice(0, 400),
                category_name: categoryName || "",
                q: manualQuery.trim()
            });
            setSuggestions(res.data?.suggestions || []);
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load Knowledge Base suggestions.");
        } finally {
            setLoading(false);
        }
    }, [subject, description, categoryName, manualQuery, mode, isKbAvailable]);

    useEffect(() => {
        if (!isKbAvailable) return undefined;
        const timer = setTimeout(fetchSuggestions, 350);
        return () => clearTimeout(timer);
    }, [fetchSuggestions, isKbAvailable]);

    const handlePreview = async (article) => {
        try {
            setLoadingPreview(true);
            const res = await getKbArticleById(article.id, { trackView: "true" });
            if (res.data?.article) {
                setPreviewArticle(res.data.article);
            }
            onViewedArticle?.(article.id);
            if (mode === "create") {
                recordKbDeflection({
                    article_id: article.id,
                    category_id: categoryId,
                    search_query: subject || manualQuery,
                    outcome: "viewed"
                }).catch(() => {});
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Unable to preview article.");
        } finally {
            setLoadingPreview(false);
        }
    };

    const handleSolvedMyIssue = async (article) => {
        try {
            await recordKbDeflection({
                article_id: article.id,
                category_id: categoryId,
                search_query: subject || manualQuery,
                outcome: "deflected_resolved"
            });
            toast.success("Glad this solved your issue! Deflection recorded.");
            onDeflected?.(article);
        } catch {
            toast.success("Marked as solved.");
            onDeflected?.(article);
        }
    };

    const handleInsertLink = async (article) => {
        try {
            const res = await generateKbShareLink(article.id, { channel: "ticket_reply" });
            const shareUrl = res.data?.shareUrl || `${window.location.origin}/knowledge/articles/${article.id}`;
            onInsertLinkToReply?.(article, shareUrl);
            toast.success("Article link inserted into reply");
        } catch {
            const fallbackUrl = `${window.location.origin}/knowledge/articles/${article.id}`;
            onInsertLinkToReply?.(article, fallbackUrl);
            toast.success("Article link inserted into reply");
        }
    };

    const linkedSet = new Set((linkedArticleIds || []).map(Number));

    if (!isKbAvailable) {
        return null;
    }

    return (
        <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-2xs flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F6F8FB] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-[#17365D] text-white flex items-center justify-center text-xs shrink-0">
                        <i className="fa-solid fa-lightbulb" />
                    </div>
                    <div className="min-w-0">
                        <h3 className="text-sm font-bold text-[#17212F] truncate">
                            {mode === "create" ? "Suggested Self-Service Solutions" : "Knowledge Base Assistant"}
                        </h3>
                        <p className="text-[11px] text-[#5B6573] truncate">
                            {mode === "create"
                                ? "Check if an existing KB guide resolves your request before submitting"
                                : "Search, insert links into replies, or cite resolution articles"}
                        </p>
                    </div>
                </div>
                <a
                    href="/knowledge"
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-semibold text-[#2878C7] hover:underline shrink-0"
                >
                    Browse KB
                </a>
            </div>

            {/* Search bar (always available in resolve mode, optional in create mode) */}
            <div className="p-3 border-b border-[#EDF2F7]">
                <div className="relative">
                    <i className="fa-solid fa-magnifying-glass text-xs text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                        type="text"
                        value={manualQuery}
                        onChange={(e) => setManualQuery(e.target.value)}
                        placeholder="Search Knowledge Base articles..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#F6F8FB] border border-[#E2E8F0] rounded-lg focus:outline-none focus:border-[#2878C7] text-[#17212F]"
                    />
                </div>
            </div>

            {/* Body */}
            <div className="p-3 space-y-2.5 max-h-[420px] overflow-y-auto">
                {loading && (
                    <div className="py-6 text-center text-xs text-[#5B6573]">
                        <i className="fa-solid fa-spinner fa-spin mr-1.5 text-[#2878C7]" />
                        Finding relevant Knowledge Base guides...
                    </div>
                )}

                {!loading && error && (
                    <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center justify-between">
                        <span>{error}</span>
                        <button onClick={fetchSuggestions} className="font-semibold underline cursor-pointer">Retry</button>
                    </div>
                )}

                {!loading && !error && suggestions.length === 0 && (
                    <div className="py-6 text-center px-3">
                        <i className="fa-solid fa-book-open text-xl text-[#94A3B8] mb-2" />
                        <p className="text-xs font-semibold text-[#17212F]">
                            {mode === "create"
                                ? "Type your subject or description to see matching KB articles"
                                : "No matching KB articles found"}
                        </p>
                        <p className="text-[11px] text-[#5B6573] mt-0.5">
                            Try searching keywords above or browse the Knowledge Base directly.
                        </p>
                    </div>
                )}

                {!loading &&
                    suggestions.map((art) => {
                        const isLinked = linkedSet.has(Number(art.id));
                        return (
                            <div
                                key={art.id}
                                className="p-3 rounded-lg border border-[#E2E8F0] hover:border-[#2878C7] bg-white transition-colors space-y-2"
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <button
                                        type="button"
                                        onClick={() => handlePreview(art)}
                                        className="text-left text-xs font-bold text-[#17365D] hover:text-[#2878C7] leading-snug cursor-pointer"
                                    >
                                        {art.title}
                                    </button>
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase bg-slate-100 text-[#5B6573] shrink-0">
                                        {art.article_type || "article"}
                                    </span>
                                </div>

                                {art.summary && (
                                    <p className="text-[11px] text-[#5B6573] line-clamp-2">{art.summary}</p>
                                )}

                                <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                                    <span className="text-[10px] text-[#94A3B8]">
                                        {art.category_name || "General"} • {art.helpful_count || 0} helpful
                                    </span>

                                    <div className="flex items-center gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => handlePreview(art)}
                                            className="px-2 py-1 rounded-md border border-[#E2E8F0] hover:bg-[#F8FAFC] text-[11px] font-semibold text-[#17212F] cursor-pointer"
                                        >
                                            Preview
                                        </button>

                                        {mode === "create" ? (
                                            <button
                                                type="button"
                                                onClick={() => handleSolvedMyIssue(art)}
                                                className="px-2 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[11px] font-semibold cursor-pointer"
                                            >
                                                <i className="fa-solid fa-check mr-1" />
                                                Solved My Issue
                                            </button>
                                        ) : (
                                            <>
                                                {onInsertLinkToReply && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleInsertLink(art)}
                                                        className="px-2 py-1 rounded-md bg-blue-50 hover:bg-blue-100 text-[#2878C7] border border-blue-200 text-[11px] font-semibold cursor-pointer"
                                                    >
                                                        Insert Link
                                                    </button>
                                                )}
                                                {onAttachResolutionArticle && (
                                                    <button
                                                        type="button"
                                                        disabled={isLinked}
                                                        onClick={() => onAttachResolutionArticle(art)}
                                                        className={`px-2 py-1 rounded-md text-[11px] font-semibold border ${
                                                            isLinked
                                                                ? "bg-emerald-50 text-emerald-700 border-emerald-200 cursor-default"
                                                                : "bg-[#17365D] hover:bg-[#102642] text-white border-[#17365D] cursor-pointer"
                                                        }`}
                                                    >
                                                        {isLinked ? "Cited" : "Cite Resolution"}
                                                    </button>
                                                )}
                                            </>
                                        )}
                                    </div>
                                </div>
                            </div>
                        );
                    })}
            </div>

            {/* Article Quick Preview Modal */}
            {(previewArticle || loadingPreview) && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden">
                        <div className="px-5 py-3.5 border-b border-[#E2E8F0] bg-[#F6F8FB] flex items-center justify-between">
                            <div className="min-w-0 pr-3">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-[#2878C7]">
                                    Knowledge Base Preview
                                </span>
                                <h4 className="text-base font-bold text-[#17212F] truncate">
                                    {previewArticle?.title || "Loading article..."}
                                </h4>
                            </div>
                            <button
                                type="button"
                                onClick={() => setPreviewArticle(null)}
                                className="p-1.5 rounded-lg text-[#5B6573] hover:bg-slate-200 cursor-pointer"
                            >
                                <i className="fa-solid fa-xmark" />
                            </button>
                        </div>

                        <div className="p-5 overflow-y-auto flex-1">
                            {loadingPreview ? (
                                <div className="py-10 text-center text-sm text-[#5B6573]">
                                    <i className="fa-solid fa-spinner fa-spin mr-2" />
                                    Loading article content...
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    {previewArticle?.summary && (
                                        <p className="text-sm text-[#5B6573] bg-[#F6F8FB] p-3 rounded-lg border border-[#E2E8F0]">
                                            {previewArticle.summary}
                                        </p>
                                    )}
                                    <div
                                        className="prose prose-sm max-w-none text-[#17212F]"
                                        dangerouslySetInnerHTML={{ __html: previewArticle?.content_html || "" }}
                                    />
                                    {Array.isArray(previewArticle?.faq_items) && previewArticle.faq_items.length > 0 && (
                                        <div className="space-y-2 pt-2 border-t border-[#E2E8F0]">
                                            <h5 className="text-xs font-bold uppercase tracking-wider text-[#5B6573]">FAQ Items</h5>
                                            {previewArticle.faq_items.map((faq, idx) => (
                                                <div key={idx} className="p-3 rounded-lg bg-[#F6F8FB] border border-[#E2E8F0]">
                                                    <p className="text-xs font-bold text-[#17212F]">{faq.question}</p>
                                                    <div
                                                        className="text-xs text-[#5B6573] mt-1"
                                                        dangerouslySetInnerHTML={{ __html: faq.answer || "" }}
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        <div className="px-5 py-3 border-t border-[#E2E8F0] bg-[#F6F8FB] flex items-center justify-between gap-2">
                            {previewArticle && (
                                <a
                                    href={`/knowledge/articles/${previewArticle.id}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-xs font-semibold text-[#2878C7] hover:underline"
                                >
                                    Open full article in new tab <i className="fa-solid fa-arrow-up-right-from-square ml-1" />
                                </a>
                            )}
                            <div className="flex items-center gap-2 ml-auto">
                                {mode === "create" && previewArticle && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            handleSolvedMyIssue(previewArticle);
                                            setPreviewArticle(null);
                                        }}
                                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                                    >
                                        <i className="fa-solid fa-check mr-1" />
                                        This Solved My Issue
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => setPreviewArticle(null)}
                                    className="px-3.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-[#17212F] cursor-pointer"
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
