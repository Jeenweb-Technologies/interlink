import { useState, useEffect, useCallback } from "react";
import toast from "react-hot-toast";
import {
    searchKbArticles,
    suggestKbArticles,
    getKbCategories,
    getKbArticleById,
    generateKbShareLink
} from "../../api/knowledgeBaseApi";
import { PriorityBadge, VisibilityBadge } from "./kbConstants";
import KbEmailShareModal from "./KbEmailShareModal";

/**
 * Reusable Knowledge Base Search & Contextual Suggestion Panel
 * Embeddable inside Chat, Email composers, or standalone drawers.
 */
export default function KbSearchSuggestPanel({
    mode = "chat", // "chat" | "email" | "drawer"
    contextText = "",
    onSendCard = null,
    onInsertLink = null,
    onInsertEmailContent = null,
    onClose = null,
    className = ""
}) {
    const [query, setQuery] = useState("");
    const [categoryId, setCategoryId] = useState("");
    const [typeFilter, setTypeFilter] = useState("all"); // all | article | faq
    const [categories, setCategories] = useState([]);
    const [suggestions, setSuggestions] = useState([]);
    const [searchResults, setSearchResults] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [previewArticle, setPreviewArticle] = useState(null);
    const [loadingPreview, setLoadingPreview] = useState(false);
    const [emailShareArticle, setEmailShareArticle] = useState(null);

    useEffect(() => {
        getKbCategories()
            .then((res) => {
                if (res.data?.categories) setCategories(res.data.categories);
            })
            .catch(() => {});
    }, []);

    const fetchData = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            if (query.trim() || categoryId || typeFilter !== "all") {
                const res = await searchKbArticles({
                    q: query.trim(),
                    categoryId: categoryId || undefined,
                    articleType: typeFilter !== "all" ? typeFilter : undefined,
                    status: "published",
                    limit: 12
                });
                setSearchResults(res.data?.articles || []);
            } else {
                const res = await suggestKbArticles({
                    contextType: mode === "email" ? "email" : "chat",
                    contextText: String(contextText || "").slice(0, 400)
                });
                setSuggestions(res.data?.suggestions || []);
            }
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load Knowledge Base articles.");
        } finally {
            setLoading(false);
        }
    }, [query, categoryId, typeFilter, contextText, mode]);

    useEffect(() => {
        const timer = setTimeout(fetchData, 250);
        return () => clearTimeout(timer);
    }, [fetchData]);

    const handleQuickPreview = async (articleId) => {
        try {
            setLoadingPreview(true);
            const res = await getKbArticleById(articleId, { trackView: "false" });
            if (res.data?.article) {
                setPreviewArticle(res.data.article);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Unable to preview article.");
        } finally {
            setLoadingPreview(false);
        }
    };

    const handleCopyLink = async (article) => {
        try {
            const res = await generateKbShareLink(article.id, { channel: "copy_link" });
            const shareUrl = res.data.shareUrl;
            await navigator.clipboard.writeText(shareUrl);
            toast.success(res.data.warning ? "Link copied (permission-aware)" : "Share link copied!");
        } catch (err) {
            toast.error(err.response?.data?.message || "Could not copy share link.");
        }
    };

    const handleInsertIntoEmail = async (article) => {
        try {
            const res = await generateKbShareLink(article.id, { channel: "email" });
            const shareUrl = res.data.shareUrl;
            const isRestricted = res.data.isRestricted;
            const textSnippet = isRestricted
                ? `\nKnowledge Resource: ${shareUrl} (Permission-aware link — sign in to Interlink to view)\n`
                : `\n${article.title}\n${article.summary ? `${article.summary}\n` : ""}Read more: ${shareUrl}\n`;
            onInsertEmailContent?.({ article, shareUrl, isRestricted, textSnippet });
            toast.success("Inserted into email draft");
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to insert article.");
        }
    };

    const handleInsertLink = async (article) => {
        try {
            const res = await generateKbShareLink(article.id, { channel: mode === "email" ? "email" : "chat" });
            onInsertLink?.(article, res.data.shareUrl);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to generate link.");
        }
    };

    const items = query.trim() || categoryId || typeFilter !== "all" ? searchResults : suggestions;
    const isShowingSuggestions = !query.trim() && !categoryId && typeFilter === "all";

    return (
        <div className={`bg-white flex flex-col h-full ${className}`}>
            {/* Header */}
            <div className="p-3.5 border-b border-[#E2E8F0] bg-[#F6F8FB] flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                    <div className="w-7 h-7 rounded-lg bg-[#17365D] text-white flex items-center justify-center text-xs shrink-0">
                        <i className="fa-solid fa-book-open"></i>
                    </div>
                    <div className="min-w-0">
                        <h4 className="text-xs font-bold text-[#17212F] truncate">Knowledge Base</h4>
                        <p className="text-[10px] text-[#5B6573] truncate">
                            {mode === "email" ? "Search & insert articles into email" : "Search, suggest & share in chat"}
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-1">
                    <a
                        href="/knowledge"
                        target="_blank"
                        rel="noreferrer"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-[#2878C7] hover:bg-blue-50 text-xs"
                        title="Open Knowledge Center in new tab"
                    >
                        <i className="fa-solid fa-arrow-up-right-from-square"></i>
                    </a>
                    {onClose && (
                        <button
                            type="button"
                            onClick={onClose}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer text-xs"
                            title="Close Knowledge Panel"
                        >
                            <i className="fa-solid fa-xmark"></i>
                        </button>
                    )}
                </div>
            </div>

            {/* Preview Sub-View */}
            {previewArticle ? (
                <div className="flex-1 flex flex-col overflow-hidden">
                    <div className="px-3.5 py-2.5 border-b border-[#E2E8F0] flex items-center justify-between bg-white">
                        <button
                            type="button"
                            onClick={() => setPreviewArticle(null)}
                            className="text-xs font-bold text-[#2878C7] hover:text-[#17365D] flex items-center gap-1 cursor-pointer"
                        >
                            <i className="fa-solid fa-arrow-left"></i>
                            Back to results
                        </button>
                        <a
                            href={`/knowledge/articles/${previewArticle.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] font-semibold text-[#5B6573] hover:text-[#2878C7]"
                        >
                            Full View <i className="fa-solid fa-external-link text-[10px]"></i>
                        </a>
                    </div>
                    <div className="flex-1 overflow-y-auto p-4 space-y-3">
                        <div className="flex flex-wrap gap-1.5">
                            <PriorityBadge priority={previewArticle.priority} />
                            <VisibilityBadge visibility={previewArticle.visibility} />
                        </div>
                        <h3 className="text-sm font-bold text-[#17212F]">{previewArticle.title}</h3>
                        {previewArticle.summary && (
                            <p className="text-xs text-[#5B6573] bg-[#F6F8FB] p-2.5 rounded-xl border border-[#E2E8F0]">
                                {previewArticle.summary}
                            </p>
                        )}
                        {previewArticle.article_type === "faq" && Array.isArray(previewArticle.faq_items) ? (
                            <div className="space-y-2">
                                {previewArticle.faq_items.map((f, idx) => (
                                    <div key={idx} className="p-2.5 rounded-xl border border-[#E2E8F0] bg-white">
                                        <p className="text-xs font-bold text-[#17365D]">{f.question}</p>
                                        <p className="text-xs text-[#5B6573] mt-1">{f.answer}</p>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div
                                className="prose prose-xs max-w-none text-xs text-[#17212F] leading-relaxed"
                                dangerouslySetInnerHTML={{ __html: previewArticle.content_html || "" }}
                            />
                        )}
                    </div>
                    <div className="p-3 border-t border-[#E2E8F0] bg-[#F6F8FB] flex gap-2">
                        {onSendCard && (
                            <button
                                type="button"
                                onClick={() => onSendCard(previewArticle)}
                                className="flex-1 py-2 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold cursor-pointer"
                            >
                                Send Card to Chat
                            </button>
                        )}
                        {onInsertEmailContent && (
                            <button
                                type="button"
                                onClick={() => handleInsertIntoEmail(previewArticle)}
                                className="flex-1 py-2 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold cursor-pointer"
                            >
                                Insert in Email
                            </button>
                        )}
                        {onInsertLink && (
                            <button
                                type="button"
                                onClick={() => handleInsertLink(previewArticle)}
                                className="px-3 py-2 rounded-xl bg-white border border-[#E2E8F0] text-xs font-bold text-[#17212F] hover:bg-slate-50 cursor-pointer"
                            >
                                Insert Link
                            </button>
                        )}
                    </div>
                </div>
            ) : (
                <>
                    {/* Search & Filter Bar */}
                    <div className="p-3 border-b border-[#E2E8F0] space-y-2 shrink-0">
                        <div className="relative">
                            <i className="fa-solid fa-magnifying-glass text-slate-400 text-xs absolute left-3 top-1/2 -translate-y-1/2"></i>
                            <input
                                type="text"
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder="Search articles, FAQs, tags..."
                                className="w-full pl-8 pr-7 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-[#F6F8FB] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2878C7]/20 focus:border-[#2878C7]"
                            />
                            {query && (
                                <button
                                    type="button"
                                    onClick={() => setQuery("")}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs cursor-pointer"
                                >
                                    <i className="fa-solid fa-xmark"></i>
                                </button>
                            )}
                        </div>
                        <div className="flex items-center gap-1.5">
                            <select
                                value={categoryId}
                                onChange={(e) => setCategoryId(e.target.value)}
                                className="flex-1 px-2 py-1.5 text-[11px] rounded-lg border border-[#E2E8F0] bg-white text-[#17212F] focus:outline-none"
                            >
                                <option value="">All Categories</option>
                                {categories.map((c) => (
                                    <option key={c.id} value={c.id}>{c.name}</option>
                                ))}
                            </select>
                            <div className="flex rounded-lg border border-[#E2E8F0] overflow-hidden text-[11px] font-semibold">
                                {["all", "article", "faq"].map((t) => (
                                    <button
                                        key={t}
                                        type="button"
                                        onClick={() => setTypeFilter(t)}
                                        className={`px-2 py-1 capitalize cursor-pointer ${
                                            typeFilter === t ? "bg-[#17365D] text-white" : "bg-white text-[#5B6573] hover:bg-slate-50"
                                        }`}
                                    >
                                        {t === "faq" ? "FAQs" : t}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* Results List */}
                    <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                        <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#5B6573] px-1">
                            <span>
                                {isShowingSuggestions ? (
                                    <>
                                        <i className="fa-solid fa-wand-magic-sparkles text-[#2878C7] mr-1"></i>
                                        Suggested for Context
                                    </>
                                ) : (
                                    `Search Results (${items.length})`
                                )}
                            </span>
                            {loadingPreview && <span className="text-[#2878C7]">Loading...</span>}
                        </div>

                        {loading ? (
                            <div className="space-y-2 animate-pulse">
                                {[1, 2, 3].map((i) => (
                                    <div key={i} className="h-20 rounded-xl bg-slate-100 border border-[#E2E8F0]"></div>
                                ))}
                            </div>
                        ) : error ? (
                            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-center space-y-2">
                                <p className="text-xs text-rose-700 font-semibold">{error}</p>
                                <button
                                    type="button"
                                    onClick={fetchData}
                                    className="px-3 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                                >
                                    Retry
                                </button>
                            </div>
                        ) : items.length === 0 ? (
                            <div className="py-8 text-center space-y-1.5">
                                <i className="fa-solid fa-magnifying-glass text-xl text-slate-300"></i>
                                <p className="text-xs font-bold text-[#17212F]">No matching articles</p>
                                <p className="text-[11px] text-[#5B6573]">Try different keywords or clear filters.</p>
                            </div>
                        ) : (
                            items.map((art) => (
                                <div
                                    key={art.id}
                                    className="p-3 rounded-xl border border-[#E2E8F0] hover:border-[#2878C7]/60 bg-white transition-all space-y-2 shadow-2xs"
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <button
                                            type="button"
                                            onClick={() => handleQuickPreview(art.id)}
                                            className="text-left text-xs font-bold text-[#17212F] hover:text-[#2878C7] line-clamp-2 cursor-pointer"
                                        >
                                            {art.article_type === "faq" && (
                                                <span className="inline-block mr-1.5 px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 text-[9px] font-extrabold uppercase">
                                                    FAQ
                                                </span>
                                            )}
                                            {art.title}
                                        </button>
                                        {art.is_stale && (
                                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-bold shrink-0" title="Review overdue">
                                                Stale
                                            </span>
                                        )}
                                    </div>

                                    {art.summary && (
                                        <p className="text-[11px] text-[#5B6573] line-clamp-2">{art.summary}</p>
                                    )}

                                    <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-100">
                                        <span className="text-[10px] text-[#5B6573] truncate">
                                            {art.category_name || "General"}
                                            {["department", "user_types", "restricted"].includes(art.visibility) && (
                                                <i className="fa-solid fa-lock text-amber-600 ml-1" title="Permission-restricted"></i>
                                            )}
                                        </span>
                                        <div className="flex items-center gap-1 shrink-0">
                                            <button
                                                type="button"
                                                onClick={() => handleQuickPreview(art.id)}
                                                className="px-2 py-1 rounded-lg text-[10px] font-bold text-[#5B6573] hover:bg-slate-100 cursor-pointer"
                                                title="Preview"
                                            >
                                                Preview
                                            </button>
                                            {onSendCard && (
                                                <button
                                                    type="button"
                                                    onClick={() => onSendCard(art)}
                                                    className="px-2 py-1 rounded-lg bg-[#2878C7] hover:bg-[#17365D] text-white text-[10px] font-bold cursor-pointer"
                                                    title="Share article card in chat"
                                                >
                                                    Send
                                                </button>
                                            )}
                                            {onInsertEmailContent && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleInsertIntoEmail(art)}
                                                    className="px-2 py-1 rounded-lg bg-[#2878C7] hover:bg-[#17365D] text-white text-[10px] font-bold cursor-pointer"
                                                >
                                                    Insert
                                                </button>
                                            )}
                                            {onInsertLink && !onInsertEmailContent && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleInsertLink(art)}
                                                    className="px-2 py-1 rounded-lg bg-blue-50 text-[#2878C7] hover:bg-blue-100 text-[10px] font-bold cursor-pointer"
                                                    title="Insert link into text"
                                                >
                                                    Link
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => handleCopyLink(art)}
                                                className="p-1 rounded-lg text-slate-400 hover:text-[#17212F] hover:bg-slate-100 text-[10px] cursor-pointer"
                                                title="Copy permission-aware link"
                                            >
                                                <i className="fa-solid fa-link"></i>
                                            </button>
                                            {mode !== "email" && (
                                                <button
                                                    type="button"
                                                    onClick={() => setEmailShareArticle(art)}
                                                    className="p-1 rounded-lg text-slate-400 hover:text-[#2878C7] hover:bg-blue-50 text-[10px] cursor-pointer"
                                                    title="Share via email"
                                                >
                                                    <i className="fa-solid fa-envelope"></i>
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </>
            )}

            <KbEmailShareModal
                article={emailShareArticle}
                isOpen={Boolean(emailShareArticle)}
                onClose={() => setEmailShareArticle(null)}
            />
        </div>
    );
}
