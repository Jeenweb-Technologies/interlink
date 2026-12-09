import { useState, useEffect, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
    Plus,
    Save,
    Rocket,
    GitBranch,
    Trash2,
    Pencil,
    SlidersHorizontal,
    Sparkles,
    X,
    CheckCircle2
} from "lucide-react";
import {
    listWorkflowDefinitions,
    getWorkflowDefinitionDetail,
    createWorkflowDefinition,
    createWorkflowDraftVersion,
    updateWorkflowDraftVersion,
    publishWorkflowVersion,
    getWorkflowMeta
} from "../../api/workflowApi";
import { PROCESS_TYPE_META, APPROVER_TYPE_OPTIONS } from "../../components/workflows/workflowTokens";
import {
    ProcessBadge,
    WorkflowStatusBadge,
    WorkflowLoadingSkeleton,
    WorkflowEmptyState,
    WorkflowErrorState,
    WorkflowPermissionDenied,
    WorkflowSuccessBanner,
    WorkflowNavHeader
} from "../../components/workflows/workflowUi";

const DEFAULT_STEP = (order) => ({
    step_key: `step_${order}`,
    step_order: order,
    step_name: `Approval Step ${order}`,
    execution_mode: "SEQUENTIAL",
    completion_rule: "ALL",
    sla_hours: 24,
    max_approval_amount: "",
    escalation: {
        enabled: true,
        action: "ESCALATE_TO_ROLE",
        target_type: "DEPARTMENT_HEAD"
    },
    assignees: [
        {
            branch_key: "branch_1",
            approver_type: "REPORTING_MANAGER",
            fallback_type: "DEPARTMENT_HEAD",
            user_id: "",
            user_type_id: "",
            label: "Reporting Manager"
        }
    ]
});

const TRIGGER_LABELS = {
    ON_SUBMIT: "When submitted",
    ON_RESUBMIT: "When resubmitted",
    ON_THRESHOLD_BREACH: "When threshold exceeded"
};

