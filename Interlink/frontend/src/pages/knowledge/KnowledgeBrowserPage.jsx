import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
    searchKbArticles,
    getKbCategories,
    getKbCollections,
    generateKbShareLink
} from "../../api/knowledgeBaseApi";
import { usePermission } from "../../context/PermissionContext";
import { useSubSidebarOverride } from "../../context/SubSidebarContext";
import {
    PriorityBadge,
    StatusBadge,
    VisibilityBadge,
    KbLoadingSkeleton,
    KbEmptyState,
    KbErrorState,
    KbPermissionDeniedState
} from "../../components/knowledge/kbConstants";
import KbEmailShareModal from "../../components/knowledge/KbEmailShareModal";

export default function KnowledgeBrowserPage() {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const user = useMemo(() => JSON.parse(localStorage.getItem("user") || "{}"), []);
    const { hasPermission, isAdmin } = usePermission();

    const [categories, setCategories] = useState([]);
    const [collections, setCollections] = useState([]);
    const [articles, setArticles] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);

    // Filter state synced with URL params
    const [q, setQ] = useState(searchParams.get("q") || "");
    const [categoryId, setCategoryId] = useState(searchParams.get("categoryId") || "");
    const [collectionId, setCollectionId] = useState(searchParams.get("collectionId") || "");
    const [articleType, setArticleType] = useState(searchParams.get("type") || "all");
    const [priority, setPriority] = useState(searchParams.get("priority") || "all");
    const [status, setStatus] = useState(searchParams.get("status") || "published");
    const [tag, setTag] = useState(searchParams.get("tag") || "");
    const [mineOnly, setMineOnly] = useState(false);
    const [staleOnly, setStaleOnly] = useState(false);
    const [sort, setSort] = useState("relevance");
    const [emailShareArticle, setEmailShareArticle] = useState(null);

    const canWrite = isAdmin || hasPermission("knowledge_base", "write");

    useEffect(() => {
        Promise.all([getKbCategories(), getKbCollections()])
            .then(([catRes, colRes]) => {
                setCategories(catRes.data?.categories || []);
                setCollections(colRes.data?.collections || []);
            })
            .catch(() => {});
    }, []);

    const fetchArticles = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            setPermissionDenied(false);
            const res = await searchKbArticles({
                q: q.trim() || undefined,
                categoryId: categoryId || undefined,
                collectionId: collectionId || undefined,
                articleType: articleType !== "all" ? articleType : undefined,
                priority: priority !== "all" ? priority : undefined,
                status,
                includeDrafts: status !== "published" ? "true" : undefined,
                tag: tag.trim() || undefined,
                ownerId: mineOnly ? user.id : undefined,
                staleOnly: staleOnly ? "true" : undefined,
                sort,
                limit: 50
            });
            setArticles(res.data?.articles || []);
        } catch (err) {
            if (err.response?.status === 403) {
                setPermissionDenied(true);
            } else {
                setError(err.response?.data?.message || "Failed to load Knowledge Base catalog.");
            }
        } finally {
            setLoading(false);
        }
    }, [q, categoryId, collectionId, articleType, priority, status, tag, mineOnly, staleOnly, sort, user.id]);

    useEffect(() => {
        const timer = setTimeout(fetchArticles, 200);
        return () => clearTimeout(timer);
    }, [fetchArticles]);

    const handleResetFilters = () => {
        setQ("");
        setCategoryId("");
        setCollectionId("");
        setArticleType("all");
        setPriority("all");
        setStatus("published");
        setTag("");
        setMineOnly(false);
        setStaleOnly(false);
        setSearchParams({});
    };

    const handleCopyShareLink = async (e, article) => {
        e.stopPropagation();
        try {
            const res = await generateKbShareLink(article.id, { channel: "copy_link" });
            await navigator.clipboard.writeText(res.data.shareUrl);
            toast.success(res.data.warning ? "Permission-aware link copied" : "Article link copied!");
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to generate link.");
        }
    };

    useEffect(() => {
        const spCat = searchParams.get("categoryId") || "";
        setCategoryId(spCat);
    }, [searchParams]);

    const kbBrowserSidebarConfig = useMemo(() => {
        if (!categories.length) return null;
        return {
            sections: [
                {
                    id: "kb-live-categories",
                    label: "Categories",
                    defaultOpen: true,
                    items: [
                        {
                            id: "kb-cat-all",
                            label: "All Categories",
                            icon: "fa-solid fa-layer-group",
                            active: !categoryId,
                            onClick: () => {
                                setCategoryId("");
                                const next = new URLSearchParams(searchParams);
                                next.delete("categoryId");
                                setSearchParams(next, { replace: true });
                            },
                        },
                        ...categories.map((cat) => ({
                            id: `kb-cat-${cat.id}`,
                            label: cat.name,
                            icon: `fa-solid ${cat.icon || "fa-folder"}`,
                            active: String(categoryId) === String(cat.id),
                            onClick: () => {
                                setCategoryId(String(cat.id));
                                const next = new URLSearchParams(searchParams);
                                next.set("categoryId", String(cat.id));
                                setSearchParams(next, { replace: true });
                            },
                        })),
                    ],
                },
            ],
        };
    }, [categories, categoryId, searchParams, setSearchParams]);

    useSubSidebarOverride("knowledge", kbBrowserSidebarConfig);

    if (permissionDenied) {
        return <KbPermissionDeniedState onBack={() => navigate("/knowledge")} />;
    }

    const hasActiveFilters = Boolean(q || categoryId || collectionId || articleType !== "all" || priority !== "all" || status !== "published" || tag || mineOnly || staleOnly);

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-5" data-screen-id="KB-01B">
            {/* Top Header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={() => navigate("/knowledge")}
                        className="p-2 rounded-xl bg-white border border-[#E2E8F0] hover:border-[#2878C7] text-[#17212F] text-xs cursor-pointer"
                    >
                        <i className="fa-solid fa-arrow-left"></i>
                    </button>
                    <div>
                        <h1 className="text-xl font-extrabold text-[#17212F]">Category &amp; Article Browser</h1>
                        <p className="text-xs text-[#5B6573]">Filter by category, collection, tags, priority, status, and freshness</p>
                    </div>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => navigate("/knowledge/reviews")}
                        className="px-3.5 py-2 rounded-xl bg-white border border-[#E2E8F0] hover:border-[#2878C7] text-xs font-bold text-[#17212F] cursor-pointer"
                    >
                        Review Queue
                    </button>
                    {canWrite && (
                        <button
                            type="button"
                            onClick={() => navigate("/knowledge/editor")}
                            className="px-4 py-2 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold cursor-pointer"
                        >
                            <i className="fa-solid fa-plus mr-1.5"></i>
                            Create Article
                        </button>
                    )}
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Left Faceted Filters Rail */}
                <aside className="lg:col-span-3 bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-5">
                    <div className="flex items-center justify-between">
                        <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#17365D]">Filters</h2>
                        {hasActiveFilters && (
                            <button
                                type="button"
                                onClick={handleResetFilters}
                                className="text-[11px] font-bold text-[#2878C7] hover:underline cursor-pointer"
                            >
                                Reset All
                            </button>
                        )}
                    </div>

                    {/* Categories */}
                    <div className="space-y-1.5">
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B6573]">Categories</label>
                        <div className="space-y-1 max-h-52 overflow-y-auto pr-1">
                            <button
                                type="button"
                                onClick={() => setCategoryId("")}
                                className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                                    !categoryId ? "bg-[#17365D] text-white" : "text-[#17212F] hover:bg-[#F6F8FB]"
                                }`}
                            >
                                All Categories
                            </button>
                            {categories.map((c) => (
                                <button
                                    key={c.id}
                                    type="button"
                                    onClick={() => setCategoryId(String(c.id))}
                                    className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer ${
                                        String(categoryId) === String(c.id)
                                            ? "bg-[#2878C7] text-white"
                                            : "text-[#17212F] hover:bg-[#F6F8FB]"
                                    }`}
                                >
                                    <i className={`fa-solid ${c.icon || "fa-folder"} text-[11px]`}></i>
                                    <span className="truncate">{c.name}</span>
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Collections */}
                    <div className="space-y-1.5">
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B6573]">Collection</label>
                        <select
                            value={collectionId}
                            onChange={(e) => setCollectionId(e.target.value)}
                            className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]"
                        >
                            <option value="">All Collections</option>
                            {collections.map((col) => (
                                <option key={col.id} value={col.id}>{col.name}</option>
                            ))}
                        </select>
                    </div>

                    {/* Workflow Status */}
                    <div className="space-y-1.5">
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B6573]">Workflow Status</label>
                        <select
                            value={status}
                            onChange={(e) => setStatus(e.target.value)}
                            className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]"
                        >
                            <option value="published">Published</option>
                            <option value="all">All Visible States</option>
                            <option value="draft">Drafts</option>
                            <option value="in_review">In Review</option>
                            <option value="changes_requested">Changes Requested</option>
                            <option value="archived">Archived</option>
                        </select>
                    </div>

                    {/* Priority & Type */}
                    <div className="grid grid-cols-2 gap-2">
                        <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#5B6573] mb-1">Type</label>
                            <select
                                value={articleType}
                                onChange={(e) => setArticleType(e.target.value)}
                                className="w-full px-2 py-1.5 text-xs rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]"
                            >
                                <option value="all">All</option>
                                <option value="article">Articles</option>
                                <option value="faq">FAQs</option>
                            </select>
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#5B6573] mb-1">Priority</label>
                            <select
                                value={priority}
                                onChange={(e) => setPriority(e.target.value)}
                                className="w-full px-2 py-1.5 text-xs rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]"
                            >
                                <option value="all">All</option>
                                <option value="urgent">Urgent</option>
                                <option value="high">High</option>
                                <option value="medium">Medium</option>
                                <option value="low">Low</option>
                            </select>
                        </div>
                    </div>

                    {/* Tag Filter */}
                    <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B6573] mb-1">Tag</label>
                        <input
                            type="text"
                            value={tag}
                            onChange={(e) => setTag(e.target.value)}
                            placeholder="e.g. onboarding"
                            className="w-full px-3 py-1.5 text-xs rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]"
                        />
                    </div>

                    {/* Quick Ownership & Freshness Toggles */}
                    <div className="space-y-2 pt-2 border-t border-[#E2E8F0]">
                        <label className="flex items-center gap-2 text-xs text-[#17212F] cursor-pointer">
                            <input
                                type="checkbox"
                                checked={mineOnly}
                                onChange={(e) => setMineOnly(e.target.checked)}
                                className="rounded border-slate-300"
                            />
                            <span>Owned by me</span>
                        </label>
                        <label className="flex items-center gap-2 text-xs text-[#17212F] cursor-pointer">
                            <input
                                type="checkbox"
                                checked={staleOnly}
                                onChange={(e) => setStaleOnly(e.target.checked)}
                                className="rounded border-slate-300"
                            />
                            <span>Stale / Review overdue only</span>
                        </label>
                    </div>
                </aside>

                {/* Main Results Area */}
                <main className="lg:col-span-9 space-y-4">
                    {/* Search & Sort Toolbar */}
                    <div className="bg-white rounded-2xl border border-[#E2E8F0] p-3 flex flex-wrap items-center gap-3">
                        <div className="relative flex-1 min-w-[200px]">
                            <i className="fa-solid fa-magnifying-glass text-slate-400 text-xs absolute left-3 top-1/2 -translate-y-1/2"></i>
                            <input
                                type="text"
                                value={q}
                                onChange={(e) => setQ(e.target.value)}
                                placeholder="Filter by title, body, summary, or tags..."
                                className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-[#F6F8FB] focus:bg-white focus:outline-none focus:border-[#2878C7]"
                            />
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="text-[11px] font-bold text-[#5B6573]">Sort:</span>
                            <select
                                value={sort}
                                onChange={(e) => setSort(e.target.value)}
                                className="px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-white font-semibold text-[#17212F]"
                            >
                                <option value="relevance">Relevance / Recent</option>
                                <option value="helpful">Most Helpful</option>
                                <option value="views">Most Viewed</option>
                                <option value="priority">Highest Priority</option>
                            </select>
                        </div>
                    </div>

                    {loading ? (
                        <KbLoadingSkeleton count={6} />
                    ) : error ? (
                        <KbErrorState message={error} onRetry={fetchArticles} />
                    ) : articles.length === 0 ? (
                        <KbEmptyState
                            title={hasActiveFilters ? "No matching articles found" : "No articles in this view yet"}
                            description={
                                hasActiveFilters
                                    ? "Try broadening your search terms or clearing some facet filters."
                                    : "Create a new article or FAQ to populate this category."
                            }
                            actionLabel={hasActiveFilters ? "Clear Filters" : canWrite ? "Create Article" : null}
                            onAction={hasActiveFilters ? handleResetFilters : () => navigate("/knowledge/editor")}
                            icon={hasActiveFilters ? "fa-filter-circle-xmark" : "fa-book-open"}
                        />
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {articles.map((art) => (
                                <div
                                    key={art.id}
                                    onClick={() => navigate(`/knowledge/articles/${art.id}`)}
                                    className="bg-white rounded-2xl border border-[#E2E8F0] hover:border-[#2878C7] p-5 space-y-3 cursor-pointer transition-all shadow-2xs hover:shadow-md flex flex-col justify-between"
                                >
                                    <div className="space-y-2">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <StatusBadge status={art.status} />
                                            <PriorityBadge priority={art.priority} />
                                            <VisibilityBadge visibility={art.visibility} />
                                            {art.is_stale && (
                                                <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                                                    <i className="fa-solid fa-triangle-exclamation mr-1"></i>
                                                    Stale
                                                </span>
                                            )}
                                        </div>

                                        <h3 className="text-sm font-bold text-[#17212F] line-clamp-2">
                                            {art.article_type === "faq" && (
                                                <span className="mr-1.5 px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 text-[10px] uppercase font-extrabold">
                                                    FAQ
                                                </span>
                                            )}
                                            {art.title}
                                        </h3>

                                        {art.summary && (
                                            <p className="text-xs text-[#5B6573] line-clamp-2">{art.summary}</p>
                                        )}

                                        {(art.tags?.length > 0 || art.labels?.length > 0) && (
                                            <div className="flex flex-wrap gap-1 pt-1">
                                                {(art.labels || []).map((lbl, idx) => (
                                                    <span
                                                        key={`lbl-${idx}`}
                                                        className="px-2 py-0.5 rounded-md text-[10px] font-bold text-white"
                                                        style={{ backgroundColor: lbl.color || "#17365D" }}
                                                    >
                                                        {lbl.name || lbl}
                                                    </span>
                                                ))}
                                                {(art.tags || []).slice(0, 4).map((t, idx) => (
                                                    <span
                                                        key={`tag-${idx}`}
                                                        className="px-2 py-0.5 rounded-md bg-[#F6F8FB] border border-[#E2E8F0] text-[10px] font-semibold text-[#5B6573]"
                                                    >
                                                        #{t}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-[#5B6573]">
                                        <span className="truncate">
                                            {art.category_name || "General"} • {art.owner_name} • v{art.current_version}
                                        </span>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <span title="Helpful votes" className="text-emerald-600 font-bold mr-1">
                                                <i className="fa-regular fa-thumbs-up mr-1"></i>
                                                {art.helpful_count || 0}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={(e) => handleCopyShareLink(e, art)}
                                                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-[#2878C7] cursor-pointer"
                                                title="Copy permission-aware share link"
                                            >
                                                <i className="fa-solid fa-link"></i>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setEmailShareArticle(art);
                                                }}
                                                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-[#2878C7] cursor-pointer"
                                                title="Share via Email"
                                            >
                                                <i className="fa-solid fa-envelope"></i>
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </main>
            </div>

            <KbEmailShareModal
                article={emailShareArticle}
                isOpen={Boolean(emailShareArticle)}
                onClose={() => setEmailShareArticle(null)}
            />
        </div>
    );
}
