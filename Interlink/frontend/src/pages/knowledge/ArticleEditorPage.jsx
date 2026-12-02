import { useState, useEffect, useMemo } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import ReactQuill from "react-quill-new";
import "react-quill-new/dist/quill.snow.css";
import toast from "react-hot-toast";
import {
    getKbCategories,
    getKbCollections,
    getKbTemplates,
    getKbArticleById,
    createKbArticle,
    updateKbArticle
} from "../../api/knowledgeBaseApi";
import { getDepartments } from "../../api/departmentApi";
import { getUserTypes } from "../../api/userTypeMasterApi";
import { getAvailableUsersForChat } from "../../api/chatApi";
import { usePermission } from "../../context/PermissionContext";
import { LABEL_PALETTE } from "../../components/knowledge/kbTokens";
import { KbLoadingSkeleton, KbPermissionDeniedState } from "../../components/knowledge/kbConstants";

export default function ArticleEditorPage() {
    const { id } = useParams();
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const isEdit = Boolean(id);
    const currentUser = useMemo(() => JSON.parse(localStorage.getItem("user") || "{}"), []);
    const { hasPermission, isAdmin } = usePermission();

    const canReviewOrPublish = isAdmin || hasPermission("knowledge_base", "update");
    const canWrite = isAdmin || hasPermission("knowledge_base", "write");

    const [loading, setLoading] = useState(isEdit);
    const [apiPermissionDenied, setApiPermissionDenied] = useState(false);
    const permissionDenied = (!isEdit && !canWrite) || apiPermissionDenied;
    const [saving, setSaving] = useState(false);

    // Reference data
    const [categories, setCategories] = useState([]);
    const [collections, setCollections] = useState([]);
    const [templates, setTemplates] = useState([]);
    const [departments, setDepartments] = useState([]);
    const [userTypes, setUserTypes] = useState([]);
    const [users, setUsers] = useState([]);

    // Form fields
    const [title, setTitle] = useState("");
    const [summary, setSummary] = useState("");
    const [articleType, setArticleType] = useState(searchParams.get("type") === "faq" ? "faq" : "article");
    const [categoryId, setCategoryId] = useState("");
    const [templateId, setTemplateId] = useState("");
    const [selectedCollectionIds, setSelectedCollectionIds] = useState([]);
    const [contentHtml, setContentHtml] = useState("");
    const [faqItems, setFaqItems] = useState([{ question: "", answer: "" }]);
    const [tags, setTags] = useState([]);
    const [tagInput, setTagInput] = useState("");
    const [labels, setLabels] = useState([]);
    const [priority, setPriority] = useState("medium");
    const [ownerId, setOwnerId] = useState(String(currentUser.id || ""));
    const [reviewIntervalDays, setReviewIntervalDays] = useState(90);
    const [nextReviewDate, setNextReviewDate] = useState(() => {
        const d = new Date();
        d.setDate(d.getDate() + 90);
        return d.toISOString().slice(0, 10);
    });
    const [isPinned, setIsPinned] = useState(false);

    // Visibility & ACL permissions
    const [visibility, setVisibility] = useState("company");
    const [aclTargets, setAclTargets] = useState([]); // [{ target_type, target_id, access_level }]
    const [changeSummary, setChangeSummary] = useState("");

    useEffect(() => {
        Promise.all([
            getKbCategories(),
            getKbCollections(),
            getKbTemplates(),
            getDepartments().catch(() => ({ data: { departments: [] } })),
            getUserTypes().catch(() => ({ data: { userTypes: [] } })),
            getAvailableUsersForChat().catch(() => ({ data: { users: [] } }))
        ]).then(([catR, colR, tplR, deptR, utR, usrR]) => {
            setCategories(catR.data?.categories || []);
            setCollections(colR.data?.collections || []);
            setTemplates(tplR.data?.templates || []);
            setDepartments(deptR.data?.departments || deptR.data?.data || []);
            setUserTypes(utR.data?.userTypes || utR.data?.data || []);
            setUsers(usrR.data?.users || []);
        });
    }, []);

    useEffect(() => {
        if (!isEdit) return;
        const timer = setTimeout(() => setLoading(true), 0);
        getKbArticleById(id, { trackView: "false" })
            .then((res) => {
                if (!res.data?.capabilities?.canEdit) {
                    setApiPermissionDenied(true);
                    return;
                }
                const a = res.data.article;
                setTitle(a.title || "");
                setSummary(a.summary || "");
                setArticleType(a.article_type || "article");
                setCategoryId(a.category_id ? String(a.category_id) : "");
                setContentHtml(a.content_html || "");
                setFaqItems(Array.isArray(a.faq_items) && a.faq_items.length > 0 ? a.faq_items : [{ question: "", answer: "" }]);
                setTags(a.tags || []);
                setLabels(a.labels || []);
                setPriority(a.priority || "medium");
                setOwnerId(String(a.owner_id || currentUser.id || ""));
                setReviewIntervalDays(a.review_interval_days || 90);
                setNextReviewDate(a.next_review_date ? String(a.next_review_date).slice(0, 10) : "");
                setIsPinned(Boolean(a.is_pinned));
                setVisibility(a.visibility || "company");
                setSelectedCollectionIds((res.data.collections || []).map((c) => c.id));
                setAclTargets(res.data.permissions || []);
            })
            .catch((err) => {
                if (err.response?.status === 403) setApiPermissionDenied(true);
                else toast.error(err.response?.data?.message || "Failed to load article.");
            })
            .finally(() => setLoading(false));
        return () => clearTimeout(timer);
    }, [id, isEdit, currentUser.id]);

    const applyTemplate = (tplId) => {
        setTemplateId(tplId);
        const tpl = templates.find((t) => String(t.id) === String(tplId));
        if (!tpl) return;
        setArticleType(tpl.article_type === "faq" ? "faq" : "article");
        if (tpl.content_html) setContentHtml(tpl.content_html);
        if (Array.isArray(tpl.faq_items) && tpl.faq_items.length > 0) setFaqItems(tpl.faq_items);
        if (Array.isArray(tpl.default_tags)) setTags(tpl.default_tags);
        if (tpl.default_priority) setPriority(tpl.default_priority);
        if (tpl.default_category_id) setCategoryId(String(tpl.default_category_id));
        toast.success(`Applied "${tpl.name}" template`);
    };

    const handleAddTag = () => {
        const clean = tagInput.trim().toLowerCase().replace(/^#/, "");
        if (!clean) return;
        if (!tags.includes(clean)) setTags((prev) => [...prev, clean]);
        setTagInput("");
    };

    const toggleLabel = (lbl) => {
        const exists = labels.some((l) => (l.name || l) === lbl.name);
        if (exists) {
            setLabels((prev) => prev.filter((l) => (l.name || l) !== lbl.name));
        } else {
            setLabels((prev) => [...prev, lbl]);
        }
    };

    const toggleAclTarget = (targetType, targetId) => {
        const numId = Number(targetId);
        const exists = aclTargets.some((p) => p.target_type === targetType && Number(p.target_id) === numId);
        if (exists) {
            setAclTargets((prev) => prev.filter((p) => !(p.target_type === targetType && Number(p.target_id) === numId)));
        } else {
            setAclTargets((prev) => [...prev, { target_type: targetType, target_id: numId, access_level: "view" }]);
        }
    };

    const handleSave = async (targetStatus) => {
        if (!title.trim()) {
            toast.error("Please enter an article title.");
            return;
        }
        const cleanedFaqs = articleType === "faq" ? faqItems.filter((f) => f.question.trim() || f.answer.trim()) : null;

        const payload = {
            title: title.trim(),
            summary: summary.trim(),
            article_type: articleType,
            category_id: categoryId ? parseInt(categoryId, 10) : null,
            template_id: templateId ? parseInt(templateId, 10) : null,
            owner_id: ownerId ? parseInt(ownerId, 10) : currentUser.id,
            content_html: contentHtml,
            faq_items: cleanedFaqs,
            tags,
            labels,
            priority,
            visibility,
            is_pinned: isPinned,
            review_interval_days: parseInt(reviewIntervalDays, 10) || 90,
            next_review_date: nextReviewDate || undefined,
            status: targetStatus,
            collection_ids: selectedCollectionIds,
            permissions: aclTargets,
            change_summary: changeSummary.trim() || (isEdit ? "Updated article" : "Initial draft")
        };

        try {
            setSaving(true);
            if (isEdit) {
                await updateKbArticle(id, payload);
                toast.success(targetStatus === "published" ? "Published new version!" : targetStatus === "in_review" ? "Submitted for review!" : "Draft saved!");
                navigate(`/knowledge/articles/${id}`);
            } else {
                const res = await createKbArticle(payload);
                toast.success(targetStatus === "published" ? "Article published!" : "Article created!");
                navigate(`/knowledge/articles/${res.data.id}`);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save article.");
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="p-6 max-w-6xl mx-auto">
                <KbLoadingSkeleton count={3} />
            </div>
        );
    }

    if (permissionDenied) {
        return <KbPermissionDeniedState onBack={() => navigate("/knowledge")} />;
    }

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6" data-screen-id="KB-03">
            <div className="max-w-7xl mx-auto space-y-5">
                {/* Header */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            onClick={() => navigate(isEdit ? `/knowledge/articles/${id}` : "/knowledge")}
                            className="p-2 rounded-xl bg-white border border-[#E2E8F0] hover:border-[#2878C7] text-xs cursor-pointer"
                        >
                            <i className="fa-solid fa-arrow-left"></i>
                        </button>
                        <div>
                            <h1 className="text-xl font-extrabold text-[#17212F]">
                                {isEdit ? "Edit Knowledge Article" : "New Knowledge Article / FAQ"}
                            </h1>
                            <p className="text-xs text-[#5B6573]">Draft, apply templates, configure audience permissions, and submit for review</p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleSave("draft")}
                            className="px-4 py-2 rounded-xl bg-white border border-[#E2E8F0] hover:border-[#2878C7] text-xs font-bold text-[#17212F] cursor-pointer"
                        >
                            Save Draft
                        </button>
                        <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleSave("in_review")}
                            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                        >
                            Submit for Review
                        </button>
                        {canReviewOrPublish && (
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() => handleSave("published")}
                                className="px-4 py-2 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold cursor-pointer"
                            >
                                {saving ? "Saving..." : "Publish Now"}
                            </button>
                        )}
                    </div>
                </div>

                {/* Template Bar (new articles) */}
                {!isEdit && templates.length > 0 && (
                    <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-[#17365D] mr-2">
                            <i className="fa-solid fa-wand-magic-sparkles text-[#2878C7] mr-1.5"></i>
                            Start from Template:
                        </span>
                        {templates.map((tpl) => (
                            <button
                                key={tpl.id}
                                type="button"
                                onClick={() => applyTemplate(tpl.id)}
                                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer transition-all ${
                                    String(templateId) === String(tpl.id)
                                        ? "bg-[#17365D] text-white border-[#17365D]"
                                        : "bg-[#F6F8FB] text-[#17212F] border-[#E2E8F0] hover:border-[#2878C7]"
                                }`}
                            >
                                {tpl.name}
                            </button>
                        ))}
                    </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                    {/* Main Authoring Canvas */}
                    <div className="lg:col-span-8 space-y-4">
                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
                            <div className="flex items-center justify-between gap-3">
                                <div className="flex rounded-xl border border-[#E2E8F0] overflow-hidden text-xs font-bold">
                                    <button
                                        type="button"
                                        onClick={() => setArticleType("article")}
                                        className={`px-3.5 py-1.5 cursor-pointer ${
                                            articleType === "article" ? "bg-[#17365D] text-white" : "bg-white text-[#5B6573]"
                                        }`}
                                    >
                                        Rich Article
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setArticleType("faq")}
                                        className={`px-3.5 py-1.5 cursor-pointer ${
                                            articleType === "faq" ? "bg-purple-700 text-white" : "bg-white text-[#5B6573]"
                                        }`}
                                    >
                                        FAQ Q&amp;A Builder
                                    </button>
                                </div>
                                <input
                                    type="text"
                                    value={changeSummary}
                                    onChange={(e) => setChangeSummary(e.target.value)}
                                    placeholder="Version change note (e.g., Updated VPN steps)"
                                    className="flex-1 px-3 py-1.5 text-xs rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]"
                                />
                            </div>

                            <input
                                type="text"
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                placeholder="Enter clear, searchable title..."
                                className="w-full px-4 py-3 text-base font-bold rounded-xl border border-[#E2E8F0] focus:outline-none focus:ring-2 focus:ring-[#2878C7]/20 focus:border-[#2878C7]"
                            />

                            <textarea
                                rows={2}
                                value={summary}
                                onChange={(e) => setSummary(e.target.value)}
                                placeholder="Short executive summary shown in search results, Chat cards, and Email suggestions..."
                                className="w-full px-4 py-2.5 text-xs rounded-xl border border-[#E2E8F0] bg-[#F6F8FB] focus:bg-white focus:outline-none focus:border-[#2878C7] resize-none"
                            />

                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B6573] mb-1.5">
                                    {articleType === "faq" ? "Introductory Notes (Optional)" : "Article Content"}
                                </label>
                                <div className="rounded-xl overflow-hidden border border-[#E2E8F0]">
                                    <ReactQuill
                                        theme="snow"
                                        value={contentHtml}
                                        onChange={setContentHtml}
                                        className="bg-white min-h-[260px]"
                                    />
                                </div>
                            </div>

                            {articleType === "faq" && (
                                <div className="space-y-3 pt-2 border-t border-[#E2E8F0]">
                                    <div className="flex items-center justify-between">
                                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#17365D]">
                                            FAQ Question &amp; Answer Pairs
                                        </h3>
                                        <button
                                            type="button"
                                            onClick={() => setFaqItems((prev) => [...prev, { question: "", answer: "" }])}
                                            className="px-3 py-1 rounded-lg bg-purple-50 text-purple-700 border border-purple-200 text-xs font-bold cursor-pointer"
                                        >
                                            + Add Q&amp;A
                                        </button>
                                    </div>
                                    {faqItems.map((item, idx) => (
                                        <div key={idx} className="p-3.5 rounded-xl bg-[#F6F8FB] border border-[#E2E8F0] space-y-2">
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-[11px] font-bold text-[#17365D]">Question #{idx + 1}</span>
                                                {faqItems.length > 1 && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setFaqItems((prev) => prev.filter((_, i) => i !== idx))}
                                                        className="text-rose-500 text-xs cursor-pointer"
                                                    >
                                                        Remove
                                                    </button>
                                                )}
                                            </div>
                                            <input
                                                type="text"
                                                value={item.question}
                                                onChange={(e) =>
                                                    setFaqItems((prev) =>
                                                        prev.map((q, i) => (i === idx ? { ...q, question: e.target.value } : q))
                                                    )
                                                }
                                                placeholder="Question..."
                                                className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white"
                                            />
                                            <textarea
                                                rows={3}
                                                value={item.answer}
                                                onChange={(e) =>
                                                    setFaqItems((prev) =>
                                                        prev.map((q, i) => (i === idx ? { ...q, answer: e.target.value } : q))
                                                    )
                                                }
                                                placeholder="Clear, concise answer..."
                                                className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white"
                                            />
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Right Metadata, Taxonomy & Permissions Inspector */}
                    <aside className="lg:col-span-4 space-y-4">
                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-4">
                            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#17365D]">
                                Classification &amp; Ownership
                            </h3>

                            <div>
                                <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Category</label>
                                <select
                                    value={categoryId}
                                    onChange={(e) => setCategoryId(e.target.value)}
                                    className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]"
                                >
                                    <option value="">Uncategorized</option>
                                    {categories.map((c) => (
                                        <option key={c.id} value={c.id}>{c.name}</option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Collections</label>
                                <div className="flex flex-wrap gap-1.5">
                                    {collections.map((col) => {
                                        const active = selectedCollectionIds.includes(col.id);
                                        return (
                                            <button
                                                key={col.id}
                                                type="button"
                                                onClick={() =>
                                                    setSelectedCollectionIds((prev) =>
                                                        active ? prev.filter((x) => x !== col.id) : [...prev, col.id]
                                                    )
                                                }
                                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                                                    active
                                                        ? "bg-[#17365D] text-white border-[#17365D]"
                                                        : "bg-[#F6F8FB] text-[#5B6573] border-[#E2E8F0]"
                                                }`}
                                            >
                                                {col.name}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                                <div>
                                    <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Priority</label>
                                    <select
                                        value={priority}
                                        onChange={(e) => setPriority(e.target.value)}
                                        className="w-full px-2.5 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]"
                                    >
                                        <option value="low">Low</option>
                                        <option value="medium">Medium</option>
                                        <option value="high">High</option>
                                        <option value="urgent">Urgent</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Article Owner</label>
                                    <select
                                        value={ownerId}
                                        onChange={(e) => setOwnerId(e.target.value)}
                                        className="w-full px-2.5 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]"
                                    >
                                        <option value={currentUser.id}>Me ({currentUser.name || "Current User"})</option>
                                        {users
                                            .filter((u) => String(u.id) !== String(currentUser.id))
                                            .map((u) => (
                                                <option key={u.id} value={u.id}>{u.name}</option>
                                            ))}
                                    </select>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                                <div>
                                    <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Review Interval</label>
                                    <select
                                        value={reviewIntervalDays}
                                        onChange={(e) => {
                                            const days = Number(e.target.value);
                                            setReviewIntervalDays(days);
                                            const d = new Date();
                                            d.setDate(d.getDate() + days);
                                            setNextReviewDate(d.toISOString().slice(0, 10));
                                        }}
                                        className="w-full px-2.5 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]"
                                    >
                                        <option value={30}>30 days</option>
                                        <option value={90}>90 days</option>
                                        <option value={180}>180 days</option>
                                        <option value={365}>365 days</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Next Review Date</label>
                                    <input
                                        type="date"
                                        value={nextReviewDate}
                                        onChange={(e) => setNextReviewDate(e.target.value)}
                                        className="w-full px-2.5 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]"
                                    />
                                </div>
                            </div>

                            {/* Tags */}
                            <div>
                                <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Tags</label>
                                <div className="flex gap-1.5 mb-2">
                                    <input
                                        type="text"
                                        value={tagInput}
                                        onChange={(e) => setTagInput(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter") {
                                                e.preventDefault();
                                                handleAddTag();
                                            }
                                        }}
                                        placeholder="Add tag..."
                                        className="flex-1 px-2.5 py-1.5 text-xs rounded-xl border border-[#E2E8F0]"
                                    />
                                    <button
                                        type="button"
                                        onClick={handleAddTag}
                                        className="px-3 py-1.5 rounded-xl bg-slate-100 text-xs font-bold cursor-pointer"
                                    >
                                        Add
                                    </button>
                                </div>
                                <div className="flex flex-wrap gap-1">
                                    {tags.map((t) => (
                                        <span key={t} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F6F8FB] border border-[#E2E8F0] text-[11px]">
                                            #{t}
                                            <button type="button" onClick={() => setTags((p) => p.filter((x) => x !== t))} className="text-slate-400 hover:text-rose-600 cursor-pointer">
                                                ×
                                            </button>
                                        </span>
                                    ))}
                                </div>
                            </div>

                            {/* Labels */}
                            <div>
                                <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Labels</label>
                                <div className="flex flex-wrap gap-1.5">
                                    {LABEL_PALETTE.map((lbl) => {
                                        const active = labels.some((l) => (l.name || l) === lbl.name);
                                        return (
                                            <button
                                                key={lbl.name}
                                                type="button"
                                                onClick={() => toggleLabel(lbl)}
                                                className={`px-2 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-all ${
                                                    active ? "text-white border-transparent" : "bg-white text-[#5B6573] border-[#E2E8F0]"
                                                }`}
                                                style={active ? { backgroundColor: lbl.color } : undefined}
                                            >
                                                {lbl.name}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            <label className="flex items-center gap-2 text-xs text-[#17212F] pt-1 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={isPinned}
                                    onChange={(e) => setIsPinned(e.target.checked)}
                                    className="rounded border-slate-300"
                                />
                                <span>Pin to Knowledge Home featured section</span>
                            </label>
                        </div>

                        {/* Audience Visibility & ACL */}
                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-3">
                            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#17365D]">
                                Permission-Aware Visibility
                            </h3>
                            <select
                                value={visibility}
                                onChange={(e) => setVisibility(e.target.value)}
                                className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-[#F6F8FB] font-semibold"
                            >
                                <option value="company">Company-Wide (Active Company)</option>
                                <option value="organization">All Organization (Multi-Company)</option>
                                <option value="department">Specific Departments Only</option>
                                <option value="user_types">Specific User Roles Only</option>
                                <option value="restricted">Strictly Restricted (Selected Users/Teams)</option>
                            </select>

                            {(visibility === "department" || visibility === "restricted") && departments.length > 0 && (
                                <div className="space-y-1">
                                    <p className="text-[11px] font-bold text-[#5B6573]">Allowed Departments</p>
                                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                                        {departments.map((d) => {
                                            const active = aclTargets.some((p) => p.target_type === "department" && Number(p.target_id) === Number(d.id));
                                            return (
                                                <button
                                                    key={d.id}
                                                    type="button"
                                                    onClick={() => toggleAclTarget("department", d.id)}
                                                    className={`px-2 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                                                        active ? "bg-[#2878C7] text-white border-[#2878C7]" : "bg-[#F6F8FB] text-[#5B6573] border-[#E2E8F0]"
                                                    }`}
                                                >
                                                    {d.department_name || d.name}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {(visibility === "user_types" || visibility === "restricted") && userTypes.length > 0 && (
                                <div className="space-y-1">
                                    <p className="text-[11px] font-bold text-[#5B6573]">Allowed User Types</p>
                                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                                        {userTypes.map((ut) => {
                                            const active = aclTargets.some((p) => p.target_type === "user_type" && Number(p.target_id) === Number(ut.id));
                                            return (
                                                <button
                                                    key={ut.id}
                                                    type="button"
                                                    onClick={() => toggleAclTarget("user_type", ut.id)}
                                                    className={`px-2 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                                                        active ? "bg-[#17365D] text-white border-[#17365D]" : "bg-[#F6F8FB] text-[#5B6573] border-[#E2E8F0]"
                                                    }`}
                                                >
                                                    {ut.type_name}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {visibility === "restricted" && users.length > 0 && (
                                <div className="space-y-1">
                                    <p className="text-[11px] font-bold text-[#5B6573]">Allowed Individual Users</p>
                                    <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                                        {users.map((u) => {
                                            const active = aclTargets.some((p) => p.target_type === "user" && Number(p.target_id) === Number(u.id));
                                            return (
                                                <button
                                                    key={u.id}
                                                    type="button"
                                                    onClick={() => toggleAclTarget("user", u.id)}
                                                    className={`px-2 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                                                        active ? "bg-amber-600 text-white border-amber-600" : "bg-[#F6F8FB] text-[#5B6573] border-[#E2E8F0]"
                                                    }`}
                                                >
                                                    {u.name}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </div>
                    </aside>
                </div>
            </div>
        </div>
    );
}
