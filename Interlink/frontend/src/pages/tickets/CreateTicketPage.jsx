import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { createTicket, getTicketMetadata } from "../../api/ticketApi";
import TicketKbSuggestionsPanel from "../../components/tickets/TicketKbSuggestionsPanel";
import { TicketStateWrapper } from "../../components/tickets/TicketBadges";
import { usePermission } from "../../context/PermissionContext";

export default function CreateTicketPage() {
    const navigate = useNavigate();
    const { hasModule, hasPermission } = usePermission();
    const canUseKb = hasModule("knowledge_base") && hasPermission("knowledge_base", "read");
    const currentUser = useMemo(() => JSON.parse(localStorage.getItem("user") || "{}"), []);

    const [loadingMeta, setLoadingMeta] = useState(true);
    const [metaError, setMetaError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);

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

    // Form Fields
    const [subject, setSubject] = useState("");
    const [description, setDescription] = useState("");
    const [categoryId, setCategoryId] = useState("");
    const [priority, setPriority] = useState("medium");
    const [requesterId, setRequesterId] = useState(currentUser.id ? String(currentUser.id) : "");
    const [queueId, setQueueId] = useState("");
    const [assigneeId, setAssigneeId] = useState("");
    const [assignedTeamId, setAssignedTeamId] = useState("");
    const [projectId, setProjectId] = useState("");
    const [slaPolicyId, setSlaPolicyId] = useState("");
    const [selectedLabels, setSelectedLabels] = useState([]);
    const [files, setFiles] = useState([]);
    const [viewedKbIds, setViewedKbIds] = useState([]);
    const [deflectedArticle, setDeflectedArticle] = useState(null);
    const [submitting, setSubmitting] = useState(false);

    const isAgent = Boolean(metadata.permissions?.isAgent || metadata.permissions?.isAdmin);
    const canWrite = Boolean(metadata.permissions?.canWrite || metadata.permissions?.isAdmin);

    const loadMeta = async () => {
        setLoadingMeta(true);
        setMetaError("");
        try {
            const res = await getTicketMetadata();
            if (res.data?.data) {
                const d = res.data.data;
                setMetadata(d);
                if (!d.permissions?.canWrite && !d.permissions?.isAdmin) {
                    setPermissionDenied(true);
                }
                if (d.categories?.length > 0 && !categoryId) {
                    setCategoryId(String(d.categories[0].id));
                    setPriority(d.categories[0].default_priority || "medium");
                }
            }
        } catch (err) {
            if (err.response?.status === 403) {
                setPermissionDenied(true);
            } else {
                setMetaError(err.response?.data?.message || "Failed to load ticket configuration.");
            }
        } finally {
            setLoadingMeta(false);
        }
    };

    useEffect(() => {
        const timer = setTimeout(() => {
            loadMeta();
        }, 0);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const selectedCategory = useMemo(
        () => metadata.categories.find((c) => String(c.id) === String(categoryId)) || null,
        [metadata.categories, categoryId]
    );

    const handleCategoryChange = (val) => {
        setCategoryId(val);
        const cat = metadata.categories.find((c) => String(c.id) === String(val));
        if (cat) {
            if (cat.default_priority) setPriority(cat.default_priority);
            if (cat.default_queue_id && isAgent) setQueueId(String(cat.default_queue_id));
            if (cat.default_sla_policy_id && isAgent) setSlaPolicyId(String(cat.default_sla_policy_id));
        }
    };

    const toggleLabel = (id) => {
        setSelectedLabels((prev) =>
            prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
        );
    };

    const handleFileChange = (e) => {
        const picked = Array.from(e.target.files || []);
        if (picked.length > 0) {
            setFiles((prev) => [...prev, ...picked].slice(0, 10));
        }
        e.target.value = "";
    };

    const removeFile = (idx) => {
        setFiles((prev) => prev.filter((_, i) => i !== idx));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!subject.trim()) {
            toast.error("Please enter a ticket subject.");
            return;
        }
        if (!canWrite) {
            toast.error("You do not have permission to create tickets.");
            return;
        }

        setSubmitting(true);
        try {
            const fd = new FormData();
            fd.append("subject", subject.trim());
            fd.append("description", description);
            if (categoryId) fd.append("category_id", categoryId);
            fd.append("priority", priority);
            if (isAgent && requesterId) fd.append("requester_id", requesterId);
            if (queueId) fd.append("queue_id", queueId);
            if (isAgent && assigneeId) fd.append("assignee_id", assigneeId);
            if (assignedTeamId) fd.append("assigned_team_id", assignedTeamId);
            if (projectId) fd.append("project_id", projectId);
            if (isAgent && slaPolicyId) fd.append("sla_policy_id", slaPolicyId);
            if (selectedLabels.length > 0) fd.append("labels", JSON.stringify(selectedLabels));
            if (viewedKbIds.length > 0) fd.append("viewed_kb_article_ids", JSON.stringify(viewedKbIds));
            files.forEach((f) => fd.append("attachments", f));

            const res = await createTicket(fd);
            if (res.data?.success && res.data.ticket) {
                toast.success(res.data.message || "Ticket created!");
                if (res.data.warning) {
                    toast(res.data.warning, { icon: "⚠️", duration: 6000 });
                }
                navigate(`/tickets/${res.data.ticket.id}`);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create ticket.");
        } finally {
            setSubmitting(false);
        }
    };

    // Detect if auto-assign target queue has 0 available agents
    const autoAssignTargetQueue = useMemo(() => {
        if (!isAgent || assigneeId) return null;
        const targetId = queueId || selectedCategory?.default_queue_id || null;
        const targetQueue = targetId
            ? metadata.queues.find((q) => String(q.id) === String(targetId))
            : metadata.queues.find((q) => q.is_default && q.is_active) || metadata.queues[0];
        if (!targetQueue) return null;
        const usesAuto = targetQueue.assignment_strategy === "round_robin" || targetQueue.assignment_strategy === "least_loaded";
        if (!usesAuto || targetQueue.default_assignee_id) return null;
        const availCount = (targetQueue.members || []).filter(
            (m) => m.is_available !== false && m.is_available !== 0 && m.active !== 0
        ).length;
        return availCount === 0 ? targetQueue : null;
    }, [isAgent, assigneeId, queueId, selectedCategory, metadata.queues]);

    // Preview expected SLA target based on selection
    const expectedSla = useMemo(() => {
        if (slaPolicyId) {
            return metadata.slaPolicies.find((s) => String(s.id) === String(slaPolicyId)) || null;
        }
        return (
            metadata.slaPolicies.find(
                (s) =>
                    s.is_active &&
                    (s.category_id === null || String(s.category_id) === String(categoryId)) &&
                    (s.priority === "all" || s.priority === priority)
            ) ||
            metadata.slaPolicies.find((s) => s.is_default) ||
            null
        );
    }, [slaPolicyId, metadata.slaPolicies, categoryId, priority]);

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-5">
            {/* Header */}
            <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={() => navigate("/tickets")}
                        aria-label="Back"
                        title="Back"
                        className="w-9 h-9 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] flex items-center justify-center text-[#5B6573] cursor-pointer"
                    >
                        <i className="fa-solid fa-arrow-left" aria-hidden="true" />
                    </button>
                    <div>
                        <h1 className="text-2xl font-bold text-[#17212F] tracking-tight">Create Support Ticket</h1>
                    </div>
                </div>
            </div>

            <TicketStateWrapper
                loading={loadingMeta}
                error={metaError}
                permissionDenied={permissionDenied}
                isEmpty={false}
                onRetry={loadMeta}
            >
                {deflectedArticle ? (
                    <div className="bg-white border border-emerald-200 rounded-xl p-8 text-center max-w-xl mx-auto shadow-2xs space-y-4">
                        <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center text-2xl">
                            <i className="fa-solid fa-circle-check" />
                        </div>
                        <h2 className="text-lg font-bold text-[#17212F]">Resolved via Knowledge Base!</h2>
                        <p className="text-sm text-[#5B6573]">
                            We logged that <span className="font-semibold text-[#17212F]">"{deflectedArticle.title}"</span> solved your issue without needing a ticket.
                        </p>
                        <div className="flex items-center justify-center gap-3 pt-2">
                            <button
                                type="button"
                                onClick={() => setDeflectedArticle(null)}
                                className="px-4 py-2 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-[#17212F] cursor-pointer"
                            >
                                Still Need to Submit Ticket
                            </button>
                            <button
                                type="button"
                                onClick={() => navigate("/tickets")}
                                className="px-4 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                            >
                                Return to Ticket Inbox
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                        {/* Left Column: Ticket Form */}
                        <form
                            onSubmit={handleSubmit}
                            className={`${canUseKb ? "lg:col-span-7" : "lg:col-span-12"} bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-2xs space-y-4`}
                        >
                            {/* Category Picker Cards */}
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] mb-2">
                                    Category <span className="text-rose-500">*</span>
                                </label>
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                                    {metadata.categories
                                        .filter((c) => c.is_active)
                                        .map((cat) => {
                                            const active = String(categoryId) === String(cat.id);
                                            return (
                                                <button
                                                    key={cat.id}
                                                    type="button"
                                                    aria-label={cat.name}
                                                    aria-pressed={active}
                                                    onClick={() => handleCategoryChange(String(cat.id))}
                                                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                                                        active
                                                            ? "border-[#2878C7] bg-blue-50/70 ring-1 ring-[#2878C7]"
                                                            : "border-[#E2E8F0] hover:border-slate-300 bg-white"
                                                    }`}
                                                >
                                                    <div className="flex items-center gap-2">
                                                        <span
                                                            className="w-7 h-7 rounded-lg flex items-center justify-center text-white text-xs shrink-0"
                                                            style={{ backgroundColor: cat.color || "#2878C7" }}
                                                        >
                                                            <i className={`fa-solid ${cat.icon || "fa-ticket"}`} aria-hidden="true" />
                                                        </span>
                                                        <span className="text-xs font-bold text-[#17212F] truncate">{cat.name}</span>
                                                    </div>
                                                </button>
                                            );
                                        })}
                                </div>
                            </div>

                            {/* Subject */}
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] mb-1.5">
                                    Subject <span className="text-rose-500">*</span>
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={subject}
                                    onChange={(e) => setSubject(e.target.value)}
                                    placeholder="Briefly summarize the issue or request..."
                                    className="w-full px-3.5 py-2 text-sm border border-[#E2E8F0] rounded-lg focus:outline-none focus:border-[#2878C7] text-[#17212F]"
                                />
                            </div>

                            {/* Description */}
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] mb-1.5">
                                    Description
                                </label>
                                <textarea
                                    rows={5}
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                    placeholder="Include steps to reproduce, affected systems, or relevant context..."
                                    className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8F0] rounded-lg focus:outline-none focus:border-[#2878C7] text-[#17212F]"
                                />
                            </div>

                            {/* Priority, Requester, Team/Queue */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                <div>
                                    <label className="block text-xs font-bold text-[#17212F] mb-1.5">Priority</label>
                                    <select
                                        value={priority}
                                        onChange={(e) => setPriority(e.target.value)}
                                        className="w-full px-3 py-2 text-xs border border-[#E2E8F0] rounded-lg bg-white text-[#17212F] focus:outline-none focus:border-[#2878C7]"
                                    >
                                        <option value="low">Low</option>
                                        <option value="medium">Medium</option>
                                        <option value="high">High</option>
                                        <option value="urgent">Urgent</option>
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-[#17212F] mb-1.5">
                                        {isAgent ? "Requester" : "Department / Team"}
                                    </label>
                                    {isAgent ? (
                                        <select
                                            value={requesterId}
                                            onChange={(e) => setRequesterId(e.target.value)}
                                            className="w-full px-3 py-2 text-xs border border-[#E2E8F0] rounded-lg bg-white text-[#17212F] focus:outline-none focus:border-[#2878C7]"
                                        >
                                            {metadata.users.map((u) => (
                                                <option key={u.id} value={u.id}>
                                                    {u.name} ({u.department_name || u.role})
                                                </option>
                                            ))}
                                        </select>
                                    ) : (
                                        <select
                                            value={assignedTeamId}
                                            onChange={(e) => setAssignedTeamId(e.target.value)}
                                            className="w-full px-3 py-2 text-xs border border-[#E2E8F0] rounded-lg bg-white text-[#17212F] focus:outline-none focus:border-[#2878C7]"
                                        >
                                            <option value="">Auto-route via Queue</option>
                                            {metadata.departments.map((d) => (
                                                <option key={d.id} value={d.id}>{d.department_name}</option>
                                            ))}
                                        </select>
                                    )}
                                </div>
                            </div>

                            {/* Agent Routing Controls */}
                            {isAgent && (
                                <div className="space-y-2.5 p-3.5 rounded-xl bg-[#F6F8FB] border border-[#E2E8F0]">
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                                        <div>
                                            <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Queue</label>
                                            <select
                                                value={queueId}
                                                onChange={(e) => setQueueId(e.target.value)}
                                                className="w-full px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-lg bg-white"
                                            >
                                                <option value="">Auto-route by Rules</option>
                                                {metadata.queues.map((q) => (
                                                    <option key={q.id} value={q.id}>{q.name}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Assignee</label>
                                            <select
                                                value={assigneeId}
                                                onChange={(e) => setAssigneeId(e.target.value)}
                                                className="w-full px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-lg bg-white"
                                            >
                                                <option value="">Auto-assign (Queue Strategy)</option>
                                                {metadata.users.map((u) => (
                                                    <option key={u.id} value={u.id}>{u.name}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-bold text-[#5B6573] mb-1">SLA Policy</label>
                                            <select
                                                value={slaPolicyId}
                                                onChange={(e) => setSlaPolicyId(e.target.value)}
                                                className="w-full px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-lg bg-white"
                                            >
                                                <option value="">Auto-match SLA</option>
                                                {metadata.slaPolicies.map((s) => (
                                                    <option key={s.id} value={s.id}>{s.name}</option>
                                                ))}
                                            </select>
                                        </div>
                                    </div>
                                    {autoAssignTargetQueue && (
                                        <div className="p-2.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-[11px] flex items-start gap-2">
                                            <i className="fa-solid fa-triangle-exclamation text-amber-600 mt-0.5 shrink-0" />
                                            <span>
                                                Queue <strong>{autoAssignTargetQueue.name}</strong> uses{" "}
                                                <strong>{autoAssignTargetQueue.assignment_strategy === "round_robin" ? "Round Robin" : "Least Loaded"}</strong>{" "}
                                                but has <strong>0 available agents</strong>. Select an Assignee manually or add agents in Assignment Settings.
                                            </span>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Project Link & Labels */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                <div>
                                    <label className="block text-xs font-bold text-[#17212F] mb-1.5">
                                        Linked Project <span className="text-[#94A3B8] font-normal">(Optional)</span>
                                    </label>
                                    <select
                                        value={projectId}
                                        onChange={(e) => setProjectId(e.target.value)}
                                        className="w-full px-3 py-2 text-xs border border-[#E2E8F0] rounded-lg bg-white text-[#17212F]"
                                    >
                                        <option value="">None</option>
                                        {metadata.projects.map((p) => (
                                            <option key={p.id} value={p.id}>
                                                {p.code} — {p.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-[#17212F] mb-1.5">Labels</label>
                                    <div className="flex flex-wrap gap-1.5">
                                        {metadata.labels.map((lbl) => {
                                            const active = selectedLabels.includes(lbl.id);
                                            return (
                                                <button
                                                    key={lbl.id}
                                                    type="button"
                                                    onClick={() => toggleLabel(lbl.id)}
                                                    className={`px-2 py-1 rounded-md text-[11px] font-semibold border transition-all cursor-pointer ${
                                                        active ? "ring-1 ring-[#17365D]" : "opacity-75 hover:opacity-100"
                                                    }`}
                                                    style={{
                                                        backgroundColor: active ? lbl.color : `${lbl.color}18`,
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
                            </div>

                            {/* Attachments */}
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] mb-1.5">Attachments</label>
                                <label className="flex flex-col items-center justify-center p-4 border-2 border-dashed border-[#E2E8F0] hover:border-[#2878C7] rounded-xl bg-[#F6F8FB] cursor-pointer transition-colors">
                                    <i className="fa-solid fa-cloud-arrow-up text-lg text-[#2878C7] mb-1" />
                                    <span className="text-xs font-semibold text-[#17212F]">Click to attach screenshots, logs, or documents</span>
                                    <span className="text-[11px] text-[#94A3B8]">Up to 10 files (max 10 MB each)</span>
                                    <input type="file" multiple onChange={handleFileChange} className="hidden" />
                                </label>
                                {files.length > 0 && (
                                    <div className="mt-2 space-y-1.5">
                                        {files.map((f, i) => (
                                            <div key={i} className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#F6F8FB] border border-[#E2E8F0] text-xs">
                                                <span className="truncate font-medium text-[#17212F]">
                                                    <i className="fa-regular fa-file mr-1.5 text-[#2878C7]" />
                                                    {f.name} ({Math.round(f.size / 1024)} KB)
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => removeFile(i)}
                                                    aria-label={`Remove ${f.name}`}
                                                    title={`Remove ${f.name}`}
                                                    className="text-rose-500 hover:text-rose-700 cursor-pointer ml-2"
                                                >
                                                    <i className="fa-solid fa-xmark" aria-hidden="true" />
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Expected SLA Banner */}
                            {expectedSla && (
                                <div className="px-3.5 py-2.5 rounded-lg bg-blue-50/70 border border-blue-200 flex items-center justify-between text-xs">
                                    <span className="font-semibold text-[#17365D]">
                                        <i className="fa-regular fa-clock mr-1.5 text-[#2878C7]" />
                                        SLA Target: {expectedSla.name}
                                    </span>
                                    <span className="text-[#5B6573]">
                                        First Response: <strong>{expectedSla.first_response_minutes}m</strong> • Resolution:{" "}
                                        <strong>{Math.round(expectedSla.resolution_minutes / 60)}h</strong>
                                    </span>
                                </div>
                            )}

                            {/* Submit Footer */}
                            <div className="pt-2 border-t border-[#EDF2F7] flex items-center justify-end gap-2.5">
                                <button
                                    type="button"
                                    onClick={() => navigate("/tickets")}
                                    className="px-4 py-2 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-[#17212F] cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={submitting}
                                    className="px-5 py-2 rounded-lg bg-[#17365D] hover:bg-[#102642] text-white text-xs font-semibold shadow-xs cursor-pointer disabled:opacity-60"
                                >
                                    {submitting ? (
                                        <>
                                            <i className="fa-solid fa-spinner fa-spin mr-1.5" />
                                            Submitting...
                                        </>
                                    ) : (
                                        <>
                                            <i className="fa-solid fa-paper-plane mr-1.5" />
                                            Submit Ticket
                                        </>
                                    )}
                                </button>
                            </div>
                        </form>

                        {/* Right Column: Live Knowledge Base Suggestions */}
                        {canUseKb && (
                            <div className="lg:col-span-5">
                                <TicketKbSuggestionsPanel
                                    mode="create"
                                    subject={subject}
                                    description={description}
                                    categoryId={categoryId ? Number(categoryId) : null}
                                    categoryName={selectedCategory?.name || ""}
                                    onViewedArticle={(id) =>
                                        setViewedKbIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
                                    }
                                    onDeflected={(art) => setDeflectedArticle(art)}
                                />
                            </div>
                        )}
                    </div>
                )}
            </TicketStateWrapper>
        </div>
    );
}
