import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
    getTicketMetadata,
    saveTicketQueue,
    deleteTicketQueue,
    saveTicketCategory,
    deleteTicketCategory,
    saveTicketSlaPolicy,
    deleteTicketSlaPolicy,
    saveTicketAssignmentRule,
    deleteTicketAssignmentRule
} from "../../api/ticketApi";
import { TicketStateWrapper } from "../../components/tickets/TicketBadges";

export default function TicketSettingsPage() {
    const navigate = useNavigate();
    const [activeTab, setActiveTab] = useState("queues"); // queues | categories | rules | sla
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [metadata, setMetadata] = useState({
        permissions: {},
        categories: [],
        queues: [],
        slaPolicies: [],
        assignmentRules: [],
        users: [],
        departments: [],
        labels: []
    });

    // Queue Editor State
    const [queueForm, setQueueForm] = useState(null);
    // Category Editor State
    const [categoryForm, setCategoryForm] = useState(null);
    // Rule Editor State
    const [ruleForm, setRuleForm] = useState(null);
    // SLA Editor State
    const [slaForm, setSlaForm] = useState(null);

    const loadMeta = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const res = await getTicketMetadata();
            if (res.data?.data) {
                const d = res.data.data;
                setMetadata(d);
                if (!d.permissions?.isAdmin && !d.permissions?.canUpdate) {
                    setPermissionDenied(true);
                }
            }
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load ticket settings.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadMeta();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadMeta]);

    // ─── Queue Handlers ───
    const isAutoAssignStrategy = (strategy) => strategy === "round_robin" || strategy === "least_loaded";

    const getAvailableAgentCount = (members = []) =>
        (members || []).filter(
            (m) => m.is_available !== false && m.is_available !== 0 && m.active !== 0
        ).length;

    const handleSaveQueue = async (e) => {
        e.preventDefault();
        if (
            queueForm.is_active !== false &&
            isAutoAssignStrategy(queueForm.assignment_strategy) &&
            getAvailableAgentCount(queueForm.members) === 0
        ) {
            const strategyLabel = queueForm.assignment_strategy === "round_robin" ? "Round Robin" : "Least Loaded";
            toast.error(`Please select at least one available agent for ${strategyLabel} queues, or switch to Manual Triage.`);
            return;
        }
        try {
            const res = await saveTicketQueue(queueForm, queueForm.id || null);
            toast.success("Queue saved");
            if (res.data?.warning) {
                toast(res.data.warning, { icon: "⚠️", duration: 6000 });
            }
            setQueueForm(null);
            loadMeta();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save queue");
        }
    };

    const toggleQueueMember = (userId) => {
        setQueueForm((prev) => {
            const existing = prev.members || [];
            const found = existing.find((m) => Number(m.user_id) === Number(userId));
            if (found) {
                return { ...prev, members: existing.filter((m) => Number(m.user_id) !== Number(userId)) };
            }
            return { ...prev, members: [...existing, { user_id: Number(userId), member_role: "agent", is_available: true }] };
        });
    };

    const setQueueMemberRole = (userId, role) => {
        setQueueForm((prev) => ({
            ...prev,
            members: (prev.members || []).map((m) =>
                Number(m.user_id) === Number(userId) ? { ...m, member_role: role } : m
            )
        }));
    };

    // ─── Category Handlers ───
    const handleSaveCategory = async (e) => {
        e.preventDefault();
        try {
            await saveTicketCategory(categoryForm, categoryForm.id || null);
            toast.success("Category saved");
            setCategoryForm(null);
            loadMeta();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save category");
        }
    };

    // ─── Rule Handlers ───
    const handleSaveRule = async (e) => {
        e.preventDefault();
        try {
            const payload = {
                ...ruleForm,
                conditions: {
                    category_id: ruleForm.cond_category_id ? Number(ruleForm.cond_category_id) : null,
                    priority: ruleForm.cond_priority || null,
                    requester_department_id: ruleForm.cond_dept_id ? Number(ruleForm.cond_dept_id) : null,
                    keywords: String(ruleForm.cond_keywords || "")
                        .split(",")
                        .map((k) => k.trim())
                        .filter(Boolean)
                },
                actions: {
                    queue_id: ruleForm.act_queue_id ? Number(ruleForm.act_queue_id) : null,
                    assignee_id: ruleForm.act_assignee_id ? Number(ruleForm.act_assignee_id) : null,
                    priority: ruleForm.act_priority || null,
                    sla_policy_id: ruleForm.act_sla_id ? Number(ruleForm.act_sla_id) : null
                }
            };
            await saveTicketAssignmentRule(payload, ruleForm.id || null);
            toast.success("Assignment rule saved");
            setRuleForm(null);
            loadMeta();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save rule");
        }
    };

    // ─── SLA Handlers ───
    const handleSaveSla = async (e) => {
        e.preventDefault();
        try {
            await saveTicketSlaPolicy(slaForm, slaForm.id || null);
            toast.success("SLA policy saved");
            setSlaForm(null);
            loadMeta();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save SLA policy");
        }
    };

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-5">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
                        <h1 className="text-2xl font-bold text-[#17212F] tracking-tight">Assignment &amp; SLA Settings</h1>
                        <p className="text-sm text-[#5B6573]">
                            Configure support queues, automated routing rules, categories, and SLA escalation policies.
                        </p>
                    </div>
                </div>
            </div>

            <TicketStateWrapper
                loading={loading}
                error={error}
                permissionDenied={permissionDenied}
                isEmpty={false}
                onRetry={loadMeta}
            >
                <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-2xs overflow-hidden">
                    {/* Tabs */}
                    <div className="px-4 border-b border-[#E2E8F0] bg-[#F6F8FB] flex items-center gap-1 overflow-x-auto">
                        {[
                            { key: "queues", label: `Queues & Teams (${metadata.queues.length})`, icon: "fa-inbox" },
                            { key: "rules", label: `Assignment Rules (${metadata.assignmentRules.length})`, icon: "fa-route" },
                            { key: "sla", label: `SLA & Escalation (${metadata.slaPolicies.length})`, icon: "fa-clock" },
                            { key: "categories", label: `Categories (${metadata.categories.length})`, icon: "fa-tags" }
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

                    {/* TAB 1: QUEUES */}
                    {activeTab === "queues" && (() => {
                        const queuesMissingAgents = metadata.queues.filter(
                            (q) =>
                                q.is_active !== 0 &&
                                q.is_active !== false &&
                                isAutoAssignStrategy(q.assignment_strategy) &&
                                getAvailableAgentCount(q.members) === 0
                        );

                        return (
                        <div className="p-5 space-y-4">
                            <div className="flex items-center justify-between gap-3 flex-wrap">
                                <p className="text-xs text-[#5B6573]">
                                    Queues group support agents and distribute incoming tickets via Round Robin, Least Loaded, or Manual triage.
                                </p>
                                <button
                                    onClick={() =>
                                        setQueueForm({
                                            name: "",
                                            description: "",
                                            department_id: "",
                                            assignment_strategy: "round_robin",
                                            default_assignee_id: "",
                                            escalation_user_id: "",
                                            is_default: false,
                                            is_active: true,
                                            members: []
                                        })
                                    }
                                    className="px-3.5 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                                >
                                    <i className="fa-solid fa-plus mr-1.5" />
                                    New Queue
                                </button>
                            </div>

                            {queuesMissingAgents.length > 0 && (
                                <div className="p-3.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 flex items-start gap-3">
                                    <i className="fa-solid fa-triangle-exclamation text-amber-600 mt-0.5 shrink-0" />
                                    <div className="text-xs space-y-1">
                                        <p className="font-bold">
                                            Auto-assign is enabled on {queuesMissingAgents.length} queue{queuesMissingAgents.length === 1 ? "" : "s"} with 0 available agents
                                        </p>
                                        <p className="text-amber-800">
                                            Round Robin and Least Loaded cannot assign incoming tickets without queue agents ({queuesMissingAgents.map((q) => q.name).join(", ")}). Add at least one agent to each queue or switch its strategy to Manual Triage.
                                        </p>
                                    </div>
                                </div>
                            )}

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {metadata.queues.map((q) => {
                                    const totalAgents = q.members?.length || 0;
                                    const availableAgents = getAvailableAgentCount(q.members);
                                    const needsAgentsWarning =
                                        q.is_active !== 0 &&
                                        q.is_active !== false &&
                                        isAutoAssignStrategy(q.assignment_strategy) &&
                                        availableAgents === 0;

                                    const openEditQueue = () =>
                                        setQueueForm({
                                            ...q,
                                            department_id: q.department_id || "",
                                            default_assignee_id: q.default_assignee_id || "",
                                            escalation_user_id: q.escalation_user_id || "",
                                            members: q.members || []
                                        });

                                    return (
                                    <div
                                        key={q.id}
                                        className={`p-4 rounded-xl border space-y-2 ${
                                            needsAgentsWarning
                                                ? "border-amber-300 bg-amber-50/40"
                                                : "border-[#E2E8F0] bg-[#F6F8FB]/50"
                                        }`}
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div>
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <h3 className="text-sm font-bold text-[#17212F]">{q.name}</h3>
                                                    {q.is_default ? (
                                                        <span className="px-2 py-0.5 rounded bg-blue-100 text-[#2878C7] text-[10px] font-bold">Default</span>
                                                    ) : null}
                                                    {needsAgentsWarning && (
                                                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-bold inline-flex items-center gap-1">
                                                            <i className="fa-solid fa-triangle-exclamation text-[9px]" />
                                                            No Agents
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-xs text-[#5B6573] mt-0.5">{q.description || "No description"}</p>
                                            </div>
                                            <div className="flex items-center gap-1.5">
                                                <button
                                                    onClick={openEditQueue}
                                                    className="px-2.5 py-1 rounded border border-[#E2E8F0] bg-white text-xs font-semibold cursor-pointer"
                                                >
                                                    Edit
                                                </button>
                                                <button
                                                    onClick={() =>
                                                        deleteTicketQueue(q.id).then(() => {
                                                            toast.success("Queue deleted");
                                                            loadMeta();
                                                        })
                                                    }
                                                    className="px-2 py-1 rounded border border-rose-200 text-rose-600 bg-white text-xs cursor-pointer"
                                                >
                                                    <i className="fa-solid fa-trash" />
                                                </button>
                                            </div>
                                        </div>

                                        <div className="flex flex-wrap gap-2 text-[11px] text-[#5B6573] pt-1">
                                            <span>Strategy: <strong className="text-[#17212F] capitalize">{q.assignment_strategy.replace("_", " ")}</strong></span>
                                            <span>
                                                • Agents:{" "}
                                                <strong className={needsAgentsWarning ? "text-amber-700" : "text-[#17212F]"}>
                                                    {totalAgents}
                                                </strong>
                                                {totalAgents > 0 && availableAgents < totalAgents && (
                                                    <span className="text-amber-700 ml-1">({availableAgents} available)</span>
                                                )}
                                            </span>
                                            {q.department_name && <span>• Dept: <strong>{q.department_name}</strong></span>}
                                        </div>

                                        {needsAgentsWarning && (
                                            <div className="pt-1.5 flex items-center justify-between gap-2 border-t border-amber-200/80 text-[11px] text-amber-800">
                                                <span>
                                                    Auto-assign ({q.assignment_strategy === "round_robin" ? "Round Robin" : "Least Loaded"}) won&apos;t assign tickets until an agent is added.
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={openEditQueue}
                                                    className="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white font-semibold shrink-0 cursor-pointer"
                                                >
                                                    Add Agents
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                    );
                                })}
                            </div>
                        </div>
                        );
                    })()}

                    {/* TAB 2: ASSIGNMENT RULES */}
                    {activeTab === "rules" && (
                        <div className="p-5 space-y-4">
                            <div className="flex items-center justify-between">
                                <p className="text-xs text-[#5B6573]">
                                    Rules are evaluated in ascending order of priority when a ticket is created.
                                </p>
                                <button
                                    onClick={() =>
                                        setRuleForm({
                                            name: "",
                                            description: "",
                                            priority_order: 10,
                                            is_active: true,
                                            cond_category_id: "",
                                            cond_priority: "",
                                            cond_dept_id: "",
                                            cond_keywords: "",
                                            act_queue_id: "",
                                            act_assignee_id: "",
                                            act_priority: "",
                                            act_sla_id: ""
                                        })
                                    }
                                    className="px-3.5 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                                >
                                    <i className="fa-solid fa-plus mr-1.5" />
                                    New Rule
                                </button>
                            </div>

                            {metadata.assignmentRules.length === 0 ? (
                                <div className="p-8 text-center border border-dashed border-[#E2E8F0] rounded-xl text-xs text-[#5B6573]">
                                    No automated assignment rules yet. Create a rule to route tickets by keyword, category, priority, or department.
                                </div>
                            ) : (
                                <div className="space-y-2.5">
                                    {metadata.assignmentRules.map((r) => (
                                        <div key={r.id} className="p-4 rounded-xl border border-[#E2E8F0] flex items-center justify-between gap-4">
                                            <div className="space-y-1">
                                                <div className="flex items-center gap-2">
                                                    <span className="px-2 py-0.5 rounded bg-slate-100 text-[10px] font-bold">#{r.priority_order}</span>
                                                    <h4 className="text-sm font-bold text-[#17212F]">{r.name}</h4>
                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${r.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                                                        {r.is_active ? "Active" : "Paused"}
                                                    </span>
                                                </div>
                                                <p className="text-xs text-[#5B6573]">
                                                    Keywords: {r.conditions?.keywords?.join(", ") || "Any"} • Priority: {r.conditions?.priority || "Any"}
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-1.5">
                                                <button
                                                    onClick={() =>
                                                        setRuleForm({
                                                            ...r,
                                                            cond_category_id: r.conditions?.category_id || "",
                                                            cond_priority: r.conditions?.priority || "",
                                                            cond_dept_id: r.conditions?.requester_department_id || "",
                                                            cond_keywords: (r.conditions?.keywords || []).join(", "),
                                                            act_queue_id: r.actions?.queue_id || "",
                                                            act_assignee_id: r.actions?.assignee_id || "",
                                                            act_priority: r.actions?.priority || "",
                                                            act_sla_id: r.actions?.sla_policy_id || ""
                                                        })
                                                    }
                                                    className="px-2.5 py-1 rounded border border-[#E2E8F0] text-xs font-semibold cursor-pointer"
                                                >
                                                    Edit
                                                </button>
                                                <button
                                                    onClick={() => deleteTicketAssignmentRule(r.id).then(loadMeta)}
                                                    className="px-2 py-1 rounded border border-rose-200 text-rose-600 text-xs cursor-pointer"
                                                >
                                                    <i className="fa-solid fa-trash" />
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {/* TAB 3: SLA POLICIES */}
                    {activeTab === "sla" && (
                        <div className="p-5 space-y-4">
                            <div className="flex items-center justify-between">
                                <p className="text-xs text-[#5B6573]">
                                    Define first-response and resolution SLA targets, warning thresholds, and auto-escalation behavior.
                                </p>
                                <button
                                    onClick={() =>
                                        setSlaForm({
                                            name: "",
                                            description: "",
                                            priority: "all",
                                            category_id: "",
                                            first_response_minutes: 60,
                                            resolution_minutes: 480,
                                            warning_threshold_pct: 80,
                                            business_hours_only: false,
                                            auto_escalate_on_breach: true,
                                            escalate_to_role: "queue_lead",
                                            escalate_to_user_id: "",
                                            is_default: false,
                                            is_active: true
                                        })
                                    }
                                    className="px-3.5 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                                >
                                    <i className="fa-solid fa-plus mr-1.5" />
                                    New SLA Policy
                                </button>
                            </div>

                            <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl">
                                <table className="w-full text-left border-collapse text-xs">
                                    <thead className="org-themed-thead">
                                        <tr className="bg-[#F6F8FB] border-b border-[#E2E8F0] text-[11px] font-bold uppercase text-[#5B6573]">
                                            <th className="py-2.5 px-4">Policy</th>
                                            <th className="py-2.5 px-3">Scope</th>
                                            <th className="py-2.5 px-3">First Response</th>
                                            <th className="py-2.5 px-3">Resolution</th>
                                            <th className="py-2.5 px-3">Escalation</th>
                                            <th className="py-2.5 px-4 text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[#EDF2F7]">
                                        {metadata.slaPolicies.map((s) => (
                                            <tr key={s.id}>
                                                <td className="py-3 px-4 font-bold text-[#17212F]">
                                                    {s.name} {s.is_default ? <span className="ml-1 text-[10px] text-[#2878C7]">(Default)</span> : null}
                                                </td>
                                                <td className="py-3 px-3 capitalize text-[#5B6573]">
                                                    {s.category_name || "All Categories"} • {s.priority}
                                                </td>
                                                <td className="py-3 px-3">{s.first_response_minutes} mins</td>
                                                <td className="py-3 px-3">{Math.round(s.resolution_minutes / 60)} hrs</td>
                                                <td className="py-3 px-3">
                                                    {s.auto_escalate_on_breach ? `Auto (${s.escalate_to_role.replace("_", " ")})` : "Manual"}
                                                </td>
                                                <td className="py-3 px-4 text-right space-x-1.5">
                                                    <button
                                                        onClick={() =>
                                                            setSlaForm({
                                                                ...s,
                                                                category_id: s.category_id || "",
                                                                escalate_to_user_id: s.escalate_to_user_id || ""
                                                            })
                                                        }
                                                        className="px-2.5 py-1 rounded border border-[#E2E8F0] font-semibold cursor-pointer"
                                                    >
                                                        Edit
                                                    </button>
                                                    <button
                                                        onClick={() => deleteTicketSlaPolicy(s.id).then(loadMeta)}
                                                        className="px-2 py-1 rounded border border-rose-200 text-rose-600 cursor-pointer"
                                                    >
                                                        <i className="fa-solid fa-trash" />
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    {/* TAB 4: CATEGORIES */}
                    {activeTab === "categories" && (
                        <div className="p-5 space-y-4">
                            <div className="flex items-center justify-between">
                                <p className="text-xs text-[#5B6573]">
                                    Categories organize incoming requests and bind default priority, queue, and SLA targets.
                                </p>
                                <button
                                    onClick={() =>
                                        setCategoryForm({
                                            name: "",
                                            description: "",
                                            icon: "fa-ticket",
                                            color: "#2878C7",
                                            default_priority: "medium",
                                            default_queue_id: "",
                                            default_sla_policy_id: "",
                                            sort_order: metadata.categories.length + 1,
                                            is_active: true
                                        })
                                    }
                                    className="px-3.5 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                                >
                                    <i className="fa-solid fa-plus mr-1.5" />
                                    New Category
                                </button>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                                {metadata.categories.map((c) => (
                                    <div key={c.id} className="p-4 rounded-xl border border-[#E2E8F0] flex items-center justify-between gap-3">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <span
                                                className="w-9 h-9 rounded-lg flex items-center justify-center text-white text-sm shrink-0"
                                                style={{ backgroundColor: c.color || "#2878C7" }}
                                            >
                                                <i className={`fa-solid ${c.icon || "fa-ticket"}`} />
                                            </span>
                                            <div className="min-w-0">
                                                <h4 className="text-sm font-bold text-[#17212F] truncate">{c.name}</h4>
                                                <p className="text-[11px] text-[#5B6573] truncate">
                                                    Priority: {c.default_priority} • Queue: {c.default_queue_name || "Default"}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <button
                                                onClick={() =>
                                                    setCategoryForm({
                                                        ...c,
                                                        default_queue_id: c.default_queue_id || "",
                                                        default_sla_policy_id: c.default_sla_policy_id || ""
                                                    })
                                                }
                                                className="px-2.5 py-1 rounded border border-[#E2E8F0] text-xs font-semibold cursor-pointer"
                                            >
                                                Edit
                                            </button>
                                            <button
                                                onClick={() => deleteTicketCategory(c.id).then(loadMeta)}
                                                className="px-2 py-1 rounded border border-rose-200 text-rose-600 text-xs cursor-pointer"
                                            >
                                                <i className="fa-solid fa-trash" />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </TicketStateWrapper>

            {/* QUEUE MODAL */}
            {queueForm && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleSaveQueue} className="bg-white rounded-2xl border border-[#E2E8F0] max-w-lg w-full p-5 space-y-3.5 shadow-2xl max-h-[90vh] overflow-y-auto">
                        <h3 className="text-base font-bold text-[#17212F]">{queueForm.id ? "Edit Queue" : "Create Queue"}</h3>
                        <input
                            required
                            type="text"
                            placeholder="Queue Name"
                            value={queueForm.name}
                            onChange={(e) => setQueueForm({ ...queueForm, name: e.target.value })}
                            className="w-full px-3 py-2 text-xs border border-[#E2E8F0] rounded-lg"
                        />
                        <textarea
                            rows={2}
                            placeholder="Description"
                            value={queueForm.description || ""}
                            onChange={(e) => setQueueForm({ ...queueForm, description: e.target.value })}
                            className="w-full px-3 py-2 text-xs border border-[#E2E8F0] rounded-lg"
                        />
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Assignment Strategy</label>
                                <select
                                    value={queueForm.assignment_strategy}
                                    onChange={(e) => setQueueForm({ ...queueForm, assignment_strategy: e.target.value })}
                                    className="w-full px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-lg"
                                >
                                    <option value="round_robin">Round Robin</option>
                                    <option value="least_loaded">Least Loaded</option>
                                    <option value="manual">Manual Triage</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Linked Department</label>
                                <select
                                    value={queueForm.department_id}
                                    onChange={(e) => setQueueForm({ ...queueForm, department_id: e.target.value })}
                                    className="w-full px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-lg"
                                >
                                    <option value="">None</option>
                                    {metadata.departments.map((d) => (
                                        <option key={d.id} value={d.id}>{d.department_name}</option>
                                    ))}
                                </select>
                            </div>
                        </div>
                        <div>
                            <div className="flex items-center justify-between mb-1">
                                <label className="block text-[11px] font-bold text-[#5B6573]">
                                    Queue Agents &amp; Leads ({(queueForm.members || []).length} selected)
                                </label>
                            </div>
                            {isAutoAssignStrategy(queueForm.assignment_strategy) &&
                                getAvailableAgentCount(queueForm.members) === 0 && (
                                    <div className="mb-2 p-2.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-[11px] flex items-start gap-2">
                                        <i className="fa-solid fa-triangle-exclamation text-amber-600 mt-0.5 shrink-0" />
                                        <span>
                                            <strong>{queueForm.assignment_strategy === "round_robin" ? "Round Robin" : "Least Loaded"}</strong> auto-assign cannot assign tickets while 0 available agents are selected. Select at least one agent below or switch to <strong>Manual Triage</strong>.
                                        </span>
                                    </div>
                                )}
                            <div className="max-h-40 overflow-y-auto border border-[#E2E8F0] rounded-lg divide-y divide-[#EDF2F7]">
                                {metadata.users.map((u) => {
                                    const member = (queueForm.members || []).find((m) => Number(m.user_id) === Number(u.id));
                                    return (
                                        <div key={u.id} className="flex items-center justify-between px-3 py-1.5 text-xs">
                                            <label className="flex items-center gap-2 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={Boolean(member)}
                                                    onChange={() => toggleQueueMember(u.id)}
                                                />
                                                <span>{u.name}</span>
                                            </label>
                                            {member && (
                                                <select
                                                    value={member.member_role || "agent"}
                                                    onChange={(e) => setQueueMemberRole(u.id, e.target.value)}
                                                    className="px-2 py-0.5 text-[11px] border border-[#E2E8F0] rounded"
                                                >
                                                    <option value="agent">Agent</option>
                                                    <option value="lead">Queue Lead</option>
                                                </select>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                        <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                            <input
                                type="checkbox"
                                checked={Boolean(queueForm.is_default)}
                                onChange={(e) => setQueueForm({ ...queueForm, is_default: e.target.checked })}
                            />
                            Set as default fallback queue
                        </label>
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setQueueForm(null)} className="px-3.5 py-1.5 rounded-lg border border-[#E2E8F0] text-xs font-semibold cursor-pointer">Cancel</button>
                            <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer">Save Queue</button>
                        </div>
                    </form>
                </div>
            )}

            {/* CATEGORY MODAL */}
            {categoryForm && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleSaveCategory} className="bg-white rounded-2xl border border-[#E2E8F0] max-w-md w-full p-5 space-y-3.5 shadow-2xl">
                        <h3 className="text-base font-bold text-[#17212F]">{categoryForm.id ? "Edit Category" : "New Category"}</h3>
                        <input
                            required
                            type="text"
                            placeholder="Category Name"
                            value={categoryForm.name}
                            onChange={(e) => setCategoryForm({ ...categoryForm, name: e.target.value })}
                            className="w-full px-3 py-2 text-xs border border-[#E2E8F0] rounded-lg"
                        />
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Default Priority</label>
                                <select
                                    value={categoryForm.default_priority}
                                    onChange={(e) => setCategoryForm({ ...categoryForm, default_priority: e.target.value })}
                                    className="w-full px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-lg"
                                >
                                    <option value="low">Low</option>
                                    <option value="medium">Medium</option>
                                    <option value="high">High</option>
                                    <option value="urgent">Urgent</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Default Queue</label>
                                <select
                                    value={categoryForm.default_queue_id}
                                    onChange={(e) => setCategoryForm({ ...categoryForm, default_queue_id: e.target.value })}
                                    className="w-full px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-lg"
                                >
                                    <option value="">Default</option>
                                    {metadata.queues.map((q) => (
                                        <option key={q.id} value={q.id}>{q.name}</option>
                                    ))}
                                </select>
                            </div>
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setCategoryForm(null)} className="px-3.5 py-1.5 rounded-lg border border-[#E2E8F0] text-xs font-semibold cursor-pointer">Cancel</button>
                            <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer">Save Category</button>
                        </div>
                    </form>
                </div>
            )}

            {/* RULE MODAL */}
            {ruleForm && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleSaveRule} className="bg-white rounded-2xl border border-[#E2E8F0] max-w-lg w-full p-5 space-y-3.5 shadow-2xl">
                        <h3 className="text-base font-bold text-[#17212F]">{ruleForm.id ? "Edit Assignment Rule" : "New Assignment Rule"}</h3>
                        <div className="grid grid-cols-3 gap-3">
                            <input
                                required
                                type="text"
                                placeholder="Rule Name"
                                value={ruleForm.name}
                                onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })}
                                className="col-span-2 px-3 py-2 text-xs border border-[#E2E8F0] rounded-lg"
                            />
                            <input
                                type="number"
                                placeholder="Order"
                                value={ruleForm.priority_order}
                                onChange={(e) => setRuleForm({ ...ruleForm, priority_order: e.target.value })}
                                className="px-3 py-2 text-xs border border-[#E2E8F0] rounded-lg"
                            />
                        </div>
                        <p className="text-[11px] font-bold uppercase text-[#5B6573]">Conditions (If ticket matches)</p>
                        <div className="grid grid-cols-2 gap-3">
                            <select
                                value={ruleForm.cond_category_id}
                                onChange={(e) => setRuleForm({ ...ruleForm, cond_category_id: e.target.value })}
                                className="px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-lg"
                            >
                                <option value="">Any Category</option>
                                {metadata.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                            <select
                                value={ruleForm.cond_priority}
                                onChange={(e) => setRuleForm({ ...ruleForm, cond_priority: e.target.value })}
                                className="px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-lg"
                            >
                                <option value="">Any Priority</option>
                                <option value="low">Low</option>
                                <option value="medium">Medium</option>
                                <option value="high">High</option>
                                <option value="urgent">Urgent</option>
                            </select>
                        </div>
                        <input
                            type="text"
                            placeholder="Keywords (comma-separated, e.g. vpn, password, laptop)"
                            value={ruleForm.cond_keywords}
                            onChange={(e) => setRuleForm({ ...ruleForm, cond_keywords: e.target.value })}
                            className="w-full px-3 py-2 text-xs border border-[#E2E8F0] rounded-lg"
                        />
                        <p className="text-[11px] font-bold uppercase text-[#5B6573]">Actions (Then apply)</p>
                        <div className="grid grid-cols-2 gap-3">
                            <select
                                value={ruleForm.act_queue_id}
                                onChange={(e) => setRuleForm({ ...ruleForm, act_queue_id: e.target.value })}
                                className="px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-lg"
                            >
                                <option value="">Keep Default Queue</option>
                                {metadata.queues.map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}
                            </select>
                            <select
                                value={ruleForm.act_assignee_id}
                                onChange={(e) => setRuleForm({ ...ruleForm, act_assignee_id: e.target.value })}
                                className="px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-lg"
                            >
                                <option value="">Use Queue Strategy</option>
                                {metadata.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                            </select>
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setRuleForm(null)} className="px-3.5 py-1.5 rounded-lg border border-[#E2E8F0] text-xs font-semibold cursor-pointer">Cancel</button>
                            <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer">Save Rule</button>
                        </div>
                    </form>
                </div>
            )}

            {/* SLA MODAL */}
            {slaForm && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleSaveSla} className="bg-white rounded-2xl border border-[#E2E8F0] max-w-lg w-full p-5 space-y-3.5 shadow-2xl">
                        <h3 className="text-base font-bold text-[#17212F]">{slaForm.id ? "Edit SLA Policy" : "New SLA Policy"}</h3>
                        <input
                            required
                            type="text"
                            placeholder="Policy Name"
                            value={slaForm.name}
                            onChange={(e) => setSlaForm({ ...slaForm, name: e.target.value })}
                            className="w-full px-3 py-2 text-xs border border-[#E2E8F0] rounded-lg"
                        />
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Priority Scope</label>
                                <select
                                    value={slaForm.priority}
                                    onChange={(e) => setSlaForm({ ...slaForm, priority: e.target.value })}
                                    className="w-full px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-lg"
                                >
                                    <option value="all">All Priorities</option>
                                    <option value="urgent">Urgent</option>
                                    <option value="high">High</option>
                                    <option value="medium">Medium</option>
                                    <option value="low">Low</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Category Scope</label>
                                <select
                                    value={slaForm.category_id}
                                    onChange={(e) => setSlaForm({ ...slaForm, category_id: e.target.value })}
                                    className="w-full px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-lg"
                                >
                                    <option value="">All Categories</option>
                                    {metadata.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                                </select>
                            </div>
                        </div>
                        <div className="grid grid-cols-3 gap-3">
                            <div>
                                <label className="block text-[11px] font-bold text-[#5B6573] mb-1">First Resp (mins)</label>
                                <input
                                    type="number"
                                    min={5}
                                    value={slaForm.first_response_minutes}
                                    onChange={(e) => setSlaForm({ ...slaForm, first_response_minutes: e.target.value })}
                                    className="w-full px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-lg"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Resolution (mins)</label>
                                <input
                                    type="number"
                                    min={15}
                                    value={slaForm.resolution_minutes}
                                    onChange={(e) => setSlaForm({ ...slaForm, resolution_minutes: e.target.value })}
                                    className="w-full px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-lg"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold text-[#5B6573] mb-1">Warning (%)</label>
                                <input
                                    type="number"
                                    min={10}
                                    max={99}
                                    value={slaForm.warning_threshold_pct}
                                    onChange={(e) => setSlaForm({ ...slaForm, warning_threshold_pct: e.target.value })}
                                    className="w-full px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-lg"
                                />
                            </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3 items-center">
                            <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={Boolean(slaForm.auto_escalate_on_breach)}
                                    onChange={(e) => setSlaForm({ ...slaForm, auto_escalate_on_breach: e.target.checked })}
                                />
                                Auto-escalate on SLA breach
                            </label>
                            <select
                                value={slaForm.escalate_to_role}
                                onChange={(e) => setSlaForm({ ...slaForm, escalate_to_role: e.target.value })}
                                className="px-2.5 py-1.5 text-xs border border-[#E2E8F0] rounded-lg"
                            >
                                <option value="queue_lead">Escalate to Queue Lead</option>
                                <option value="department_head">Escalate to Dept Head</option>
                                <option value="admin">Escalate to Admin</option>
                            </select>
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setSlaForm(null)} className="px-3.5 py-1.5 rounded-lg border border-[#E2E8F0] text-xs font-semibold cursor-pointer">Cancel</button>
                            <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer">Save SLA Policy</button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
