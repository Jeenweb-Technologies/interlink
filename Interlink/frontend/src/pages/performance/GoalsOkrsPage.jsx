import { useEffect, useState, useMemo, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
    listGoals,
    createGoal,
    updateGoal,
    deleteGoal,
    addGoalCheckin,
    getGoalCheckins,
    listKpis,
    getPerformanceMeta
} from "../../api/performanceApi";
import PerformanceSubNav from "../../components/performance/PerformanceSubNav";
import HubSubTabs from "../../components/performance/HubSubTabs";
import StateContainer from "../../components/performance/StateContainer";
import GoalProgressSlider from "../../components/performance/GoalProgressSlider";
import { GOAL_TYPE_LABELS, GOAL_STATUS_LABELS, formatLabel } from "../../components/performance/perfLabels";
import { Plus, Search, GitBranch, Table2, Trash2, TrendingUp, History, ChevronDown, ChevronUp } from "lucide-react";

const STATUS_BADGE = {
    DRAFT: "bg-slate-100 text-slate-700",
    ON_TRACK: "bg-emerald-50 text-emerald-700",
    AT_RISK: "bg-amber-50 text-amber-700",
    BEHIND: "bg-rose-50 text-rose-700",
    COMPLETED: "bg-blue-50 text-[#2878C7]",
    CANCELLED: "bg-slate-100 text-slate-400"
};

