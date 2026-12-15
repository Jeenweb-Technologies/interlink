import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { useSubSidebarOverride } from "../../context/SubSidebarContext";
import {
    getKbHome,
    searchKbArticles,
    createKbCategory,
    createKbCollection
} from "../../api/knowledgeBaseApi";
import {
    PriorityBadge,
    VisibilityBadge,
    KbLoadingSkeleton,
    KbEmptyState,
    KbErrorState,
    KbPermissionDeniedState
} from "../../components/knowledge/kbConstants";

export default function KnowledgeHomePage() {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);
    const [homeData, setHomeData] = useState(null);

    // Hero instant search
    const [searchQuery, setSearchQuery] = useState("");
    const [searching, setSearching] = useState(false);
    const [instantResults, setInstantResults] = useState(null);

    // Highlight tab
    const [activeTab, setActiveTab] = useState("highlights"); // highlights | faqs

    // Taxonomy modals
    const [showCatModal, setShowCatModal] = useState(false);
    const [catForm, setCatForm] = useState({ name: "", description: "", color: "#2878C7", icon: "fa-book-open" });
    const [showColModal, setShowColModal] = useState(false);
    const [colForm, setColForm] = useState({ name: "", description: "", cover_color: "#17365D" });
    const [savingModal, setSavingModal] = useState(false);

    const loadHome = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            setPermissionDenied(false);
            const res = await getKbHome();
            setHomeData(res.data);
        } catch (err) {
            if (err.response?.status === 403) {
                setPermissionDenied(true);
            } else {
                setError(err.response?.data?.message || "Unable to load Knowledge Base Center.");
            }
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadHome();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadHome]);

    useEffect(() => {
        if (!searchQuery.trim()) return;
        const timer = setTimeout(async () => {
            try {
                setSearching(true);
                const res = await searchKbArticles({ q: searchQuery.trim(), status: "published", limit: 8 });
                setInstantResults(res.data?.articles || []);
            } catch {
                setInstantResults([]);
            } finally {
                setSearching(false);
            }
        }, 220);
        return () => clearTimeout(timer);
    }, [searchQuery]);

    const handleCreateCategory = async (e) => {
        e.preventDefault();
        try {
            setSavingModal(true);
            await createKbCategory(catForm);
            toast.success("Category created!");
            setShowCatModal(false);
            setCatForm({ name: "", description: "", color: "#2878C7", icon: "fa-book-open" });
            loadHome();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create category.");
        } finally {
            setSavingModal(false);
        }
    };

    const handleCreateCollection = async (e) => {
        e.preventDefault();
        try {
            setSavingModal(true);
            await createKbCollection(colForm);
            toast.success("Collection created!");
            setShowColModal(false);
            setColForm({ name: "", description: "", cover_color: "#17365D" });
            loadHome();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create collection.");
        } finally {
            setSavingModal(false);
        }
    };

    if (permissionDenied) {
        return <KbPermissionDeniedState onBack={() => navigate("/user/home")} />;
    }

    const stats = homeData?.stats || {};
    const categories = homeData?.categories || [];
    const collections = homeData?.collections || [];

    const kbSubSidebarConfig = useMemo(() => {
        if (!categories.length) return null;
        return {
            sections: [
                {
                    id: "kb-live-categories",
                    label: "Categories",
                    defaultOpen: true,
                    items: categories.map((cat) => ({
                        id: `kb-cat-${cat.id}`,
                        label: cat.name,
                        icon: `fa-solid ${cat.icon || "fa-folder"}`,
                        count: Number(cat.article_count ?? cat.published_count ?? 0) || undefined,
                        path: `/knowledge/browse?categoryId=${cat.id}`,
                    })),
                },
            ],
        };
    }, [categories]);

    useSubSidebarOverride("knowledge", kbSubSidebarConfig);
    const pinned = homeData?.pinned || [];
    const popular = homeData?.popular || [];
    const recent = homeData?.recent || [];
    const faqs = homeData?.faqs || [];

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6" data-screen-id="KB-01">
            {/* Clean Page Toolbar & Search */}
            <div className="space-y-5">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-sky-50 border border-sky-100 text-[#2878C7] flex items-center justify-center text-base shadow-2xs shrink-0">
                            <i className="fa-solid fa-book-open"></i>
                        </div>
                        <div>
                            <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight">
                                Knowledge Base Center
                            </h1>
                            <p className="text-xs sm:text-sm text-[#5B6573] mt-0.5">
                                Search SOPs, guides, FAQs, and internal documentation.
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => navigate("/knowledge/browse")}
                            className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-[#17212F] text-xs font-semibold border border-slate-200 transition-colors cursor-pointer whitespace-nowrap shadow-2xs"
                        >
                            <i className="fa-solid fa-folder-tree mr-1.5 text-[#2878C7]"></i>
                            Browse All
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate("/knowledge/reviews")}
                            className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-[#17212F] text-xs font-semibold border border-slate-200 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shadow-2xs"
                        >
                            <i className="fa-solid fa-clipboard-check text-emerald-600"></i>
                            <span>Review &amp; Health</span>
                            {(stats.pendingReviews > 0 || stats.openStaleAlerts > 0) && (
                                <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                                    {stats.pendingReviews + stats.openStaleAlerts}
                                </span>
                            )}
                        </button>
                        {stats.canWrite && (
                            <button
                                type="button"
                                onClick={() => navigate("/knowledge/editor")}
                                className="px-4 py-2 rounded-xl bg-[#17365D] hover:bg-[#102642] text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                            >
                                <i className="fa-solid fa-plus mr-1.5"></i>
                                New Article / FAQ
                            </button>
                        )}
                    </div>
                </div>

                {/* Clean Search Input */}
                <div className="relative w-full max-w-3xl">
                    <div className="flex items-center bg-white rounded-2xl border border-slate-200/90 px-4 py-2.5 shadow-xs focus-within:border-[#2878C7] focus-within:ring-4 focus-within:ring-blue-500/10 text-[#17212F] transition-all">
                        <i className="fa-solid fa-magnifying-glass text-[#2878C7] text-sm mr-3"></i>
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => {
                                const val = e.target.value;
                                setSearchQuery(val);
                                if (!val.trim()) setInstantResults(null);
                            }}
                            onKeyDown={(e) => {
                                if (e.key === "Enter" && searchQuery.trim()) {
                                    navigate(`/knowledge/browse?q=${encodeURIComponent(searchQuery.trim())}`);
                                }
                            }}
                            placeholder="Search articles, FAQs, tags, or keywords..."
                            className="flex-1 bg-transparent text-sm text-[#17212F] placeholder:text-slate-400 focus:outline-none"
                        />
                        {searching && <i className="fa-solid fa-spinner fa-spin text-[#2878C7] text-xs mr-2"></i>}
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => {
                                    setSearchQuery("");
                                    setInstantResults(null);
                                }}
                                className="text-slate-400 hover:text-slate-600 px-1.5 cursor-pointer"
                            >
                                <i className="fa-solid fa-xmark"></i>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => navigate(`/knowledge/browse?q=${encodeURIComponent(searchQuery.trim())}`)}
                            className="ml-2 px-3.5 py-1.5 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-semibold cursor-pointer transition-colors"
                        >
                            Search
                        </button>
                    </div>

                    {/* Instant Search Results Dropdown */}
                    {instantResults !== null && (
                        <div className="mt-2 bg-white text-[#17212F] rounded-2xl border border-[#E2E8F0] shadow-2xl overflow-hidden max-h-80 overflow-y-auto">
                            {instantResults.length === 0 ? (
                                <div className="p-5 text-center text-xs text-[#5B6573]">
                                    No articles matched "{searchQuery}". Press Enter to search drafts or browse categories.
                                </div>
                            ) : (
                                <div className="divide-y divide-slate-100">
                                    {instantResults.map((art) => (
                                        <button
                                            key={art.id}
                                            type="button"
                                            onClick={() => navigate(`/knowledge/articles/${art.id}`)}
                                            className="w-full px-4 py-3 text-left hover:bg-[#F6F8FB] flex items-center justify-between gap-3 cursor-pointer"
                                        >
                                            <div className="min-w-0">
                                                <p className="text-xs font-bold text-[#17212F] truncate">
                                                    {art.article_type === "faq" && (
                                                        <span className="mr-1.5 px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 text-[9px] uppercase">
                                                            FAQ
                                                        </span>
                                                    )}
                                                    {art.title}
                                                </p>
                                                <p className="text-[11px] text-[#5B6573] truncate mt-0.5">
                                                    {art.category_name || "General"} • {art.summary || "Click to read article"}
                                                </p>
                                            </div>
                                            <PriorityBadge priority={art.priority} />
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* Governance Alert Strip */}
            {!loading && (stats.openStaleAlerts > 0 || stats.pendingReviews > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {stats.openStaleAlerts > 0 && (
                        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                                    <i className="fa-solid fa-clock-rotate-left"></i>
                                </div>
                                <div>
                                    <p className="text-xs font-bold text-amber-900">
                                        {stats.openStaleAlerts} Stale Content Alert{stats.openStaleAlerts > 1 ? "s" : ""}
                                    </p>
                                    <p className="text-[11px] text-amber-700">
                                        Articles you own have reached their scheduled review date or received unhelpful feedback.
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => navigate("/knowledge/reviews?tab=stale")}
                                className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 cursor-pointer"
                            >
                                Review Now
                            </button>
                        </div>
                    )}

                    {stats.pendingReviews > 0 && (
                        <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-4 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                                    <i className="fa-solid fa-file-signature"></i>
                                </div>
                                <div>
                                    <p className="text-xs font-bold text-indigo-900">
                                        {stats.pendingReviews} Article{stats.pendingReviews > 1 ? "s" : ""} Awaiting Approval
                                    </p>
                                    <p className="text-[11px] text-indigo-700">
                                        Review submitted drafts, compare changes, and approve for publication.
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => navigate("/knowledge/reviews")}
                                className="px-3 py-1.5 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold shrink-0 cursor-pointer"
                            >
                                Open Queue
                            </button>
                        </div>
                    )}
                </div>
            )}

            {loading ? (
                <KbLoadingSkeleton count={4} />
            ) : error ? (
                <KbErrorState message={error} onRetry={loadHome} />
            ) : (
                <>
                    {/* Categories Section */}
                    <section className="space-y-3">
                        <div className="flex items-center justify-between">
                            <div>
                                <h2 className="text-base font-bold text-[#17212F]">Browse by Category</h2>
                            </div>
                            <div className="flex items-center gap-2">
                                {stats.canReview && (
                                    <button
                                        type="button"
                                        onClick={() => setShowCatModal(true)}
                                        className="px-3 py-1.5 rounded-xl bg-white border border-[#E2E8F0] hover:border-[#2878C7] text-xs font-bold text-[#17212F] cursor-pointer"
                                    >
                                        <i className="fa-solid fa-plus mr-1 text-[#2878C7]"></i>
                                        Add Category
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => navigate("/knowledge/browse")}
                                    className="text-xs font-bold text-[#2878C7] hover:underline cursor-pointer"
                                >
                                    View All →
                                </button>
                            </div>
                        </div>

                        {categories.length === 0 ? (
                            <KbEmptyState
                                title="No categories yet"
                                description="Create your first category to start organizing articles and FAQs."
                            />
                        ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                                {categories.map((cat) => (
                                    <button
                                        key={cat.id}
                                        type="button"
                                        onClick={() => navigate(`/knowledge/browse?categoryId=${cat.id}`)}
                                        className="bg-white rounded-2xl border border-[#E2E8F0] hover:border-[#2878C7] p-5 text-left transition-all shadow-2xs hover:shadow-md group cursor-pointer flex items-start gap-4"
                                    >
                                        <div
                                            className="w-11 h-11 rounded-xl text-white flex items-center justify-center shrink-0 text-base shadow-xs"
                                            style={{ backgroundColor: cat.color || "#2878C7" }}
                                        >
                                            <i className={`fa-solid ${cat.icon || "fa-book-open"}`}></i>
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center justify-between gap-2">
                                                <h3 className="text-sm font-bold text-[#17212F] group-hover:text-[#2878C7] truncate">
                                                    {cat.name}
                                                </h3>
                                                <span className="px-2 py-0.5 rounded-full bg-[#F6F8FB] border border-[#E2E8F0] text-[11px] font-bold text-[#5B6573] shrink-0">
                                                    {cat.article_count || 0}
                                                </span>
                                            </div>
                                            <p className="text-xs text-[#5B6573] line-clamp-2 mt-1">
                                                {cat.description || "Browse guides, policies, and FAQs."}
                                            </p>
                                        </div>
                                    </button>
                                ))}
                            </div>
                        )}
                    </section>

                    {/* Collections Strip */}
                    <section className="space-y-3">
                        <div className="flex items-center justify-between">
                            <div>
                                <h2 className="text-base font-bold text-[#17212F]">Curated Collections</h2>
                            </div>
                            {stats.canWrite && (
                                <button
                                    type="button"
                                    onClick={() => setShowColModal(true)}
                                    className="px-3 py-1.5 rounded-xl bg-white border border-[#E2E8F0] hover:border-[#2878C7] text-xs font-bold text-[#17212F] cursor-pointer"
                                >
                                    <i className="fa-solid fa-layer-group mr-1 text-[#2878C7]"></i>
                                    New Collection
                                </button>
                            )}
                        </div>
                        {collections.length === 0 ? (
                            <div className="bg-white rounded-2xl border border-dashed border-[#E2E8F0] p-5 text-xs text-[#5B6573] text-center">
                                No collections created yet. Group related articles across categories into curated handbooks.
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                {collections.map((col) => (
                                    <button
                                        key={col.id}
                                        type="button"
                                        onClick={() => navigate(`/knowledge/browse?collectionId=${col.id}`)}
                                        className="bg-white rounded-2xl border border-[#E2E8F0] hover:border-[#2878C7] p-4 text-left transition-all cursor-pointer flex items-center gap-3"
                                    >
                                        <div
                                            className="w-10 h-10 rounded-xl text-white flex items-center justify-center shrink-0"
                                            style={{ backgroundColor: col.cover_color || "#17365D" }}
                                        >
                                            <i className={`fa-solid ${col.icon || "fa-layer-group"}`}></i>
                                        </div>
                                        <div className="min-w-0">
                                            <h4 className="text-xs font-bold text-[#17212F] truncate">{col.name}</h4>
                                            <p className="text-[11px] text-[#5B6573]">{col.article_count || 0} articles</p>
                                        </div>
                                    </button>
                                ))}
                            </div>
                        )}
                    </section>

                    {/* Popular, Pinned, Recently Updated & FAQs */}
                    <section className="space-y-4">
                        <div className="flex items-center gap-2 border-b border-[#E2E8F0] pb-2">
                            <button
                                type="button"
                                onClick={() => setActiveTab("highlights")}
                                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                                    activeTab === "highlights" ? "bg-[#17365D] text-white" : "text-[#5B6573] hover:bg-white"
                                }`}
                            >
                                Pinned, Popular &amp; Recent
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab("faqs")}
                                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                                    activeTab === "faqs" ? "bg-[#17365D] text-white" : "text-[#5B6573] hover:bg-white"
                                }`}
                            >
                                Top FAQs ({faqs.length})
                            </button>
                        </div>

                        {activeTab === "highlights" ? (
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                                {/* Most Helpful & Pinned */}
                                <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-3">
                                    <h3 className="text-sm font-bold text-[#17212F] flex items-center gap-2">
                                        <i className="fa-solid fa-star text-amber-500"></i>
                                        Featured &amp; Most Helpful
                                    </h3>
                                    {(pinned.length > 0 ? pinned : popular).length === 0 ? (
                                        <p className="text-xs text-[#5B6573] py-4">No published articles yet. Create your first article to get started.</p>
                                    ) : (
                                        <div className="divide-y divide-slate-100">
                                            {(pinned.length > 0 ? pinned : popular).map((art) => (
                                                <button
                                                    key={art.id}
                                                    type="button"
                                                    onClick={() => navigate(`/knowledge/articles/${art.id}`)}
                                                    className="w-full py-3 text-left hover:bg-[#F6F8FB] px-2 rounded-xl transition-colors flex items-start justify-between gap-3 cursor-pointer"
                                                >
                                                    <div className="min-w-0">
                                                        <p className="text-xs font-bold text-[#17212F] truncate">
                                                            {art.is_pinned && <i className="fa-solid fa-thumbtack text-[#2878C7] mr-1.5"></i>}
                                                            {art.title}
                                                        </p>
                                                        <p className="text-[11px] text-[#5B6573] truncate mt-0.5">
                                                            {art.category_name || "General"} • {art.helpful_count || 0} helpful • {art.view_count || 0} views
                                                        </p>
                                                    </div>
                                                    <PriorityBadge priority={art.priority} />
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                {/* Recently Updated */}
                                <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-3">
                                    <h3 className="text-sm font-bold text-[#17212F] flex items-center gap-2">
                                        <i className="fa-solid fa-clock text-[#2878C7]"></i>
                                        Recently Updated
                                    </h3>
                                    {recent.length === 0 ? (
                                        <p className="text-xs text-[#5B6573] py-4">No recently updated articles.</p>
                                    ) : (
                                        <div className="divide-y divide-slate-100">
                                            {recent.map((art) => (
                                                <button
                                                    key={art.id}
                                                    type="button"
                                                    onClick={() => navigate(`/knowledge/articles/${art.id}`)}
                                                    className="w-full py-3 text-left hover:bg-[#F6F8FB] px-2 rounded-xl transition-colors flex items-start justify-between gap-3 cursor-pointer"
                                                >
                                                    <div className="min-w-0">
                                                        <p className="text-xs font-bold text-[#17212F] truncate">{art.title}</p>
                                                        <p className="text-[11px] text-[#5B6573] truncate mt-0.5">
                                                            Owner: {art.owner_name} • Updated {new Date(art.updated_at).toLocaleDateString()}
                                                        </p>
                                                    </div>
                                                    <VisibilityBadge visibility={art.visibility} />
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        ) : faqs.length === 0 ? (
                            <KbEmptyState
                                title="No published FAQs yet"
                                description="Create an FAQ article using the FAQ Q&A template."
                                actionLabel={stats.canWrite ? "Create FAQ" : null}
                                onAction={() => navigate("/knowledge/editor?type=faq")}
                                icon="fa-circle-question"
                            />
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {faqs.map((faq) => (
                                    <div
                                        key={faq.id}
                                        onClick={() => navigate(`/knowledge/articles/${faq.id}`)}
                                        className="bg-white rounded-2xl border border-[#E2E8F0] hover:border-[#2878C7] p-5 space-y-2 cursor-pointer transition-all"
                                    >
                                        <div className="flex items-center justify-between">
                                            <span className="px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200 text-[10px] font-bold uppercase">
                                                FAQ • {faq.category_name || "General"}
                                            </span>
                                            <span className="text-[11px] text-[#5B6573]">
                                                {(faq.faq_items || []).length} Q&amp;As
                                            </span>
                                        </div>
                                        <h4 className="text-sm font-bold text-[#17212F]">{faq.title}</h4>
                                        {faq.summary && <p className="text-xs text-[#5B6573] line-clamp-2">{faq.summary}</p>}
                                    </div>
                                ))}
                            </div>
                        )}
                    </section>
                </>
            )}

            {/* Add Category Modal */}
            {showCatModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60">
                    <form onSubmit={handleCreateCategory} className="bg-white rounded-2xl border border-[#E2E8F0] w-full max-w-md p-5 space-y-4 shadow-2xl">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-[#17212F]">Create Knowledge Category</h3>
                            <button type="button" onClick={() => setShowCatModal(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                                <i className="fa-solid fa-xmark"></i>
                            </button>
                        </div>
                        <input
                            type="text"
                            required
                            value={catForm.name}
                            onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
                            placeholder="Category name (e.g., Security & Compliance)"
                            className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                        />
                        <textarea
                            rows={2}
                            value={catForm.description}
                            onChange={(e) => setCatForm({ ...catForm, description: e.target.value })}
                            placeholder="Short description..."
                            className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                        />
                        <div className="flex items-center gap-3">
                            <label className="text-xs font-semibold text-[#5B6573]">Accent Color:</label>
                            <input
                                type="color"
                                value={catForm.color}
                                onChange={(e) => setCatForm({ ...catForm, color: e.target.value })}
                                className="h-8 w-12 rounded cursor-pointer border border-[#E2E8F0]"
                            />
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setShowCatModal(false)} className="px-3.5 py-2 rounded-xl bg-slate-100 text-xs font-bold cursor-pointer">
                                Cancel
                            </button>
                            <button type="submit" disabled={savingModal} className="px-4 py-2 rounded-xl bg-[#2878C7] text-white text-xs font-bold cursor-pointer">
                                {savingModal ? "Saving..." : "Create"}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Add Collection Modal */}
            {showColModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60">
                    <form onSubmit={handleCreateCollection} className="bg-white rounded-2xl border border-[#E2E8F0] w-full max-w-md p-5 space-y-4 shadow-2xl">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-[#17212F]">Create Curated Collection</h3>
                            <button type="button" onClick={() => setShowColModal(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                                <i className="fa-solid fa-xmark"></i>
                            </button>
                        </div>
                        <input
                            type="text"
                            required
                            value={colForm.name}
                            onChange={(e) => setColForm({ ...colForm, name: e.target.value })}
                            placeholder="Collection name (e.g., New Hire Week 1)"
                            className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                        />
                        <textarea
                            rows={2}
                            value={colForm.description}
                            onChange={(e) => setColForm({ ...colForm, description: e.target.value })}
                            placeholder="Collection description..."
                            className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                        />
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setShowColModal(false)} className="px-3.5 py-2 rounded-xl bg-slate-100 text-xs font-bold cursor-pointer">
                                Cancel
                            </button>
                            <button type="submit" disabled={savingModal} className="px-4 py-2 rounded-xl bg-[#17365D] text-white text-xs font-bold cursor-pointer">
                                {savingModal ? "Saving..." : "Create"}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
