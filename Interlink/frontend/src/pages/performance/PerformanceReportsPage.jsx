import { useEffect, useState, useCallback } from "react";
import toast from "react-hot-toast";
import {
    getPerformanceReportsSummary,
    exportPerformanceReport,
    getPerformanceMeta,
    listReviewCycles
} from "../../api/performanceApi";
import PerformanceSubNav from "../../components/performance/PerformanceSubNav";
import StateContainer from "../../components/performance/StateContainer";
import GoalProgressSlider from "../../components/performance/GoalProgressSlider";
import { Download, FileSpreadsheet, FileText } from "lucide-react";

export default function PerformanceReportsPage() {
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [report, setReport] = useState(null);
    const [meta, setMeta] = useState(null);
    const [cycles, setCycles] = useState([]);
    const [filters, setFilters] = useState({
        employeeId: "",
        managerId: "",
        departmentId: "",
        cycleId: ""
    });

    const loadAll = useCallback(async () => {
        setLoading(true);
        setError(null);
        setPermissionDenied(false);
        try {
            const cleanFilters = Object.fromEntries(
                Object.entries(filters).filter(([, v]) => v !== "")
            );
            const [repRes, metaRes, cycRes] = await Promise.all([
                getPerformanceReportsSummary(cleanFilters),
                getPerformanceMeta(),
                listReviewCycles()
            ]);
            if (repRes.data?.success) setReport(repRes.data.data);
            if (metaRes.data?.success) setMeta(metaRes.data.data);
            if (cycRes.data?.success) setCycles(cycRes.data.data || []);
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load performance reports.");
        } finally {
            setLoading(false);
        }
    }, [filters]);

    useEffect(() => {
        const timer = setTimeout(() => { loadAll(); }, 0);
        return () => clearTimeout(timer);
    }, [loadAll]);

    const handleExport = async (format) => {
        try {
            const cleanFilters = Object.fromEntries(
                Object.entries({ ...filters, format }).filter(([, v]) => v !== "")
            );
            const res = await exportPerformanceReport(cleanFilters);
            const blob = new Blob([res.data], {
                type: format === "pdf"
                    ? "application/pdf"
                    : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            });
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `performance-report.${format}`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            window.URL.revokeObjectURL(url);
            toast.success(`Exported ${format.toUpperCase()} report.`);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to export report.");
        }
    };

    const s = report?.summary || {};
    const hasFilter = Object.values(filters).some(Boolean);

    return (
        <div className="min-h-screen bg-[#F6F8FB] p-4 md:p-6">
            <div className="max-w-7xl mx-auto">
                <PerformanceSubNav screenId="PERF-04" />

                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <div>
                        <h1 className="text-xl font-bold text-[#17212F]">Performance Reports & Review History</h1>
                        <p className="text-xs text-[#5B6573] mt-0.5">
                            Slice appraisal completion, goal attainment, and competency gaps by employee, team, department, and cycle.
                        </p>
                    </div>
                    <div className="flex gap-2">
                        <button
                            onClick={() => handleExport("xlsx")}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E2E8F0] bg-white text-[#17212F] text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                        >
                            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" /> Export XLSX
                        </button>
                        <button
                            onClick={() => handleExport("pdf")}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold hover:bg-[#1e4678] cursor-pointer"
                        >
                            <FileText className="w-3.5 h-3.5" /> Export PDF
                        </button>
                    </div>
                </div>

                {/* Filter Bar */}
                <div className="bg-white border border-[#E2E8F0] rounded-xl p-3 mb-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <select
                        value={filters.cycleId}
                        onChange={(e) => setFilters({ ...filters, cycleId: e.target.value })}
                        className="px-3 py-2 border border-[#E2E8F0] rounded-lg text-xs bg-white"
                    >
                        <option value="">All Review Cycles</option>
                        {cycles.map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                    </select>
                    <select
                        value={filters.departmentId}
                        onChange={(e) => setFilters({ ...filters, departmentId: e.target.value })}
                        className="px-3 py-2 border border-[#E2E8F0] rounded-lg text-xs bg-white"
                    >
                        <option value="">All Departments</option>
                        {(meta?.departments || []).map((d) => (
                            <option key={d.id} value={d.id}>{d.department_name}</option>
                        ))}
                    </select>
                    <select
                        value={filters.managerId}
                        onChange={(e) => setFilters({ ...filters, managerId: e.target.value })}
                        className="px-3 py-2 border border-[#E2E8F0] rounded-lg text-xs bg-white"
                    >
                        <option value="">All Teams (Managers)</option>
                        {(meta?.users || []).map((u) => (
                            <option key={u.id} value={u.id}>{u.name}</option>
                        ))}
                    </select>
                    <select
                        value={filters.employeeId}
                        onChange={(e) => setFilters({ ...filters, employeeId: e.target.value })}
                        className="px-3 py-2 border border-[#E2E8F0] rounded-lg text-xs bg-white"
                    >
                        <option value="">All Employees</option>
                        {(meta?.users || []).map((u) => (
                            <option key={u.id} value={u.id}>{u.name}</option>
                        ))}
                    </select>
                </div>

                <StateContainer
                    loading={loading}
                    error={error}
                    permissionDenied={permissionDenied}
                    isEmpty={!hasFilter && (report?.employees?.length || 0) === 0 && (s.total_goals || 0) === 0}
                    isNoSearchResults={hasFilter && (report?.employees?.length || 0) === 0}
                    onRetry={loadAll}
                    onClearSearch={() => setFilters({ employeeId: "", managerId: "", departmentId: "", cycleId: "" })}
                    emptyTitle="No Performance Report Data Yet"
                    emptyDescription="Launch a review cycle or create employee goals to generate organization analytics."
                >
                    {/* Summary KPI Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                        <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
                            <div className="text-xs font-semibold text-[#5B6573]">Total Reviews</div>
                            <div className="text-2xl font-bold text-[#17212F] mt-1">{s.total_reviews ?? 0}</div>
                            <div className="text-[11px] text-emerald-600 font-semibold mt-1">
                                {s.released_reviews ?? 0} Released · {s.acknowledged_reviews ?? 0} Acknowledged
                            </div>
                        </div>
                        <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
                            <div className="text-xs font-semibold text-[#5B6573]">Avg Review Score</div>
                            <div className="text-2xl font-bold text-[#2878C7] mt-1">
                                {s.avg_review_score ?? "—"} <span className="text-xs text-[#5B6573]">/ 5.0</span>
                            </div>
                        </div>
                        <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
                            <div className="text-xs font-semibold text-[#5B6573]">Avg Goal Attainment</div>
                            <div className="text-2xl font-bold text-[#17212F] mt-1">{s.avg_goal_progress ?? 0}%</div>
                            <div className="text-[11px] text-[#5B6573] mt-1">{s.total_goals ?? 0} Active Goals</div>
                        </div>
                        <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
                            <div className="text-xs font-semibold text-[#5B6573]">Goals Needing Attention</div>
                            <div className="text-2xl font-bold text-amber-600 mt-1">{s.at_risk_goals ?? 0}</div>
                            <div className="text-[11px] text-[#5B6573] mt-1">Marked At Risk or Behind</div>
                        </div>
                    </div>

                    {/* Department & Competency Breakdown */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
                        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-3">
                            <h2 className="text-sm font-bold text-[#17212F]">Department Comparison</h2>
                            {(report?.departments || []).length === 0 ? (
                                <p className="text-xs text-[#5B6573]">No department records found.</p>
                            ) : (
                                report.departments.map((d) => (
                                    <div key={d.department_name} className="p-3 rounded-lg bg-[#F6F8FB] border border-[#E2E8F0] space-y-2">
                                        <div className="flex justify-between text-xs font-bold text-[#17212F]">
                                            <span>{d.department_name}</span>
                                            <span className="text-[#2878C7]">
                                                Avg Score: {d.avg_score ?? "—"} · {d.review_count} Review(s)
                                            </span>
                                        </div>
                                        <GoalProgressSlider value={d.avg_goal_progress} label="Avg Goal Attainment" />
                                    </div>
                                ))
                            )}
                        </div>

                        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-3">
                            <h2 className="text-sm font-bold text-[#17212F]">Competency Gap Overview</h2>
                            {(report?.competencyGaps || []).length === 0 ? (
                                <p className="text-xs text-[#5B6573]">No skills assessment data recorded yet.</p>
                            ) : (
                                report.competencyGaps.map((cg) => (
                                    <div key={cg.competency_name} className="p-3 rounded-lg border border-[#E2E8F0] flex items-center justify-between text-xs">
                                        <div>
                                            <div className="font-bold text-[#17212F]">{cg.competency_name}</div>
                                            <div className="text-[#5B6573]">{cg.category} · {cg.sample_count} profile(s)</div>
                                        </div>
                                        <div className="text-right">
                                            <div className="font-bold text-[#17212F]">{cg.avg_current} / {cg.avg_target}</div>
                                            <div className={`text-[11px] font-semibold ${cg.gap > 0 ? "text-amber-600" : "text-emerald-600"}`}>
                                                {cg.gap > 0 ? `Gap: -${cg.gap}` : "On Target"}
                                            </div>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>

                    {/* Employee Drilldown Table */}
                    <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-x-auto">
                        <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between">
                            <h2 className="text-sm font-bold text-[#17212F]">Employee Appraisal & Goal Drilldown</h2>
                            <span className="inline-flex items-center gap-1 text-[11px] text-[#5B6573]">
                                <Download className="w-3 h-3" /> Exportable above
                            </span>
                        </div>
                        <table className="w-full text-left border-collapse text-xs">
                            <thead className="bg-[#F6F8FB] border-b border-[#E2E8F0] text-[#5B6573]">
                                <tr>
                                    <th className="p-3 font-semibold">Employee</th>
                                    <th className="p-3 font-semibold">Department</th>
                                    <th className="p-3 font-semibold">Manager</th>
                                    <th className="p-3 font-semibold">Cycle</th>
                                    <th className="p-3 font-semibold">Review Status</th>
                                    <th className="p-3 font-semibold">Final Score</th>
                                    <th className="p-3 font-semibold">Goal Progress</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {(report?.employees || []).map((r) => (
                                    <tr key={r.id} className="hover:bg-slate-50/70">
                                        <td className="p-3 font-semibold text-[#17212F]">{r.employee_name}</td>
                                        <td className="p-3">{r.department_name || "—"}</td>
                                        <td className="p-3">{r.manager_name || "—"}</td>
                                        <td className="p-3">{r.cycle_name}</td>
                                        <td className="p-3">{r.status.replace(/_/g, " ")}</td>
                                        <td className="p-3 font-bold text-[#2878C7]">
                                            {r.calibrated_score ?? r.calculated_score ?? "—"}
                                        </td>
                                        <td className="p-3 font-semibold">{r.avg_goal_progress ?? 0}%</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </StateContainer>
            </div>
        </div>
    );
}