export default function GoalsOkrsPage() {
    const [searchParams] = useSearchParams();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [goals, setGoals] = useState([]);
    const [kpis, setKpis] = useState([]);
    const [meta, setMeta] = useState(null);

    const [viewMode, setViewMode] = useState("TREE");
    const [search, setSearch] = useState("");
    const [periodFilter, setPeriodFilter] = useState("");
    const [statusFilter, setStatusFilter] = useState("");

    // Goal Create/Edit Modal
    const [showGoalModal, setShowGoalModal] = useState(false);
    const [showAdvancedGoalFields, setShowAdvancedGoalFields] = useState(false);
    const [editingGoal, setEditingGoal] = useState(null);
    const [goalForm, setGoalForm] = useState({
        title: "",
        description: "",
        goal_type: "OBJECTIVE",
        parent_goal_id: "",
        owner_user_id: "",
        department_id: "",
        kpi_id: "",
        period_label: "2026-Q4",
        metric_unit: "%",
        baseline_value: 0,
        target_value: 100,
        current_value: 0,
        weight_pct: 100,
        visibility: "PUBLIC",
        status: "ON_TRACK"
    });

    // Check-in Modal
    const [checkinGoal, setCheckinGoal] = useState(null);
    const [checkinHistory, setCheckinHistory] = useState([]);
    const [checkinForm, setCheckinForm] = useState({
        new_value: 0,
        progress_pct: 0,
        confidence_level: "HIGH",
        status: "ON_TRACK",
        note: ""
    });

    const loadData = useCallback(async () => {
        setLoading(true);
        setError(null);
        setPermissionDenied(false);
        try {
            const [goalsRes, kpisRes, metaRes] = await Promise.all([
                listGoals(),
                listKpis(),
                getPerformanceMeta()
            ]);
            if (goalsRes.data?.success) setGoals(goalsRes.data.data || []);
            if (kpisRes.data?.success) setKpis(kpisRes.data.data || []);
            if (metaRes.data?.success) setMeta(metaRes.data.data);
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load Goals & OKRs.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => { loadData(); }, 0);
        return () => clearTimeout(timer);
    }, [loadData]);

    // Support adopting a KPI from /performance/kpis?adoptKpiId=...
    useEffect(() => {
        const adoptKpiId = searchParams.get("adoptKpiId");
        if (adoptKpiId && kpis.length > 0) {
            const found = kpis.find((k) => String(k.id) === String(adoptKpiId));
            if (found) {
                const timer = setTimeout(() => {
                    setEditingGoal(null);
                    setGoalForm((prev) => ({
                        ...prev,
                        title: found.name,
                        description: found.description || "",
                        goal_type: "KPI_TARGET",
                        kpi_id: String(found.id),
                        department_id: found.department_id ? String(found.department_id) : "",
                        target_value: Number(found.default_target || 100),
                        metric_unit: found.unit_type === "PERCENT" ? "%" : found.unit_type
                    }));
                    setShowGoalModal(true);
                }, 0);
                return () => clearTimeout(timer);
            }
        }
    }, [searchParams, kpis]);

    const periods = useMemo(
        () => Array.from(new Set(goals.map((g) => g.period_label).filter(Boolean))),
        [goals]
    );

    const filteredGoals = useMemo(() => {
        return goals.filter((g) => {
            if (periodFilter && g.period_label !== periodFilter) return false;
            if (statusFilter && g.status !== statusFilter) return false;
            if (search.trim()) {
                const q = search.trim().toLowerCase();
                return (
                    (g.title || "").toLowerCase().includes(q) ||
                    (g.owner_name || "").toLowerCase().includes(q) ||
                    (g.department_name || "").toLowerCase().includes(q)
                );
            }
            return true;
        });
    }, [goals, periodFilter, statusFilter, search]);

    const treeNodes = useMemo(() => {
        const byId = new Map(filteredGoals.map((g) => [g.id, { ...g, children: [] }]));
        const roots = [];
        for (const node of byId.values()) {
            if (node.parent_goal_id && byId.has(node.parent_goal_id)) {
                byId.get(node.parent_goal_id).children.push(node);
            } else {
                roots.push(node);
            }
        }
        return roots;
    }, [filteredGoals]);

    const openCreateModal = (parentGoalId = "") => {
        setEditingGoal(null);
        setShowAdvancedGoalFields(Boolean(parentGoalId));
        setGoalForm({
            title: "",
            description: "",
            goal_type: parentGoalId ? "KEY_RESULT" : "OBJECTIVE",
            parent_goal_id: parentGoalId ? String(parentGoalId) : "",
            owner_user_id: String(meta?.currentUserId || ""),
            department_id: "",
            kpi_id: "",
            period_label: "2026-Q4",
            metric_unit: "%",
            baseline_value: 0,
            target_value: 100,
            current_value: 0,
            weight_pct: 100,
            visibility: "PUBLIC",
            status: "ON_TRACK"
        });
        setShowGoalModal(true);
    };

    const openEditModal = (g) => {
        setEditingGoal(g);
        setShowAdvancedGoalFields(false);
        setGoalForm({
            title: g.title || "",
            description: g.description || "",
            goal_type: g.goal_type,
            parent_goal_id: g.parent_goal_id ? String(g.parent_goal_id) : "",
            owner_user_id: String(g.owner_user_id),
            department_id: g.department_id ? String(g.department_id) : "",
            kpi_id: g.kpi_id ? String(g.kpi_id) : "",
            period_label: g.period_label || "2026-Q4",
            metric_unit: g.metric_unit || "%",
            baseline_value: Number(g.baseline_value || 0),
            target_value: Number(g.target_value || 100),
            current_value: Number(g.current_value || 0),
            weight_pct: Number(g.weight_pct || 100),
            visibility: g.visibility || "PUBLIC",
            status: g.status || "ON_TRACK"
        });
        setShowGoalModal(true);
    };

    const handleSaveGoal = async (e) => {
        e.preventDefault();
        try {
            if (editingGoal) {
                await updateGoal(editingGoal.id, goalForm);
                toast.success("Goal updated.");
            } else {
                await createGoal(goalForm);
                toast.success("Goal created.");
            }
            setShowGoalModal(false);
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save goal.");
        }
    };

    const handleDeleteGoal = async (id) => {
        if (!window.confirm("Delete this goal?")) return;
        try {
            await deleteGoal(id);
            toast.success("Goal deleted.");
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to delete goal.");
        }
    };

    const openCheckin = async (g) => {
        setCheckinGoal(g);
        setCheckinForm({
            new_value: Number(g.current_value || 0),
            progress_pct: Number(g.progress_pct || 0),
            confidence_level: "HIGH",
            status: g.status || "ON_TRACK",
            note: ""
        });
        try {
            const res = await getGoalCheckins(g.id);
            setCheckinHistory(res.data?.data || []);
        } catch {
            setCheckinHistory([]);
        }
    };

    const handleSubmitCheckin = async (e) => {
        e.preventDefault();
        try {
            await addGoalCheckin(checkinGoal.id, checkinForm);
            toast.success("Progress check-in saved.");
            setCheckinGoal(null);
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save check-in.");
        }
    };

    const renderTreeNode = (node, depth = 0) => (
        <div key={node.id} className={`${depth > 0 ? "ml-6 pl-4 border-l-2 border-[#E2E8F0]" : ""} mt-3`}>
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 hover:border-[#2878C7]/60 transition-colors">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 flex-1 min-w-[220px]">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-[#17365D] text-white text-[10px] font-bold">
                                {formatLabel(GOAL_TYPE_LABELS, node.goal_type)}
                            </span>
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${STATUS_BADGE[node.status] || "bg-slate-100"}`}>
                                {formatLabel(GOAL_STATUS_LABELS, node.status)}
                            </span>
                            <span className="text-[11px] font-semibold text-[#5B6573]">{node.period_label}</span>
                            {node.kpi_code && (
                                <span className="px-2 py-0.5 rounded bg-sky-50 text-[#2878C7] text-[10px] font-semibold">
                                    KPI: {node.kpi_code}
                                </span>
                            )}
                        </div>
                        <h3 className="text-sm font-bold text-[#17212F]">{node.title}</h3>
                        <p className="text-xs text-[#5B6573]">
                            Owner: <span className="font-semibold text-[#17212F]">{node.owner_name}</span>
                            {node.department_name ? ` · ${node.department_name}` : ""}
                            {` · Importance: ${node.weight_pct}% · ${node.current_value}/${node.target_value} ${node.metric_unit}`}
                        </p>
                    </div>
                    <div className="w-full sm:w-56">
                        <GoalProgressSlider value={node.progress_pct} />
                    </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2 mt-3 pt-3 border-t border-slate-100">
                    <button
                        onClick={() => openCheckin(node)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#2878C7] text-white text-xs font-semibold hover:bg-[#2268ae] cursor-pointer"
                    >
                        <TrendingUp className="w-3.5 h-3.5" /> Update Progress
                    </button>
                    <button
                        onClick={() => openCreateModal(node.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#17212F] hover:bg-slate-50 cursor-pointer"
                    >
                        <Plus className="w-3.5 h-3.5" /> Add Sub-Goal
                    </button>
                    <button
                        onClick={() => openEditModal(node)}
                        className="px-2.5 py-1 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#17212F] hover:bg-slate-50 cursor-pointer"
                    >
                        Edit
                    </button>
                    <button
                        onClick={() => handleDeleteGoal(node.id)}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Delete goal"
                    >
                        <Trash2 className="w-3.5 h-3.5" />
                    </button>
                </div>
            </div>
            {node.children.map((ch) => renderTreeNode(ch, depth + 1))}
        </div>
    );

    const hasActiveFilter = Boolean(search.trim() || periodFilter || statusFilter);

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 md:p-6">
            <div className="max-w-7xl mx-auto">
                <PerformanceSubNav screenId="PERF-02" />
                <HubSubTabs
                    items={[
                        { label: "My & Team Goals", path: "/performance/goals" },
                        { label: "Standard KPI Library", path: "/performance/kpis" }
                    ]}
                />

                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <div>
                        <h1 className="text-xl font-bold text-[#17212F]">Goals & OKRs</h1>
                        <p className="text-xs text-[#5B6573] mt-0.5">
                            Set clear goals, connect sub-goals to team priorities, and update your progress regularly.
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-white p-0.5">
                            <button
                                onClick={() => setViewMode("TREE")}
                                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                                    viewMode === "TREE" ? "bg-[#17365D] text-white" : "text-[#5B6573]"
                                }`}
                            >
                                <GitBranch className="w-3.5 h-3.5" /> Tree
                            </button>
                            <button
                                onClick={() => setViewMode("TABLE")}
                                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                                    viewMode === "TABLE" ? "bg-[#17365D] text-white" : "text-[#5B6573]"
                                }`}
                            >
                                <Table2 className="w-3.5 h-3.5" /> Table
                            </button>
                        </div>
                        <button
                            onClick={() => openCreateModal("")}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold hover:bg-[#1e4678] cursor-pointer"
                        >
                            <Plus className="w-3.5 h-3.5" /> New Goal
                        </button>
                    </div>
                </div>

                {/* Filter Bar */}
                <div className="bg-white border border-[#E2E8F0] rounded-xl p-3 mb-5 flex flex-wrap items-center gap-3">
                    <div className="relative flex-1 min-w-[220px]">
                        <Search className="w-4 h-4 text-[#5B6573] absolute left-3 top-2.5" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search goals, owners, or departments..."
                            className="w-full pl-9 pr-3 py-2 border border-[#E2E8F0] rounded-lg text-xs"
                        />
                    </div>
                    <select
                        value={periodFilter}
                        onChange={(e) => setPeriodFilter(e.target.value)}
                        className="px-3 py-2 border border-[#E2E8F0] rounded-lg text-xs bg-white"
                    >
                        <option value="">All Periods</option>
                        {periods.map((p) => (
                            <option key={p} value={p}>{p}</option>
                        ))}
                    </select>
                    <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="px-3 py-2 border border-[#E2E8F0] rounded-lg text-xs bg-white"
                    >
                        <option value="">All Statuses</option>
                        {Object.keys(STATUS_BADGE).map((s) => (
                            <option key={s} value={s}>{formatLabel(GOAL_STATUS_LABELS, s)}</option>
                        ))}
                    </select>
                </div>

                <StateContainer
                    loading={loading}
                    error={error}
                    permissionDenied={permissionDenied}
                    isEmpty={goals.length === 0}
                    isNoSearchResults={goals.length > 0 && filteredGoals.length === 0 && hasActiveFilter}
                    onRetry={loadData}
                    onClearSearch={() => {
                        setSearch("");
                        setPeriodFilter("");
                        setStatusFilter("");
                    }}
                    emptyTitle="No Goals or OKRs Yet"
                    emptyDescription="Create your first Objective or Key Result to begin tracking measurable progress."
                    emptyAction={
                        <button
                            onClick={() => openCreateModal("")}
                            className="px-4 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                        >
                            + Create Goal
                        </button>
                    }
                >
                    {viewMode === "TREE" ? (
                        <div>{treeNodes.map((n) => renderTreeNode(n, 0))}</div>
                    ) : (
                        <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                                <thead className="org-themed-thead bg-[#F6F8FB] border-b border-[#E2E8F0] text-[#5B6573]">
                                    <tr>
                                        <th className="p-3 font-semibold">Goal / Objective</th>
                                        <th className="p-3 font-semibold">Type</th>
                                        <th className="p-3 font-semibold">Owner</th>
                                        <th className="p-3 font-semibold">Period</th>
                                        <th className="p-3 font-semibold">Progress</th>
                                        <th className="p-3 font-semibold">Status</th>
                                        <th className="p-3 font-semibold text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {filteredGoals.map((g) => (
                                        <tr key={g.id} className="hover:bg-slate-50/70">
                                            <td className="p-3 font-semibold text-[#17212F]">{g.title}</td>
                                            <td className="p-3">{formatLabel(GOAL_TYPE_LABELS, g.goal_type)}</td>
                                            <td className="p-3">{g.owner_name}</td>
                                            <td className="p-3">{g.period_label}</td>
                                            <td className="p-3 w-44">
                                                <GoalProgressSlider value={g.progress_pct} />
                                            </td>
                                            <td className="p-3">
                                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${STATUS_BADGE[g.status] || ""}`}>
                                                    {formatLabel(GOAL_STATUS_LABELS, g.status)}
                                                </span>
                                            </td>
                                            <td className="p-3 text-right space-x-2">
                                                <button onClick={() => openCheckin(g)} className="text-[#2878C7] font-semibold hover:underline cursor-pointer">
                                                    Update
                                                </button>
                                                <button onClick={() => openEditModal(g)} className="text-[#17212F] font-semibold hover:underline cursor-pointer">
                                                    Edit
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </StateContainer>
            </div>

            {/* Create/Edit Goal Modal (Simple Mode + Optional Advanced Fields) */}
            {showGoalModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
                    <form onSubmit={handleSaveGoal} className="bg-white rounded-xl border border-[#E2E8F0] w-full max-w-xl p-5 space-y-3 my-8">
                        <h3 className="text-base font-bold text-[#17212F]">
                            {editingGoal ? "Edit Goal" : "Create a New Goal"}
                        </h3>
                        <p className="text-xs text-[#5B6573]">
                            Enter what you want to achieve and the time period. You can optionally link a standard metric or expand advanced settings.
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="sm:col-span-2">
                                <label className="block text-xs font-semibold mb-1">What do you want to achieve? *</label>
                                <input
                                    required
                                    value={goalForm.title}
                                    onChange={(e) => setGoalForm({ ...goalForm, title: e.target.value })}
                                    placeholder="e.g. Complete Q4 client onboarding milestones on time"
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold mb-1">Time Period</label>
                                <input
                                    value={goalForm.period_label}
                                    onChange={(e) => setGoalForm({ ...goalForm, period_label: e.target.value })}
                                    placeholder="e.g. 2026-Q4"
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold mb-1">Standard Metric (Optional)</label>
                                <select
                                    value={goalForm.kpi_id}
                                    onChange={(e) => {
                                        const kpiId = e.target.value;
                                        const found = kpis.find((k) => String(k.id) === String(kpiId));
                                        setGoalForm((prev) => ({
                                            ...prev,
                                            kpi_id: kpiId,
                                            title: !prev.title.trim() && found ? found.name : prev.title,
                                            goal_type: found && !prev.parent_goal_id ? "KPI_TARGET" : prev.goal_type,
                                            target_value: found ? Number(found.default_target || 100) : prev.target_value,
                                            metric_unit: found ? (found.unit_type === "PERCENT" ? "%" : found.unit_type) : prev.metric_unit
                                        }));
                                    }}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                >
                                    <option value="">Track by % progress</option>
                                    {kpis.map((k) => (
                                        <option key={k.id} value={k.id}>{k.code} · {k.name}</option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={() => setShowAdvancedGoalFields((v) => !v)}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2878C7] hover:underline cursor-pointer pt-1"
                        >
                            {showAdvancedGoalFields ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            {showAdvancedGoalFields ? "Hide Advanced Options" : "Show Advanced Options (Parent Goal, Targets, Weight, Visibility)"}
                        </button>

                        {showAdvancedGoalFields && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#F6F8FB] border border-[#E2E8F0]">
                                <div>
                                    <label className="block text-xs font-semibold mb-1">Goal Type</label>
                                    <select
                                        value={goalForm.goal_type}
                                        onChange={(e) => setGoalForm({ ...goalForm, goal_type: e.target.value })}
                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm bg-white"
                                    >
                                        <option value="OBJECTIVE">Main Goal</option>
                                        <option value="KEY_RESULT">Sub-Goal</option>
                                        <option value="KPI_TARGET">Metric Target</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold mb-1">Links Under (Parent Goal)</label>
                                    <select
                                        value={goalForm.parent_goal_id}
                                        onChange={(e) => setGoalForm({ ...goalForm, parent_goal_id: e.target.value })}
                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm bg-white"
                                    >
                                        <option value="">None (Top-Level Goal)</option>
                                        {goals
                                            .filter((x) => !editingGoal || x.id !== editingGoal.id)
                                            .map((x) => (
                                                <option key={x.id} value={x.id}>{x.title}</option>
                                            ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold mb-1">Owner</label>
                                    <select
                                        value={goalForm.owner_user_id}
                                        onChange={(e) => setGoalForm({ ...goalForm, owner_user_id: e.target.value })}
                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm bg-white"
                                    >
                                        {(meta?.users || []).map((u) => (
                                            <option key={u.id} value={u.id}>{u.name}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold mb-1">Importance (Weight %)</label>
                                    <input
                                        type="number"
                                        min="1"
                                        max="100"
                                        value={goalForm.weight_pct}
                                        onChange={(e) => setGoalForm({ ...goalForm, weight_pct: e.target.value })}
                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm bg-white"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold mb-1">Starting Value</label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        value={goalForm.baseline_value}
                                        onChange={(e) => setGoalForm({ ...goalForm, baseline_value: e.target.value })}
                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm bg-white"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold mb-1">Target Value</label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        value={goalForm.target_value}
                                        onChange={(e) => setGoalForm({ ...goalForm, target_value: e.target.value })}
                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm bg-white"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold mb-1">Unit</label>
                                    <input
                                        value={goalForm.metric_unit}
                                        onChange={(e) => setGoalForm({ ...goalForm, metric_unit: e.target.value })}
                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm bg-white"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold mb-1">Who Can See This</label>
                                    <select
                                        value={goalForm.visibility}
                                        onChange={(e) => setGoalForm({ ...goalForm, visibility: e.target.value })}
                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm bg-white"
                                    >
                                        <option value="PUBLIC">Everyone in Company</option>
                                        <option value="DEPARTMENT">My Department Only</option>
                                        <option value="PRIVATE">Only Me & My Manager</option>
                                    </select>
                                </div>
                            </div>
                        )}
                        <div className="flex justify-end gap-2 pt-3">
                            <button
                                type="button"
                                onClick={() => setShowGoalModal(false)}
                                className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#5B6573] cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                className="px-4 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                            >
                                Save Goal
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Check-in Modal */}
            {checkinGoal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
                    <form onSubmit={handleSubmitCheckin} className="bg-white rounded-xl border border-[#E2E8F0] w-full max-w-lg p-5 space-y-4">
                        <h3 className="text-base font-bold text-[#17212F]">Update Progress: {checkinGoal.title}</h3>
                        <GoalProgressSlider
                            value={checkinForm.progress_pct}
                            onChange={(pct) => setCheckinForm({ ...checkinForm, progress_pct: pct })}
                            label="How far along are you?"
                        />
                        <div className={`grid gap-3 ${checkinGoal.metric_unit !== "%" ? "grid-cols-2" : "grid-cols-1"}`}>
                            {checkinGoal.metric_unit !== "%" && (
                                <div>
                                    <label className="block text-xs font-semibold mb-1">Current Value ({checkinGoal.metric_unit})</label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        value={checkinForm.new_value}
                                        onChange={(e) => setCheckinForm({ ...checkinForm, new_value: e.target.value })}
                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                    />
                                </div>
                            )}
                            <div>
                                <label className="block text-xs font-semibold mb-1">How is it going?</label>
                                <select
                                    value={checkinForm.status}
                                    onChange={(e) => setCheckinForm({ ...checkinForm, status: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                >
                                    <option value="ON_TRACK">On Track</option>
                                    <option value="AT_RISK">Needs Attention</option>
                                    <option value="BEHIND">Behind Schedule</option>
                                    <option value="COMPLETED">Completed</option>
                                </select>
                            </div>
                        </div>
                        <div>
                            <label className="block text-xs font-semibold mb-1">Quick Update Note</label>
                            <textarea
                                rows={2}
                                value={checkinForm.note}
                                onChange={(e) => setCheckinForm({ ...checkinForm, note: e.target.value })}
                                placeholder="What moved forward or needs help?"
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                            />
                        </div>
                        {checkinHistory.length > 0 && (
                            <div className="border-t border-[#E2E8F0] pt-3">
                                <div className="flex items-center gap-1.5 text-xs font-bold text-[#5B6573] mb-2">
                                    <History className="w-3.5 h-3.5" /> Recent Check-ins
                                </div>
                                <div className="max-h-32 overflow-y-auto space-y-1.5">
                                    {checkinHistory.map((h) => (
                                        <div key={h.id} className="text-[11px] text-[#5B6573] flex justify-between">
                                            <span>{h.author_name}: {h.progress_pct}% — {h.note || "No note"}</span>
                                            <span>{String(h.created_at).slice(0, 10)}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setCheckinGoal(null)}
                                className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#5B6573] cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                className="px-4 py-2 rounded-lg bg-[#2878C7] text-white text-xs font-semibold cursor-pointer"
                            >
                                Record Check-in
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
