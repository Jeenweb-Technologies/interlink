import { useEffect, useState, useCallback } from "react";
import toast from "react-hot-toast";
import {
    listReviewCycles,
    createReviewCycle,
    launchReviewCycle,
    releaseReviewCycle,
    listReviewTemplates,
    createReviewTemplate,
    getPerformancePolicy,
    updatePerformancePolicy,
    runRetentionSweep
} from "../../api/performanceApi";
import PerformanceSubNav from "../../components/performance/PerformanceSubNav";
import StateContainer from "../../components/performance/StateContainer";
import AnonymityBadge from "../../components/performance/AnonymityBadge";
import { Plus, Play, Send, Shield, FileText, CalendarRange, Trash2 } from "lucide-react";

export default function ReviewCycleSetupPage() {
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [activeTab, setActiveTab] = useState("CYCLES");
    const [cycles, setCycles] = useState([]);
    const [templates, setTemplates] = useState([]);
    const [policy, setPolicy] = useState(null);

    const [showCycleModal, setShowCycleModal] = useState(false);
    const [cycleForm, setCycleForm] = useState({
        name: "",
        cycle_type: "QUARTERLY",
        template_id: "",
        start_date: "",
        end_date: "",
        self_review_deadline: "",
        peer_feedback_deadline: "",
        manager_review_deadline: "",
        anonymity_mode: "ANONYMOUS_TO_SUBJECT",
        min_anonymous_responses: 3,
        disclosure_timing: "ON_MANAGER_RELEASE"
    });

    const [showTemplateModal, setShowTemplateModal] = useState(false);
    const [tplForm, setTplForm] = useState({
        name: "",
        description: "",
        sections_json: [
            { key: "goals", title: "Goal & KPI Attainment", weight: 50, type: "RATING_AND_COMMENT", prompt: "Evaluate goal delivery." },
            { key: "competencies", title: "Core Competencies", weight: 35, type: "COMPETENCY_RATINGS", prompt: "Evaluate competencies." },
            { key: "values", title: "Collaboration & Values", weight: 15, type: "RATING_AND_COMMENT", prompt: "Evaluate teamwork." }
        ]
    });

    const loadAll = useCallback(async () => {
        setLoading(true);
        setError(null);
        setPermissionDenied(false);
        try {
            const [cRes, tRes, pRes] = await Promise.all([
                listReviewCycles(),
                listReviewTemplates(),
                getPerformancePolicy()
            ]);
            if (cRes.data?.success) setCycles(cRes.data.data || []);
            if (tRes.data?.success) setTemplates(tRes.data.data || []);
            if (pRes.data?.success) setPolicy(pRes.data.data);
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load cycle setup.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => { loadAll(); }, 0);
        return () => clearTimeout(timer);
    }, [loadAll]);

    const handleCreateCycle = async (e) => {
        e.preventDefault();
        try {
            await createReviewCycle({
                ...cycleForm,
                template_id: cycleForm.template_id || templates[0]?.id || null
            });
            toast.success("Review cycle created.");
            setShowCycleModal(false);
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create cycle.");
        }
    };

    const handleLaunchCycle = async (cycle) => {
        if (!window.confirm(`Launch "${cycle.name}" and generate appraisal forms for all eligible employees?`)) return;
        try {
            const res = await launchReviewCycle(cycle.id);
            toast.success(res.data?.message || "Cycle launched.");
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to launch cycle.");
        }
    };

    const handleReleaseCycle = async (cycle) => {
        if (!window.confirm(`Release all reviews in "${cycle.name}" to employees?`)) return;
        try {
            const res = await releaseReviewCycle(cycle.id);
            toast.success(res.data?.message || "Cycle released.");
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to release cycle.");
        }
    };

    const handleCreateTemplate = async (e) => {
        e.preventDefault();
        const total = tplForm.sections_json.reduce((s, x) => s + Number(x.weight || 0), 0);
        if (Math.round(total) !== 100) {
            toast.error("Template section weights must sum to 100%.");
            return;
        }
        try {
            await createReviewTemplate({
                ...tplForm,
                rating_scale_json: [
                    { score: 1, label: "Needs Significant Improvement" },
                    { score: 2, label: "Developing" },
                    { score: 3, label: "Meets Expectations" },
                    { score: 4, label: "Exceeds Expectations" },
                    { score: 5, label: "Outstanding" }
                ]
            });
            toast.success("Review template created.");
            setShowTemplateModal(false);
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create template.");
        }
    };

    const handleSavePolicy = async (e) => {
        e.preventDefault();
        try {
            await updatePerformancePolicy(policy);
            toast.success("Retention & employee access policy saved.");
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update policy.");
        }
    };

    const handleRunRetentionSweep = async () => {
        try {
            const res = await runRetentionSweep();
            toast.success(res.data?.message || "Retention sweep completed.");
        } catch (err) {
            toast.error(err.response?.data?.message || "Retention sweep failed.");
        }
    };

    return (
        <div className="min-h-screen bg-[#F6F8FB] p-4 md:p-6">
            <div className="max-w-7xl mx-auto">
                <PerformanceSubNav screenId="PERF-06" />

                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <div>
                        <h1 className="text-xl font-bold text-[#17212F]">Review Cycle Setup & Governance</h1>
                        <p className="text-xs text-[#5B6573] mt-0.5">
                            Configure review cycles, weighted templates, anonymity thresholds, and retention & access policies.
                        </p>
                    </div>
                    <div className="flex gap-2">
                        {activeTab === "CYCLES" && (
                            <button
                                onClick={() => setShowCycleModal(true)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                            >
                                <Plus className="w-3.5 h-3.5" /> New Review Cycle
                            </button>
                        )}
                        {activeTab === "TEMPLATES" && (
                            <button
                                onClick={() => setShowTemplateModal(true)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                            >
                                <Plus className="w-3.5 h-3.5" /> New Template
                            </button>
                        )}
                    </div>
                </div>

                {/* Section Tabs */}
                <div className="flex gap-2 mb-5">
                    {[
                        { key: "CYCLES", label: "Review Cycles", icon: CalendarRange },
                        { key: "TEMPLATES", label: "Review Templates", icon: FileText },
                        { key: "POLICY", label: "Retention & Access Policy", icon: Shield }
                    ].map((t) => {
                        const Icon = t.icon;
                        return (
                            <button
                                key={t.key}
                                onClick={() => setActiveTab(t.key)}
                                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                                    activeTab === t.key
                                        ? "bg-[#17365D] text-white border-[#17365D]"
                                        : "bg-white text-[#5B6573] border-[#E2E8F0]"
                                }`}
                            >
                                <Icon className="w-3.5 h-3.5" /> {t.label}
                            </button>
                        );
                    })}
                </div>

                <StateContainer loading={loading} error={error} permissionDenied={permissionDenied} onRetry={loadAll}>
                    {activeTab === "CYCLES" && (
                        cycles.length === 0 ? (
                            <div className="bg-white border border-[#E2E8F0] rounded-xl p-10 text-center text-xs text-[#5B6573]">
                                No review cycles configured yet. Click “New Review Cycle” to start.
                            </div>
                        ) : (
                            <div className="space-y-4">
                                {cycles.map((c) => (
                                    <div key={c.id} className="bg-white border border-[#E2E8F0] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
                                        <div className="space-y-1.5">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="px-2 py-0.5 rounded bg-[#17365D] text-white text-[10px] font-bold">
                                                    {c.cycle_type}
                                                </span>
                                                <span className="px-2 py-0.5 rounded bg-sky-50 text-[#2878C7] text-[10px] font-bold">
                                                    {c.status}
                                                </span>
                                                <AnonymityBadge mode={c.anonymity_mode} minThreshold={c.min_anonymous_responses} />
                                            </div>
                                            <h3 className="text-base font-bold text-[#17212F]">{c.name}</h3>
                                            <p className="text-xs text-[#5B6573]">
                                                Template: <span className="font-semibold text-[#17212F]">{c.template_name || "Default"}</span> ·{" "}
                                                {String(c.start_date).slice(0, 10)} → {String(c.end_date).slice(0, 10)} ·{" "}
                                                Participants: {c.total_participants || 0} (Released: {c.released_count || 0})
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            {c.status === "DRAFT" && (
                                                <button
                                                    onClick={() => handleLaunchCycle(c)}
                                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#2878C7] text-white text-xs font-semibold cursor-pointer"
                                                >
                                                    <Play className="w-3.5 h-3.5" /> Launch Cycle
                                                </button>
                                            )}
                                            {["ACTIVE", "CALIBRATION"].includes(c.status) && (
                                                <button
                                                    onClick={() => handleReleaseCycle(c)}
                                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                                                >
                                                    <Send className="w-3.5 h-3.5" /> Release Reviews
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )
                    )}

                    {activeTab === "TEMPLATES" && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {templates.map((t) => (
                                <div key={t.id} className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-3">
                                    <div className="flex items-center justify-between">
                                        <h3 className="text-sm font-bold text-[#17212F]">{t.name}</h3>
                                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                                            {t.is_active ? "ACTIVE" : "INACTIVE"}
                                        </span>
                                    </div>
                                    <p className="text-xs text-[#5B6573]">{t.description}</p>
                                    <div className="space-y-1.5 pt-2 border-t border-slate-100">
                                        {(t.sections_json || []).map((sec) => (
                                            <div key={sec.key} className="flex justify-between text-xs">
                                                <span className="font-semibold text-[#17212F]">{sec.title}</span>
                                                <span className="text-[#2878C7] font-bold">{sec.weight}%</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    {activeTab === "POLICY" && policy && (
                        <form onSubmit={handleSavePolicy} className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5 max-w-3xl">
                            <div className="flex items-center justify-between">
                                <div>
                                    <h2 className="text-base font-bold text-[#17212F]">Retention, Anonymity & Employee Access Policy</h2>
                                    <p className="text-xs text-[#5B6573]">Changes are logged to the immutable system audit trail.</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={handleRunRetentionSweep}
                                    className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#17365D] hover:bg-slate-50 cursor-pointer"
                                >
                                    Run Retention Sweep Now
                                </button>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-semibold mb-1">Default Peer Anonymity Mode</label>
                                    <select
                                        value={policy.default_anonymity_mode}
                                        onChange={(e) => setPolicy({ ...policy, default_anonymity_mode: e.target.value })}
                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                    >
                                        <option value="ANONYMOUS_TO_SUBJECT">Anonymous to Subject (Manager Visible)</option>
                                        <option value="DOUBLE_BLIND_AGGREGATE">Double-Blind (HR Only)</option>
                                        <option value="NAMED">Named Attribution</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold mb-1">Min Anonymous Responses Threshold</label>
                                    <input
                                        type="number"
                                        min="1"
                                        max="20"
                                        value={policy.min_anonymous_responses}
                                        onChange={(e) => setPolicy({ ...policy, min_anonymous_responses: Number(e.target.value) })}
                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold mb-1">Default Disclosure Timing</label>
                                    <select
                                        value={policy.default_disclosure_timing}
                                        onChange={(e) => setPolicy({ ...policy, default_disclosure_timing: e.target.value })}
                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                    >
                                        <option value="ON_MANAGER_RELEASE">On Manager / Cycle Release</option>
                                        <option value="AFTER_CYCLE_LOCK">After Calibration & Lock</option>
                                        <option value="IMMEDIATE_ON_SUBMIT">Immediate on Submit</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold mb-1">Retention Period (Months)</label>
                                    <input
                                        type="number"
                                        min="1"
                                        max="240"
                                        value={policy.retention_months}
                                        onChange={(e) => setPolicy({ ...policy, retention_months: Number(e.target.value) })}
                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold mb-1">Post-Retention Action</label>
                                    <select
                                        value={policy.post_retention_action}
                                        onChange={(e) => setPolicy({ ...policy, post_retention_action: e.target.value })}
                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                    >
                                        <option value="ARCHIVE_READONLY">Archive Read-Only</option>
                                        <option value="ANONYMIZE_COMMENTS">Anonymize Free-Text Comments</option>
                                        <option value="PURGE_SENSITIVE_NOTES">Purge Private & HR Notes</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold mb-1">Former Employee Access Window (Days)</label>
                                    <input
                                        type="number"
                                        min="0"
                                        value={policy.former_employee_access_days}
                                        onChange={(e) => setPolicy({ ...policy, former_employee_access_days: Number(e.target.value) })}
                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                    />
                                </div>
                            </div>

                            <div className="space-y-2 pt-2">
                                <label className="flex items-center gap-2 text-xs font-semibold text-[#17212F]">
                                    <input
                                        type="checkbox"
                                        checked={Boolean(policy.allow_employee_export)}
                                        onChange={(e) => setPolicy({ ...policy, allow_employee_export: e.target.checked })}
                                    />
                                    Allow employees to export their released appraisal summary
                                </label>
                                <label className="flex items-center gap-2 text-xs font-semibold text-[#17212F]">
                                    <input
                                        type="checkbox"
                                        checked={Boolean(policy.require_employee_acknowledgement)}
                                        onChange={(e) => setPolicy({ ...policy, require_employee_acknowledgement: e.target.checked })}
                                    />
                                    Require formal employee acknowledgement sign-off after release
                                </label>
                            </div>

                            <div className="flex justify-end">
                                <button
                                    type="submit"
                                    className="px-5 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                                >
                                    Save Policy
                                </button>
                            </div>
                        </form>
                    )}
                </StateContainer>
            </div>

            {showCycleModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
                    <form onSubmit={handleCreateCycle} className="bg-white rounded-xl border border-[#E2E8F0] w-full max-w-lg p-5 space-y-3 my-8">
                        <h3 className="text-base font-bold text-[#17212F]">Create Performance Review Cycle</h3>
                        <div className="grid grid-cols-2 gap-3">
                            <div className="col-span-2">
                                <label className="block text-xs font-semibold mb-1">Cycle Name *</label>
                                <input
                                    required
                                    value={cycleForm.name}
                                    onChange={(e) => setCycleForm({ ...cycleForm, name: e.target.value })}
                                    placeholder="2026 Q4 Annual Performance Review"
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold mb-1">Cycle Type</label>
                                <select
                                    value={cycleForm.cycle_type}
                                    onChange={(e) => setCycleForm({ ...cycleForm, cycle_type: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                >
                                    <option value="QUARTERLY">Quarterly</option>
                                    <option value="SEMI_ANNUAL">Semi-Annual</option>
                                    <option value="ANNUAL">Annual</option>
                                    <option value="PROBATION">Probation</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-semibold mb-1">Template</label>
                                <select
                                    value={cycleForm.template_id}
                                    onChange={(e) => setCycleForm({ ...cycleForm, template_id: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                >
                                    {templates.map((t) => (
                                        <option key={t.id} value={t.id}>{t.name}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-semibold mb-1">Start Date *</label>
                                <input
                                    type="date"
                                    required
                                    value={cycleForm.start_date}
                                    onChange={(e) => setCycleForm({ ...cycleForm, start_date: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold mb-1">End Date *</label>
                                <input
                                    type="date"
                                    required
                                    value={cycleForm.end_date}
                                    onChange={(e) => setCycleForm({ ...cycleForm, end_date: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold mb-1">Self-Review Deadline</label>
                                <input
                                    type="date"
                                    value={cycleForm.self_review_deadline}
                                    onChange={(e) => setCycleForm({ ...cycleForm, self_review_deadline: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold mb-1">Manager Review Deadline</label>
                                <input
                                    type="date"
                                    value={cycleForm.manager_review_deadline}
                                    onChange={(e) => setCycleForm({ ...cycleForm, manager_review_deadline: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold mb-1">Peer Anonymity Mode</label>
                                <select
                                    value={cycleForm.anonymity_mode}
                                    onChange={(e) => setCycleForm({ ...cycleForm, anonymity_mode: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                >
                                    <option value="ANONYMOUS_TO_SUBJECT">Anonymous to Subject</option>
                                    <option value="DOUBLE_BLIND_AGGREGATE">Double-Blind</option>
                                    <option value="NAMED">Named</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-semibold mb-1">Min Anon Responses</label>
                                <input
                                    type="number"
                                    min="1"
                                    value={cycleForm.min_anonymous_responses}
                                    onChange={(e) => setCycleForm({ ...cycleForm, min_anonymous_responses: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                />
                            </div>
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button
                                type="button"
                                onClick={() => setShowCycleModal(false)}
                                className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#5B6573] cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                className="px-4 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                            >
                                Create Cycle
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {showTemplateModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
                    <form onSubmit={handleCreateTemplate} className="bg-white rounded-xl border border-[#E2E8F0] w-full max-w-lg p-5 space-y-3">
                        <h3 className="text-base font-bold text-[#17212F]">New Review Template</h3>
                        <div>
                            <label className="block text-xs font-semibold mb-1">Template Name *</label>
                            <input
                                required
                                value={tplForm.name}
                                onChange={(e) => setTplForm({ ...tplForm, name: e.target.value })}
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold mb-1">Description</label>
                            <input
                                value={tplForm.description}
                                onChange={(e) => setTplForm({ ...tplForm, description: e.target.value })}
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                            />
                        </div>
                        <div className="space-y-2">
                            <div className="flex justify-between items-center">
                                <span className="text-xs font-semibold">Weighted Sections (must total 100%)</span>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setTplForm({
                                            ...tplForm,
                                            sections_json: [
                                                ...tplForm.sections_json,
                                                { key: `sec_${Date.now()}`, title: "New Section", weight: 0, type: "RATING_AND_COMMENT", prompt: "" }
                                            ]
                                        })
                                    }
                                    className="text-xs font-semibold text-[#2878C7] cursor-pointer"
                                >
                                    + Add Section
                                </button>
                            </div>
                            {tplForm.sections_json.map((sec, idx) => (
                                <div key={sec.key} className="flex items-center gap-2">
                                    <input
                                        value={sec.title}
                                        onChange={(e) => {
                                            const copy = [...tplForm.sections_json];
                                            copy[idx].title = e.target.value;
                                            setTplForm({ ...tplForm, sections_json: copy });
                                        }}
                                        className="flex-1 px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg text-xs"
                                    />
                                    <input
                                        type="number"
                                        min="0"
                                        max="100"
                                        value={sec.weight}
                                        onChange={(e) => {
                                            const copy = [...tplForm.sections_json];
                                            copy[idx].weight = Number(e.target.value);
                                            setTplForm({ ...tplForm, sections_json: copy });
                                        }}
                                        className="w-20 px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg text-xs"
                                    />
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setTplForm({
                                                ...tplForm,
                                                sections_json: tplForm.sections_json.filter((_, i) => i !== idx)
                                            })
                                        }
                                        className="text-rose-600 p-1 cursor-pointer"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            ))}
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button
                                type="button"
                                onClick={() => setShowTemplateModal(false)}
                                className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#5B6573] cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                className="px-4 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                            >
                                Save Template
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
