import { useEffect, useState, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { listKpis, createKpi, updateKpi, deleteKpi, getPerformanceMeta } from "../../api/performanceApi";
import PerformanceSubNav from "../../components/performance/PerformanceSubNav";
import StateContainer from "../../components/performance/StateContainer";
import { usePermission } from "../../context/PermissionContext";
import { Plus, Search, Library, ArrowUpRight, Archive } from "lucide-react";

export default function KpiLibraryPage() {
    const navigate = useNavigate();
    const { hasPermission, isAdmin } = usePermission();
    const canManage = isAdmin || hasPermission("performance_admin", "write") || hasPermission("performance_admin", "update");

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [kpis, setKpis] = useState([]);
    const [meta, setMeta] = useState(null);
    const [search, setSearch] = useState("");
    const [categoryFilter, setCategoryFilter] = useState("");

    const [showModal, setShowModal] = useState(false);
    const [editing, setEditing] = useState(null);
    const [form, setForm] = useState({
        code: "",
        name: "",
        description: "",
        category: "Delivery",
        department_id: "",
        unit_type: "PERCENT",
        direction: "HIGHER_IS_BETTER",
        default_target: 100,
        calculation_formula: "",
        data_source: "MANUAL"
    });

    const loadData = useCallback(async () => {
        setLoading(true);
        setError(null);
        setPermissionDenied(false);
        try {
            const [kpiRes, metaRes] = await Promise.all([listKpis(), getPerformanceMeta()]);
            if (kpiRes.data?.success) setKpis(kpiRes.data.data || []);
            if (metaRes.data?.success) setMeta(metaRes.data.data);
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load KPI library.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => { loadData(); }, 0);
        return () => clearTimeout(timer);
    }, [loadData]);

    const categories = useMemo(
        () => Array.from(new Set(kpis.map((k) => k.category).filter(Boolean))),
        [kpis]
    );

    const filtered = useMemo(() => {
        return kpis.filter((k) => {
            if (categoryFilter && k.category !== categoryFilter) return false;
            if (search.trim()) {
                const q = search.trim().toLowerCase();
                return (
                    (k.code || "").toLowerCase().includes(q) ||
                    (k.name || "").toLowerCase().includes(q) ||
                    (k.description || "").toLowerCase().includes(q)
                );
            }
            return true;
        });
    }, [kpis, categoryFilter, search]);

    const openModal = (kpi = null) => {
        setEditing(kpi);
        setForm(
            kpi
                ? {
                      code: kpi.code,
                      name: kpi.name,
                      description: kpi.description || "",
                      category: kpi.category || "Delivery",
                      department_id: kpi.department_id ? String(kpi.department_id) : "",
                      unit_type: kpi.unit_type || "PERCENT",
                      direction: kpi.direction || "HIGHER_IS_BETTER",
                      default_target: Number(kpi.default_target || 100),
                      calculation_formula: kpi.calculation_formula || "",
                      data_source: kpi.data_source || "MANUAL"
                  }
                : {
                      code: "",
                      name: "",
                      description: "",
                      category: "Delivery",
                      department_id: "",
                      unit_type: "PERCENT",
                      direction: "HIGHER_IS_BETTER",
                      default_target: 100,
                      calculation_formula: "",
                      data_source: "MANUAL"
                  }
        );
        setShowModal(true);
    };

    const handleSave = async (e) => {
        e.preventDefault();
        try {
            if (editing) {
                await updateKpi(editing.id, form);
                toast.success("KPI updated.");
            } else {
                await createKpi(form);
                toast.success("KPI added to library.");
            }
            setShowModal(false);
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save KPI.");
        }
    };

    const handleArchive = async (id) => {
        if (!window.confirm("Archive this KPI from the active catalog?")) return;
        try {
            await deleteKpi(id);
            toast.success("KPI archived.");
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to archive KPI.");
        }
    };

    return (
        <div className="min-h-screen bg-[#F6F8FB] p-4 md:p-6">
            <div className="max-w-7xl mx-auto">
                <PerformanceSubNav screenId="PERF-05" />

                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <div>
                        <h1 className="text-xl font-bold text-[#17212F]">KPI Library</h1>
                        <p className="text-xs text-[#5B6573] mt-0.5">
                            Standardized performance indicators across departments with targets, formulas, and operational data sources.
                        </p>
                    </div>
                    {canManage && (
                        <button
                            onClick={() => openModal(null)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold hover:bg-[#1e4678] cursor-pointer"
                        >
                            <Plus className="w-3.5 h-3.5" /> New KPI Metric
                        </button>
                    )}
                </div>

                <div className="bg-white border border-[#E2E8F0] rounded-xl p-3 mb-5 flex flex-wrap gap-3">
                    <div className="relative flex-1 min-w-[220px]">
                        <Search className="w-4 h-4 text-[#5B6573] absolute left-3 top-2.5" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search KPI code, metric name, or formula..."
                            className="w-full pl-9 pr-3 py-2 border border-[#E2E8F0] rounded-lg text-xs"
                        />
                    </div>
                    <select
                        value={categoryFilter}
                        onChange={(e) => setCategoryFilter(e.target.value)}
                        className="px-3 py-2 border border-[#E2E8F0] rounded-lg text-xs bg-white"
                    >
                        <option value="">All Categories</option>
                        {categories.map((c) => (
                            <option key={c} value={c}>{c}</option>
                        ))}
                    </select>
                </div>

                <StateContainer
                    loading={loading}
                    error={error}
                    permissionDenied={permissionDenied}
                    isEmpty={kpis.length === 0}
                    isNoSearchResults={kpis.length > 0 && filtered.length === 0}
                    onRetry={loadData}
                    onClearSearch={() => {
                        setSearch("");
                        setCategoryFilter("");
                    }}
                    emptyTitle="KPI Library Is Empty"
                    emptyDescription="Add standardized KPI definitions so teams can adopt consistent metrics in their OKRs."
                >
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {filtered.map((k) => (
                            <div key={k.id} className="bg-white border border-[#E2E8F0] rounded-xl p-4 flex flex-col justify-between gap-3">
                                <div>
                                    <div className="flex items-center justify-between gap-2 mb-2">
                                        <span className="px-2 py-0.5 rounded bg-[#17365D] text-white text-[10px] font-bold">
                                            {k.code}
                                        </span>
                                        <span className="px-2 py-0.5 rounded bg-sky-50 text-[#2878C7] text-[10px] font-semibold">
                                            {k.data_source}
                                        </span>
                                    </div>
                                    <h3 className="text-sm font-bold text-[#17212F] flex items-center gap-1.5">
                                        <Library className="w-3.5 h-3.5 text-[#2878C7]" />
                                        {k.name}
                                    </h3>
                                    <p className="text-xs text-[#5B6573] mt-1">{k.description || "No description"}</p>
                                    <div className="mt-3 p-2.5 rounded-lg bg-[#F6F8FB] text-[11px] space-y-1">
                                        <div className="flex justify-between">
                                            <span className="text-[#5B6573]">Default Target:</span>
                                            <span className="font-bold text-[#17212F]">{k.default_target} ({k.unit_type})</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-[#5B6573]">Direction:</span>
                                            <span className="font-semibold text-[#17212F]">{k.direction.replace(/_/g, " ")}</span>
                                        </div>
                                        {k.calculation_formula && (
                                            <div className="text-[#5B6573] truncate" title={k.calculation_formula}>
                                                Formula: <span className="font-mono">{k.calculation_formula}</span>
                                            </div>
                                        )}
                                    </div>
                                </div>
                                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                                    <button
                                        onClick={() => navigate(`/performance/goals?adoptKpiId=${k.id}`)}
                                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#2878C7] hover:underline cursor-pointer"
                                    >
                                        Adopt as Goal <ArrowUpRight className="w-3.5 h-3.5" />
                                    </button>
                                    {canManage && (
                                        <div className="flex items-center gap-2">
                                            <button
                                                onClick={() => openModal(k)}
                                                className="text-xs font-semibold text-[#17212F] hover:underline cursor-pointer"
                                            >
                                                Edit
                                            </button>
                                            <button
                                                onClick={() => handleArchive(k.id)}
                                                className="text-rose-600 hover:bg-rose-50 p-1 rounded cursor-pointer"
                                                title="Archive KPI"
                                            >
                                                <Archive className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </StateContainer>
            </div>

            {showModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
                    <form onSubmit={handleSave} className="bg-white rounded-xl border border-[#E2E8F0] w-full max-w-lg p-5 space-y-3">
                        <h3 className="text-base font-bold text-[#17212F]">
                            {editing ? "Edit KPI Metric" : "Add KPI Metric"}
                        </h3>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-semibold mb-1">Code *</label>
                                <input
                                    required
                                    value={form.code}
                                    onChange={(e) => setForm({ ...form, code: e.target.value })}
                                    placeholder="KPI-DEL-02"
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold mb-1">Category</label>
                                <input
                                    value={form.category}
                                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                />
                            </div>
                            <div className="col-span-2">
                                <label className="block text-xs font-semibold mb-1">KPI Name *</label>
                                <input
                                    required
                                    value={form.name}
                                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                />
                            </div>
                            <div className="col-span-2">
                                <label className="block text-xs font-semibold mb-1">Description</label>
                                <textarea
                                    rows={2}
                                    value={form.description}
                                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold mb-1">Unit Type</label>
                                <select
                                    value={form.unit_type}
                                    onChange={(e) => setForm({ ...form, unit_type: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                >
                                    <option value="PERCENT">Percent</option>
                                    <option value="COUNT">Count</option>
                                    <option value="CURRENCY">Currency</option>
                                    <option value="SCORE">Score</option>
                                    <option value="HOURS">Hours</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-semibold mb-1">Direction</label>
                                <select
                                    value={form.direction}
                                    onChange={(e) => setForm({ ...form, direction: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                >
                                    <option value="HIGHER_IS_BETTER">Higher Is Better</option>
                                    <option value="LOWER_IS_BETTER">Lower Is Better</option>
                                    <option value="TARGET_RANGE">Target Range</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-semibold mb-1">Default Target</label>
                                <input
                                    type="number"
                                    step="0.01"
                                    value={form.default_target}
                                    onChange={(e) => setForm({ ...form, default_target: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold mb-1">Data Source</label>
                                <select
                                    value={form.data_source}
                                    onChange={(e) => setForm({ ...form, data_source: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                >
                                    <option value="MANUAL">Manual Check-ins</option>
                                    <option value="TASKS">Tasks Module</option>
                                    <option value="TIMESHEETS">Timesheets Module</option>
                                    <option value="TICKETS">Tickets SLA Module</option>
                                </select>
                            </div>
                            <div className="col-span-2">
                                <label className="block text-xs font-semibold mb-1">Department (Optional)</label>
                                <select
                                    value={form.department_id}
                                    onChange={(e) => setForm({ ...form, department_id: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                >
                                    <option value="">Organization-Wide</option>
                                    {(meta?.departments || []).map((d) => (
                                        <option key={d.id} value={d.id}>{d.department_name}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="col-span-2">
                                <label className="block text-xs font-semibold mb-1">Calculation Formula</label>
                                <input
                                    value={form.calculation_formula}
                                    onChange={(e) => setForm({ ...form, calculation_formula: e.target.value })}
                                    placeholder="(Completed On-Time / Total) * 100"
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                />
                            </div>
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button
                                type="button"
                                onClick={() => setShowModal(false)}
                                className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#5B6573] cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                className="px-4 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                            >
                                Save KPI
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