export default function WorkflowDesignerPage() {
    const { id } = useParams();
    const navigate = useNavigate();

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);
    const [successMsg, setSuccessMsg] = useState("");
    const [mode, setMode] = useState("simple"); // "simple" | "advanced"

    const [definitions, setDefinitions] = useState([]);
    const [selectedDef, setSelectedDef] = useState(null);
    const [versions, setVersions] = useState([]);
    const [selectedVersionId, setSelectedVersionId] = useState(null);
    const [meta, setMeta] = useState({ users: [], departments: [], userTypes: [] });

    const [draft, setDraft] = useState(null);
    const [saving, setSaving] = useState(false);

    // New workflow modal
    const [createModal, setCreateModal] = useState(false);
    const [newForm, setNewForm] = useState({
        name: "",
        description: "",
        process_type: "EXPENSE_CLAIM",
        publish_immediately: false
    });

    const loadAll = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            setPermissionDenied(false);

            const [defsRes, metaRes] = await Promise.all([
                listWorkflowDefinitions({ include_templates: "true" }),
                getWorkflowMeta()
            ]);
            const defs = defsRes.data?.definitions || [];
            setDefinitions(defs);
            setMeta(metaRes.data?.data || { users: [], departments: [], userTypes: [] });

            const targetId = id ? Number(id) : defs[0]?.id;
            if (targetId) {
                const detRes = await getWorkflowDefinitionDetail(targetId);
                const def = detRes.data?.definition || null;
                const vers = detRes.data?.versions || [];
                setSelectedDef(def);
                setVersions(vers);

                const preferred =
                    vers.find((v) => v.status === "DRAFT") ||
                    vers.find((v) => v.id === def?.active_version_id) ||
                    vers[0];
                if (preferred) {
                    setSelectedVersionId(preferred.id);
                    setDraft(structuredClone(preferred));
                } else {
                    setSelectedVersionId(null);
                    setDraft(null);
                }
            } else {
                setSelectedDef(null);
                setVersions([]);
                setDraft(null);
            }
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load approval rule builder.");
        } finally {
            setLoading(false);
        }
    }, [id]);

    useEffect(() => {
        const t = setTimeout(() => loadAll(), 0);
        return () => clearTimeout(t);
    }, [loadAll]);

    const handleSelectVersion = (ver) => {
        setSelectedVersionId(ver.id);
        setDraft(structuredClone(ver));
    };

    const isEditable = draft?.status === "DRAFT";

    const handleCreateDefinition = async (e) => {
        e.preventDefault();
        if (!newForm.name.trim()) return toast.error("Rule name is required.");
        try {
            const res = await createWorkflowDefinition({
                name: newForm.name.trim(),
                description: newForm.description,
                process_type: newForm.process_type,
                publish_immediately: Boolean(newForm.publish_immediately),
                steps_json: [DEFAULT_STEP(1)]
            });
            toast.success(newForm.publish_immediately ? "Approval rule created and activated." : "Approval rule created.");
            setCreateModal(false);
            setNewForm({ name: "", description: "", process_type: "EXPENSE_CLAIM", publish_immediately: false });
            navigate(`/workflows/designer/${res.data?.definition_id}`);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create rule.");
        }
    };

    const handleStartEditing = async () => {
        if (!selectedDef) return;
        const existingDraft = versions.find((v) => v.status === "DRAFT");
        if (existingDraft) {
            handleSelectVersion(existingDraft);
            return;
        }
        try {
            setSaving(true);
            const res = await createWorkflowDraftVersion(selectedDef.id, {
                from_version_id: selectedVersionId,
                change_notes: "Edited in Rule Builder"
            });
            toast.success("Rule unlocked for editing.");
            await loadAll();
            if (res.data?.version) {
                setSelectedVersionId(res.data.version.id);
                setDraft(structuredClone(res.data.version));
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Could not start editing this rule.");
        } finally {
            setSaving(false);
        }
    };

    const persistDraft = async () => {
        const cleanedSteps = (draft.steps_json || []).map((s, idx) => ({
            ...s,
            step_order: idx + 1,
            step_key: s.step_key || `step_${idx + 1}`,
            sla_hours: s.sla_hours ? Number(s.sla_hours) : null,
            max_approval_amount:
                s.max_approval_amount === "" || s.max_approval_amount === null || s.max_approval_amount === undefined
                    ? null
                    : Number(s.max_approval_amount),
            assignees: (s.assignees || []).map((a, aIdx) => ({
                ...a,
                branch_key: a.branch_key || `branch_${aIdx + 1}`,
                user_id: a.user_id ? Number(a.user_id) : undefined,
                user_type_id: a.user_type_id ? Number(a.user_type_id) : undefined
            }))
        }));

        const res = await updateWorkflowDraftVersion(draft.id, {
            trigger_event: draft.trigger_event,
            priority_order: Number(draft.priority_order || 100),
            conditions_json: draft.conditions_json,
            steps_json: cleanedSteps,
            outcomes_json: draft.outcomes_json,
            sod_policy_json: draft.sod_policy_json,
            change_notes: draft.change_notes
        });
        return res.data?.version;
    };

    const handleSaveDraft = async () => {
        if (!draft || !isEditable) return;
        try {
            setSaving(true);
            const updatedVer = await persistDraft();
            setDraft(structuredClone(updatedVer));
            setSuccessMsg("Changes saved as draft.");
            toast.success("Draft saved.");
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save draft.");
        } finally {
            setSaving(false);
        }
    };

    const handlePublish = async () => {
        if (!draft || !isEditable) return;
        try {
            setSaving(true);
            await persistDraft();
            await publishWorkflowVersion(draft.id, { change_notes: draft.change_notes });
            setSuccessMsg("Approval rule saved and activated for all new requests.");
            toast.success("Rule saved & activated.");
            await loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to activate rule.");
        } finally {
            setSaving(false);
        }
    };

    const updateStep = (idx, updater) => {
        setDraft((prev) => {
            const nextSteps = [...(prev.steps_json || [])];
            nextSteps[idx] = typeof updater === "function" ? updater(nextSteps[idx]) : { ...nextSteps[idx], ...updater };
            return { ...prev, steps_json: nextSteps };
        });
    };

    // Simple-mode condition helpers (preserve any other custom rules untouched)
    const rules = draft?.conditions_json?.rules || [];
    const deptRule = rules.find((r) => r.field === "department_id" && r.operator === "eq");
    const thresholdField = selectedDef?.process_type === "TIMESHEET" ? "hours" : "amount";
    const thresholdRule = rules.find(
        (r) => r.field === thresholdField && (r.operator === "gte" || r.operator === "gt")
    );
    const hasExtraCustomRules = rules.some(
        (r) =>
            !(r.field === "department_id" && r.operator === "eq") &&
            !(r.field === thresholdField && (r.operator === "gte" || r.operator === "gt"))
    );

    const setSimpleRule = (field, operator, rawValue) => {
        setDraft((prev) => {
            const currentRules = prev?.conditions_json?.rules || [];
            const filtered = currentRules.filter((r) => !(r.field === field && (r.operator === operator || (field === thresholdField && (r.operator === "gte" || r.operator === "gt")))));
            const nextRules =
                rawValue === "" || rawValue === null || rawValue === undefined
                    ? filtered
                    : [...filtered, { field, operator, value: Number(rawValue) }];
            return {
                ...prev,
                conditions_json: {
                    match_mode: prev?.conditions_json?.match_mode || "ALL",
                    rules: nextRules
                }
            };
        });
    };

    if (permissionDenied) {
        return <WorkflowPermissionDenied onBack={() => navigate("/workflows/inbox")} />;
    }

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-4" data-screen-id="WF-02">
            <WorkflowNavHeader
                title="Approval Rule Builder"
                subtitle="Choose who approves each type of request, set response deadlines, and activate rules safely."
                activePath="/workflows/designer"
                onNavigate={navigate}
                rightSlot={
                    <div className="flex items-center gap-2 flex-wrap">
                        <div className="inline-flex items-center bg-[#F6F8FB] border border-[#E2E8F0] rounded-xl p-1 text-xs">
                            <button
                                type="button"
                                onClick={() => setMode("simple")}
                                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                                    mode === "simple" ? "bg-[#17365D] text-white" : "text-[#5B6573]"
                                }`}
                            >
                                <Sparkles className="w-3.5 h-3.5" />
                                Simple Setup
                            </button>
                            <button
                                type="button"
                                onClick={() => setMode("advanced")}
                                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                                    mode === "advanced" ? "bg-[#17365D] text-white" : "text-[#5B6573]"
                                }`}
                            >
                                <SlidersHorizontal className="w-3.5 h-3.5" />
                                Advanced Options
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={() => setCreateModal(true)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold cursor-pointer"
                        >
                            <Plus className="w-3.5 h-3.5" />
                            New Rule
                        </button>
                    </div>
                }
            />

            <WorkflowSuccessBanner message={successMsg} onDismiss={() => setSuccessMsg("")} />

            {loading ? (
                <WorkflowLoadingSkeleton count={4} />
            ) : error ? (
                <WorkflowErrorState message={error} onRetry={loadAll} />
            ) : definitions.length === 0 ? (
                <WorkflowEmptyState
                    title="No approval rules configured yet"
                    description="Create a new rule or start from a ready-made template."
                    actionLabel="Browse Templates"
                    onAction={() => navigate("/workflows/templates")}
                    icon={GitBranch}
                />
            ) : (
                <div className="grid grid-cols-1 xl:grid-cols-4 gap-4">
                    {/* Left Column: Approval Rules List */}
                    <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-2 h-fit">
                        <div className="text-xs font-bold uppercase tracking-wider text-[#5B6573] px-1">
                            Approval Rules ({definitions.length})
                        </div>
                        <div className="space-y-1.5 max-h-[600px] overflow-y-auto">
                            {definitions.map((d) => {
                                const isSel = Number(selectedDef?.id) === Number(d.id);
                                return (
                                    <button
                                        key={d.id}
                                        type="button"
                                        onClick={() => navigate(`/workflows/designer/${d.id}`)}
                                        className={`w-full text-left rounded-xl border p-3 transition-all cursor-pointer space-y-1.5 ${
                                            isSel ? "border-[#2878C7] bg-blue-50/40" : "border-[#E2E8F0] hover:bg-[#F6F8FB]"
                                        }`}
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <ProcessBadge processType={d.process_type} />
                                            {d.is_template ? (
                                                <span className="text-[10px] font-bold text-[#5B6573] uppercase">Starter</span>
                                            ) : null}
                                        </div>
                                        <div className="text-xs font-bold text-[#17212F] truncate">{d.name}</div>
                                        <div className="text-[11px] text-[#5B6573]">
                                            {d.active_version_number ? `Active (v${d.active_version_number})` : "Draft"}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Right 3 Columns */}
                    <div className="xl:col-span-3 space-y-4">
                        {selectedDef && draft && (
                            <>
                                {/* Header & Action Bar */}
                                <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                                    <div className="space-y-1.5">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <h2 className="text-base font-bold text-[#17212F]">{selectedDef.name}</h2>
                                            <WorkflowStatusBadge status={draft.status} />
                                            <span className="text-xs text-[#5B6573]">v{draft.version_number}</span>
                                        </div>
                                        {selectedDef.description && (
                                            <p className="text-xs text-[#5B6573]">{selectedDef.description}</p>
                                        )}
                                        {mode === "advanced" && (
                                            <div className="flex items-center gap-2 flex-wrap pt-1">
                                                {versions.map((v) => (
                                                    <button
                                                        key={v.id}
                                                        type="button"
                                                        onClick={() => handleSelectVersion(v)}
                                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                                                            v.id === draft.id
                                                                ? "bg-[#17365D] text-white border-[#17365D]"
                                                                : "bg-[#F6F8FB] text-[#5B6573] border-[#E2E8F0]"
                                                        }`}
                                                    >
                                                        v{v.version_number} ({v.status})
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                    <div className="flex items-center gap-2 flex-wrap">
                                        {!isEditable ? (
                                            <button
                                                type="button"
                                                disabled={saving}
                                                onClick={handleStartEditing}
                                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                                            >
                                                <Pencil className="w-3.5 h-3.5" />
                                                Edit Rule
                                            </button>
                                        ) : (
                                            <>
                                                <button
                                                    type="button"
                                                    disabled={saving}
                                                    onClick={handleSaveDraft}
                                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E2E8F0] text-[#17212F] hover:bg-slate-50 text-xs font-bold cursor-pointer disabled:opacity-50"
                                                >
                                                    <Save className="w-3.5 h-3.5" />
                                                    Save Draft
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={saving}
                                                    onClick={handlePublish}
                                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                                                >
                                                    <Rocket className="w-3.5 h-3.5" />
                                                    Save &amp; Activate
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </div>

                                {!isEditable && (
                                    <div className="bg-blue-50/60 border border-blue-200 rounded-xl px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-[#17365D]">
                                        <span className="flex items-center gap-2 font-medium">
                                            <CheckCircle2 className="w-4 h-4 text-[#2878C7] shrink-0" />
                                            This rule is live. Existing requests finish under their original rule, and clicking &ldquo;Edit Rule&rdquo; lets you update it safely.
                                        </span>
                                    </div>
                                )}

                                {/* STEP 1: WHEN THIS RULE APPLIES */}
                                <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
                                    <h3 className="text-sm font-bold text-[#17212F]">1. When does this rule apply?</h3>

                                    {mode === "simple" ? (
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                                            <div>
                                                <label className="block font-bold text-[#5B6573] mb-1">
                                                    Department (Optional)
                                                </label>
                                                <select
                                                    disabled={!isEditable}
                                                    value={deptRule?.value ?? ""}
                                                    onChange={(e) => setSimpleRule("department_id", "eq", e.target.value)}
                                                    className="w-full rounded-xl border border-[#E2E8F0] p-2.5 bg-[#F6F8FB]"
                                                >
                                                    <option value="">All Departments</option>
                                                    {meta.departments.map((dept) => (
                                                        <option key={dept.id} value={dept.id}>
                                                            {dept.department_name}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>

                                            {(selectedDef.process_type === "EXPENSE_CLAIM" || selectedDef.process_type === "TIMESHEET") ? (
                                                <div>
                                                    <label className="block font-bold text-[#5B6573] mb-1">
                                                        {selectedDef.process_type === "TIMESHEET"
                                                            ? "Minimum Hours (Optional)"
                                                            : "Minimum Amount (Optional)"}
                                                    </label>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        disabled={!isEditable}
                                                        value={thresholdRule?.value ?? ""}
                                                        onChange={(e) => setSimpleRule(thresholdField, "gte", e.target.value)}
                                                        placeholder="Any amount (no minimum)"
                                                        className="w-full rounded-xl border border-[#E2E8F0] p-2.5 bg-[#F6F8FB]"
                                                    />
                                                </div>
                                            ) : (
                                                <div>
                                                    <label className="block font-bold text-[#5B6573] mb-1">Starts</label>
                                                    <div className="rounded-xl border border-[#E2E8F0] p-2.5 bg-[#F6F8FB] text-[#17212F] font-semibold">
                                                        {TRIGGER_LABELS[draft.trigger_event] || "When submitted"}
                                                    </div>
                                                </div>
                                            )}

                                            {hasExtraCustomRules && (
                                                <div className="md:col-span-2 text-[11px] text-[#5B6573] bg-[#F6F8FB] border border-[#E2E8F0] rounded-xl px-3 py-2">
                                                    This rule also has custom conditions configured. Switch to{" "}
                                                    <button
                                                        type="button"
                                                        onClick={() => setMode("advanced")}
                                                        className="font-bold text-[#2878C7] hover:underline cursor-pointer"
                                                    >
                                                        Advanced Options
                                                    </button>{" "}
                                                    to view or edit them.
                                                </div>
                                            )}
                                        </div>
                                    ) : (
                                        <>
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                                                <div>
                                                    <label className="block font-bold text-[#5B6573] mb-1">Trigger Event</label>
                                                    <select
                                                        disabled={!isEditable}
                                                        value={draft.trigger_event}
                                                        onChange={(e) => setDraft({ ...draft, trigger_event: e.target.value })}
                                                        className="w-full rounded-xl border border-[#E2E8F0] p-2.5 bg-[#F6F8FB]"
                                                    >
                                                        <option value="ON_SUBMIT">On Request Submit</option>
                                                        <option value="ON_RESUBMIT">On Request Resubmit</option>
                                                        <option value="ON_THRESHOLD_BREACH">On Threshold Breach</option>
                                                    </select>
                                                </div>
                                                <div>
                                                    <label className="block font-bold text-[#5B6573] mb-1">Priority Order</label>
                                                    <input
                                                        type="number"
                                                        disabled={!isEditable}
                                                        value={draft.priority_order ?? 100}
                                                        onChange={(e) => setDraft({ ...draft, priority_order: Number(e.target.value) })}
                                                        className="w-full rounded-xl border border-[#E2E8F0] p-2.5 bg-[#F6F8FB]"
                                                    />
                                                </div>
                                            </div>

                                            <div className="bg-[#F6F8FB] rounded-xl border border-[#E2E8F0] p-3.5 space-y-2.5">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-xs font-bold text-[#17212F]">Condition Rules</span>
                                                    {isEditable && (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setDraft((p) => ({
                                                                    ...p,
                                                                    conditions_json: {
                                                                        ...(p.conditions_json || { match_mode: "ALL", rules: [] }),
                                                                        rules: [
                                                                            ...((p.conditions_json && p.conditions_json.rules) || []),
                                                                            { field: "amount", operator: "gte", value: 0 }
                                                                        ]
                                                                    }
                                                                }))
                                                            }
                                                            className="text-xs font-bold text-[#2878C7] hover:underline cursor-pointer"
                                                        >
                                                            + Add Condition
                                                        </button>
                                                    )}
                                                </div>
                                                {((draft.conditions_json && draft.conditions_json.rules) || []).map((rule, rIdx) => (
                                                    <div key={rIdx} className="flex flex-wrap items-center gap-2">
                                                        <select
                                                            disabled={!isEditable}
                                                            value={rule.field}
                                                            onChange={(e) => {
                                                                const next = [...draft.conditions_json.rules];
                                                                next[rIdx] = { ...next[rIdx], field: e.target.value };
                                                                setDraft({ ...draft, conditions_json: { ...draft.conditions_json, rules: next } });
                                                            }}
                                                            className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-xs"
                                                        >
                                                            <option value="amount">Amount</option>
                                                            <option value="hours">Hours / Quantity</option>
                                                            <option value="department_id">Department</option>
                                                            <option value="classification_tier">Classification Tier</option>
                                                            <option value="subtype">Request Subtype</option>
                                                        </select>
                                                        <select
                                                            disabled={!isEditable}
                                                            value={rule.operator}
                                                            onChange={(e) => {
                                                                const next = [...draft.conditions_json.rules];
                                                                next[rIdx] = { ...next[rIdx], operator: e.target.value };
                                                                setDraft({ ...draft, conditions_json: { ...draft.conditions_json, rules: next } });
                                                            }}
                                                            className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-xs"
                                                        >
                                                            <option value="gte">&gt;=</option>
                                                            <option value="gt">&gt;</option>
                                                            <option value="lte">&lt;=</option>
                                                            <option value="lt">&lt;</option>
                                                            <option value="eq">Equals</option>
                                                            <option value="in">In List</option>
                                                        </select>
                                                        {rule.field === "department_id" && rule.operator === "eq" ? (
                                                            <select
                                                                disabled={!isEditable}
                                                                value={rule.value ?? ""}
                                                                onChange={(e) => {
                                                                    const next = [...draft.conditions_json.rules];
                                                                    next[rIdx] = { ...next[rIdx], value: Number(e.target.value) };
                                                                    setDraft({ ...draft, conditions_json: { ...draft.conditions_json, rules: next } });
                                                                }}
                                                                className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-xs"
                                                            >
                                                                <option value="">Select department...</option>
                                                                {meta.departments.map((dept) => (
                                                                    <option key={dept.id} value={dept.id}>{dept.department_name}</option>
                                                                ))}
                                                            </select>
                                                        ) : (
                                                            <input
                                                                type="text"
                                                                disabled={!isEditable}
                                                                value={rule.value ?? ""}
                                                                onChange={(e) => {
                                                                    const next = [...draft.conditions_json.rules];
                                                                    next[rIdx] = { ...next[rIdx], value: e.target.value };
                                                                    setDraft({ ...draft, conditions_json: { ...draft.conditions_json, rules: next } });
                                                                }}
                                                                className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-xs w-36"
                                                            />
                                                        )}
                                                        {isEditable && (
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    const next = draft.conditions_json.rules.filter((_, i) => i !== rIdx);
                                                                    setDraft({ ...draft, conditions_json: { ...draft.conditions_json, rules: next } });
                                                                }}
                                                                className="text-rose-600 hover:text-rose-800 cursor-pointer"
                                                            >
                                                                <Trash2 className="w-3.5 h-3.5" />
                                                            </button>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        </>
                                    )}
                                </div>

                                {/* STEP 2: APPROVAL STEPS */}
                                <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
                                    <div className="flex items-center justify-between gap-2">
                                        <h3 className="text-sm font-bold text-[#17212F]">2. Who approves, in order?</h3>
                                        {isEditable && (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setDraft((p) => ({
                                                        ...p,
                                                        steps_json: [...(p.steps_json || []), DEFAULT_STEP((p.steps_json?.length || 0) + 1)]
                                                    }))
                                                }
                                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold cursor-pointer"
                                            >
                                                <Plus className="w-3.5 h-3.5" />
                                                Add Step
                                            </button>
                                        )}
                                    </div>

                                    <div className="space-y-3">
                                        {(draft.steps_json || []).map((step, sIdx) => (
                                            <div key={sIdx} className="rounded-2xl border border-[#E2E8F0] bg-[#F6F8FB] p-4 space-y-3">
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <span className="w-6 h-6 rounded-full bg-[#17365D] text-white text-xs font-bold flex items-center justify-center">
                                                            {sIdx + 1}
                                                        </span>
                                                        <input
                                                            type="text"
                                                            disabled={!isEditable}
                                                            value={step.step_name}
                                                            onChange={(e) => updateStep(sIdx, { step_name: e.target.value })}
                                                            className="px-3 py-1.5 rounded-xl border border-[#E2E8F0] bg-white text-xs font-bold text-[#17212F]"
                                                        />

                                                        {mode === "simple" ? (
                                                            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B6573] cursor-pointer ml-1">
                                                                <input
                                                                    type="checkbox"
                                                                    disabled={!isEditable}
                                                                    checked={step.execution_mode === "PARALLEL"}
                                                                    onChange={(e) => {
                                                                        const isParallel = e.target.checked;
                                                                        updateStep(sIdx, (prev) => ({
                                                                            ...prev,
                                                                            execution_mode: isParallel ? "PARALLEL" : "SEQUENTIAL",
                                                                            assignees: !isParallel
                                                                                ? [prev.assignees?.[0] || DEFAULT_STEP(1).assignees[0]]
                                                                                : prev.assignees
                                                                        }));
                                                                    }}
                                                                />
                                                                Multiple approvers at once
                                                            </label>
                                                        ) : (
                                                            <select
                                                                disabled={!isEditable}
                                                                value={step.execution_mode}
                                                                onChange={(e) => {
                                                                    const nextMode = e.target.value;
                                                                    updateStep(sIdx, (prev) => ({
                                                                        ...prev,
                                                                        execution_mode: nextMode,
                                                                        assignees:
                                                                            nextMode === "SEQUENTIAL"
                                                                                ? [prev.assignees?.[0] || DEFAULT_STEP(1).assignees[0]]
                                                                                : prev.assignees
                                                                    }));
                                                                }}
                                                                className="px-2.5 py-1.5 rounded-xl border border-[#E2E8F0] bg-white text-xs font-semibold"
                                                            >
                                                                <option value="SEQUENTIAL">Sequential</option>
                                                                <option value="PARALLEL">Parallel</option>
                                                            </select>
                                                        )}

                                                        {step.execution_mode === "PARALLEL" && (
                                                            <select
                                                                disabled={!isEditable}
                                                                value={step.completion_rule || "ALL"}
                                                                onChange={(e) => updateStep(sIdx, { completion_rule: e.target.value })}
                                                                className="px-2.5 py-1.5 rounded-xl border border-[#E2E8F0] bg-white text-xs font-semibold"
                                                            >
                                                                <option value="ALL">All must approve</option>
                                                                <option value="ANY">Any 1 approves</option>
                                                            </select>
                                                        )}
                                                    </div>

                                                    {isEditable && (draft.steps_json || []).length > 1 && (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setDraft((p) => ({
                                                                    ...p,
                                                                    steps_json: p.steps_json.filter((_, i) => i !== sIdx)
                                                                }))
                                                            }
                                                            className="text-rose-600 hover:text-rose-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                                                        >
                                                            <Trash2 className="w-3.5 h-3.5" />
                                                            Remove
                                                        </button>
                                                    )}
                                                </div>

                                                {/* Assignees */}
                                                <div className="space-y-2">
                                                    {(step.assignees || []).map((asg, aIdx) => (
                                                        <div key={aIdx} className="bg-white rounded-xl border border-[#E2E8F0] p-2.5 flex flex-wrap items-center gap-2 text-xs">
                                                            <span className="text-[#5B6573] font-semibold">Approver:</span>
                                                            <select
                                                                disabled={!isEditable}
                                                                value={asg.approver_type}
                                                                onChange={(e) =>
                                                                    updateStep(sIdx, (prev) => {
                                                                        const nextAsg = [...prev.assignees];
                                                                        nextAsg[aIdx] = { ...nextAsg[aIdx], approver_type: e.target.value };
                                                                        return { ...prev, assignees: nextAsg };
                                                                    })
                                                                }
                                                                className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#F6F8FB]"
                                                            >
                                                                {APPROVER_TYPE_OPTIONS.map((opt) => (
                                                                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                                                                ))}
                                                            </select>

                                                            {asg.approver_type === "SPECIFIC_USER" && (
                                                                <select
                                                                    disabled={!isEditable}
                                                                    value={asg.user_id || ""}
                                                                    onChange={(e) =>
                                                                        updateStep(sIdx, (prev) => {
                                                                            const nextAsg = [...prev.assignees];
                                                                            nextAsg[aIdx] = { ...nextAsg[aIdx], user_id: e.target.value };
                                                                            return { ...prev, assignees: nextAsg };
                                                                        })
                                                                    }
                                                                    className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0]"
                                                                >
                                                                    <option value="">Select person...</option>
                                                                    {meta.users.map((u) => (
                                                                        <option key={u.id} value={u.id}>{u.name}</option>
                                                                    ))}
                                                                </select>
                                                            )}

                                                            {(asg.approver_type === "USER_TYPE" || asg.approver_type === "ROLE") && (
                                                                <select
                                                                    disabled={!isEditable}
                                                                    value={asg.user_type_id || ""}
                                                                    onChange={(e) =>
                                                                        updateStep(sIdx, (prev) => {
                                                                            const nextAsg = [...prev.assignees];
                                                                            nextAsg[aIdx] = { ...nextAsg[aIdx], user_type_id: e.target.value };
                                                                            return { ...prev, assignees: nextAsg };
                                                                        })
                                                                    }
                                                                    className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0]"
                                                                >
                                                                    <option value="">Select role...</option>
                                                                    {meta.userTypes.map((ut) => (
                                                                        <option key={ut.id} value={ut.id}>{ut.type_name}</option>
                                                                    ))}
                                                                </select>
                                                            )}

                                                            {mode === "advanced" && (
                                                                <>
                                                                    <span className="text-[#5B6573]">Fallback:</span>
                                                                    <select
                                                                        disabled={!isEditable}
                                                                        value={asg.fallback_type || ""}
                                                                        onChange={(e) =>
                                                                            updateStep(sIdx, (prev) => {
                                                                                const nextAsg = [...prev.assignees];
                                                                                nextAsg[aIdx] = { ...nextAsg[aIdx], fallback_type: e.target.value };
                                                                                return { ...prev, assignees: nextAsg };
                                                                            })
                                                                        }
                                                                        className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#F6F8FB]"
                                                                    >
                                                                        <option value="">None</option>
                                                                        {APPROVER_TYPE_OPTIONS.map((opt) => (
                                                                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                                                                        ))}
                                                                    </select>
                                                                </>
                                                            )}

                                                            {isEditable && step.execution_mode === "PARALLEL" && step.assignees.length > 1 && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        updateStep(sIdx, (prev) => ({
                                                                            ...prev,
                                                                            assignees: prev.assignees.filter((_, i) => i !== aIdx)
                                                                        }))
                                                                    }
                                                                    className="text-rose-600 ml-auto cursor-pointer"
                                                                >
                                                                    <Trash2 className="w-3.5 h-3.5" />
                                                                </button>
                                                            )}
                                                        </div>
                                                    ))}

                                                    {isEditable && step.execution_mode === "PARALLEL" && (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                updateStep(sIdx, (prev) => ({
                                                                    ...prev,
                                                                    assignees: [
                                                                        ...prev.assignees,
                                                                        {
                                                                            branch_key: `branch_${prev.assignees.length + 1}`,
                                                                            approver_type: "DEPARTMENT_HEAD",
                                                                            fallback_type: "ADMIN_USER"
                                                                        }
                                                                    ]
                                                                }))
                                                            }
                                                            className="text-xs font-bold text-[#2878C7] hover:underline cursor-pointer"
                                                        >
                                                            + Add Approver
                                                        </button>
                                                    )}
                                                </div>

                                                {/* Deadline & Limits */}
                                                <div className={`grid grid-cols-1 ${mode === "advanced" ? "md:grid-cols-3" : "md:grid-cols-2"} gap-2.5 text-xs pt-1`}>
                                                    <div>
                                                        <label className="block font-semibold text-[#5B6573] mb-1">
                                                            Response Deadline (Hours)
                                                        </label>
                                                        <input
                                                            type="number"
                                                            disabled={!isEditable}
                                                            value={step.sla_hours ?? ""}
                                                            onChange={(e) => updateStep(sIdx, { sla_hours: e.target.value })}
                                                            placeholder="e.g. 24"
                                                            className="w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-1.5"
                                                        />
                                                    </div>

                                                    {mode === "advanced" && (
                                                        <div>
                                                            <label className="block font-semibold text-[#5B6573] mb-1">Escalation Action</label>
                                                            <select
                                                                disabled={!isEditable}
                                                                value={step.escalation?.action || "ESCALATE_TO_ROLE"}
                                                                onChange={(e) =>
                                                                    updateStep(sIdx, (prev) => ({
                                                                        ...prev,
                                                                        escalation: { ...(prev.escalation || { enabled: true }), action: e.target.value }
                                                                    }))
                                                                }
                                                                className="w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-1.5"
                                                            >
                                                                <option value="NOTIFY_MANAGER">Notify Manager</option>
                                                                <option value="ESCALATE_TO_ROLE">Escalate to Dept Head / Role</option>
                                                                <option value="REASSIGN_TO_ESCALATION_USER">Reassign to Escalation Target</option>
                                                            </select>
                                                        </div>
                                                    )}

                                                    <div>
                                                        <label className="block font-semibold text-[#5B6573] mb-1">
                                                            Max Approval Amount (Optional)
                                                        </label>
                                                        <input
                                                            type="number"
                                                            disabled={!isEditable}
                                                            value={step.max_approval_amount ?? ""}
                                                            onChange={(e) => updateStep(sIdx, { max_approval_amount: e.target.value })}
                                                            placeholder="Unlimited"
                                                            className="w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-1.5"
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                {/* STEP 3: SAFETY GUARDRAILS */}
                                <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-3">
                                    <h3 className="text-sm font-bold text-[#17212F]">3. Safety &amp; Conflict Controls</h3>
                                    <div className="flex flex-wrap gap-4 text-xs">
                                        {[
                                            { key: "block_self_approval", label: "Block employees from approving their own requests" },
                                            { key: "block_repeat_approver_across_steps", label: "Require a different person at each step" },
                                            ...(mode === "advanced"
                                                ? [{ key: "block_conflicted_delegation", label: "Block conflicted backup delegations" }]
                                                : [])
                                        ].map((item) => (
                                            <label key={item.key} className="inline-flex items-center gap-2 font-semibold text-[#17212F] cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    disabled={!isEditable}
                                                    checked={draft.sod_policy_json?.[item.key] !== false}
                                                    onChange={(e) =>
                                                        setDraft({
                                                            ...draft,
                                                            sod_policy_json: {
                                                                ...(draft.sod_policy_json || {}),
                                                                [item.key]: e.target.checked
                                                            }
                                                        })
                                                    }
                                                />
                                                {item.label}
                                            </label>
                                        ))}
                                    </div>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}

            {/* Create Workflow Modal */}
            {createModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleCreateDefinition} className="bg-white rounded-2xl border border-[#E2E8F0] max-w-md w-full p-5 space-y-4 shadow-xl">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-[#17212F]">Create Approval Rule</h3>
                            <button type="button" onClick={() => setCreateModal(false)} className="text-[#5B6573] cursor-pointer">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <div className="space-y-3 text-xs">
                            <div>
                                <label className="block font-bold text-[#17212F] mb-1">Request Type</label>
                                <select
                                    value={newForm.process_type}
                                    onChange={(e) => setNewForm({ ...newForm, process_type: e.target.value })}
                                    className="w-full rounded-xl border border-[#E2E8F0] p-2.5"
                                >
                                    {Object.values(PROCESS_TYPE_META).map((p) => (
                                        <option key={p.key} value={p.key}>{p.label}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block font-bold text-[#17212F] mb-1">Rule Name</label>
                                <input
                                    type="text"
                                    value={newForm.name}
                                    onChange={(e) => setNewForm({ ...newForm, name: e.target.value })}
                                    placeholder="e.g., Standard Expense Approval"
                                    className="w-full rounded-xl border border-[#E2E8F0] p-2.5"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block font-bold text-[#17212F] mb-1">Description (Optional)</label>
                                <textarea
                                    rows={2}
                                    value={newForm.description}
                                    onChange={(e) => setNewForm({ ...newForm, description: e.target.value })}
                                    className="w-full rounded-xl border border-[#E2E8F0] p-2.5"
                                />
                            </div>
                            <label className="inline-flex items-center gap-2 font-semibold text-[#17212F] cursor-pointer pt-1">
                                <input
                                    type="checkbox"
                                    checked={newForm.publish_immediately}
                                    onChange={(e) => setNewForm({ ...newForm, publish_immediately: e.target.checked })}
                                />
                                Activate immediately with default Manager Approval step
                            </label>
                        </div>
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setCreateModal(false)} className="px-3 py-2 rounded-xl border border-[#E2E8F0] text-xs font-bold text-[#5B6573] cursor-pointer">
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-2 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold cursor-pointer">
                                Create Rule
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
