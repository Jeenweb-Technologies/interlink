import { useEffect, useState, useCallback, useMemo } from "react";
import toast from "react-hot-toast";
import DataTable from "../../components/DataTable";
import { getExpenseReportsSummary, getExpenseMetadata, exportFinanceExpenses } from "../../api/expenseApi";
import { ExpenseSubNav, formatMoney, exportRowsToXlsx } from "../../components/expenses/ExpenseBadges";

export default function ExpenseReportsPage() {
    const [loading, setLoading] = useState(true);
    const [meta, setMeta] = useState({ departments: [], categories: [], projects: [] });
    const [filters, setFilters] = useState({ date_from: "", date_to: "", department_id: "", category_id: "", project_id: "" });
    const [report, setReport] = useState(null);
    const [activeTable, setActiveTable] = useState("projects");

    const loadReport = useCallback(async () => {
        setLoading(true);
        try {
            const [rRes, mRes] = await Promise.all([
                getExpenseReportsSummary(filters),
                getExpenseMetadata()
            ]);
            if (rRes.data?.success) setReport(rRes.data.data);
            if (mRes.data?.data) setMeta(mRes.data.data);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to load expense reports");
        } finally {
            setLoading(false);
        }
    }, [filters]);

    useEffect(() => {
        const timer = setTimeout(() => { loadReport(); }, 0);
        return () => clearTimeout(timer);
    }, [loadReport]);

    const handleDownloadXlsx = async () => {
        try {
            const res = await exportFinanceExpenses({ format: "XLSX", ...filters });
            const rows = res.data?.rows || [];
            if (!rows.length) return toast.error("No approved expense rows to export for these filters");
            exportRowsToXlsx(rows, `expense-report-${new Date().toISOString().slice(0, 10)}.xlsx`, "Expense Report");
            toast.success("Downloaded Excel expense report");
        } catch (err) {
            toast.error(err.response?.data?.message || "Export failed");
        }
    };

    const curr = report?.base_currency || "INR";
    const kpis = report?.kpis || {};

    const projectColumns = useMemo(() => [
        { key: "name", label: "Project", render: (p) => <span className="font-semibold">{p.code} — {p.name}</span> },
        { key: "total_amount", label: "Total", render: (p) => <span className="font-bold">{formatMoney(p.total_amount, curr)}</span> },
        { key: "billable_amount", label: "Billable", render: (p) => <span className="text-emerald-700 font-bold">{formatMoney(p.billable_amount, curr)}</span> }
    ], [curr]);

    const employeeColumns = useMemo(() => [
        { key: "name", label: "Employee", render: (e) => <span className="font-semibold">{e.name}</span> },
        { key: "claim_count", label: "Claims" },
        { key: "total_amount", label: "Total Claimed", render: (e) => <span className="font-bold">{formatMoney(e.total_amount, curr)}</span> },
        { key: "paid_amount", label: "Paid", render: (e) => <span className="text-teal-700 font-bold">{formatMoney(e.paid_amount, curr)}</span> }
    ], [curr]);

    return (
        <div className="w-full max-w-7xl mx-auto py-6 sm:py-8 px-4 sm:px-6 lg:px-8 bg-[#F6F8FB] min-h-full">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight">Expense Analytics &amp; Reports</h1>
                    <p className="text-xs sm:text-sm text-[#5B6573] mt-0.5">
                        Analyze spend across categories, departments, projects, employees, policy breaches, and payout status.
                    </p>
                </div>

                <button
                    type="button"
                    onClick={handleDownloadXlsx}
                    className="px-4 py-2 rounded-xl bg-[#17365D] hover:bg-[#102642] text-white text-xs font-semibold cursor-pointer flex items-center gap-2 self-start shadow-xs"
                >
                    <i className="fa-solid fa-file-excel text-emerald-400"></i>
                    <span>Export Filtered Excel</span>
                </button>
            </div>

            <ExpenseSubNav />

            {/* Filter Bar */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs mb-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                <input type="date" value={filters.date_from} onChange={(e) => setFilters({ ...filters, date_from: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300" />
                <input type="date" value={filters.date_to} onChange={(e) => setFilters({ ...filters, date_to: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300" />
                <select value={filters.department_id} onChange={(e) => setFilters({ ...filters, department_id: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 bg-white">
                    <option value="">All Departments</option>
                    {(meta.departments || []).map((d) => <option key={d.id} value={d.id}>{d.department_name}</option>)}
                </select>
                <select value={filters.category_id} onChange={(e) => setFilters({ ...filters, category_id: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 bg-white">
                    <option value="">All Categories</option>
                    {(meta.categories || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <select value={filters.project_id} onChange={(e) => setFilters({ ...filters, project_id: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 bg-white">
                    <option value="">All Projects</option>
                    {(meta.projects || []).map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
                </select>
            </div>

            {loading || !report ? (
                <div className="p-10 text-center text-sm text-slate-400">Loading expense analytics...</div>
            ) : (
                <div className="space-y-6">
                    {/* KPI Row */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
                            <span className="text-[11px] font-bold uppercase text-slate-400">Total Claimed</span>
                            <div className="text-xl font-black text-slate-900 mt-1">{formatMoney(kpis.total_claimed, curr)}</div>
                            <span className="text-xs text-slate-500">{kpis.total_claims || 0} claim(s)</span>
                        </div>
                        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
                            <span className="text-[11px] font-bold uppercase text-slate-400">Approved</span>
                            <div className="text-xl font-black text-emerald-700 mt-1">{formatMoney(kpis.total_approved, curr)}</div>
                            <span className="text-xs text-slate-500">Passed approval</span>
                        </div>
                        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
                            <span className="text-[11px] font-bold uppercase text-slate-400">Reimbursed (Paid)</span>
                            <div className="text-xl font-black text-teal-700 mt-1">{formatMoney(kpis.total_paid, curr)}</div>
                            <span className="text-xs text-slate-500">Settled payouts</span>
                        </div>
                        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
                            <span className="text-[11px] font-bold uppercase text-slate-400">Pending Payout</span>
                            <div className="text-xl font-black text-blue-700 mt-1">{formatMoney(kpis.pending_reimbursement, curr)}</div>
                            <span className="text-xs text-slate-500">Awaiting payment</span>
                        </div>
                        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
                            <span className="text-[11px] font-bold uppercase text-slate-400">Audit Alerts</span>
                            <div className="text-xl font-black text-rose-700 mt-1">
                                {(kpis.policy_flagged_claims || 0)} / {(kpis.duplicate_flagged_claims || 0)}
                            </div>
                            <span className="text-xs text-slate-500">Policy / Duplicate flags</span>
                        </div>
                    </div>

                    {/* Breakdowns */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
                            <h2 className="text-sm font-extrabold text-slate-900 mb-3">Spend by Category</h2>
                            <div className="space-y-2.5 text-xs">
                                {(report.byCategory || []).map((c) => {
                                    const max = Math.max(1, ...(report.byCategory || []).map((x) => Number(x.total_amount || 0)));
                                    const pct = Math.round((Number(c.total_amount || 0) / max) * 100);
                                    return (
                                        <div key={c.id || c.code}>
                                            <div className="flex justify-between font-semibold mb-1">
                                                <span>{c.name} <span className="text-slate-400 font-mono">({c.gl_account_code || c.code})</span></span>
                                                <span className="font-bold">{formatMoney(c.total_amount, curr)}</span>
                                            </div>
                                            <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                                                <div className="h-full bg-blue-600 rounded-full" style={{ width: `${pct}%` }} />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
                            <h2 className="text-sm font-extrabold text-slate-900 mb-3">Spend by Department</h2>
                            <div className="space-y-2.5 text-xs">
                                {(report.byDepartment || []).map((d) => {
                                    const max = Math.max(1, ...(report.byDepartment || []).map((x) => Number(x.total_amount || 0)));
                                    const pct = Math.round((Number(d.total_amount || 0) / max) * 100);
                                    return (
                                        <div key={d.id}>
                                            <div className="flex justify-between font-semibold mb-1">
                                                <span>{d.department_name} {d.cost_center_code ? `(${d.cost_center_code})` : ""}</span>
                                                <span className="font-bold">{formatMoney(d.total_amount, curr)}</span>
                                            </div>
                                            <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                                                <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${pct}%` }} />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    {/* Single DataTable with Dataset Switcher */}
                    <DataTable
                        key={activeTable}
                        title={activeTable === "projects" ? "Project Expense Attribution" : "Top Claimants"}
                        tableId={activeTable === "projects" ? "expense_reports_projects" : "expense_reports_claimants"}
                        columns={activeTable === "projects" ? projectColumns : employeeColumns}
                        data={activeTable === "projects" ? (report.byProject || []) : (report.byEmployee || [])}
                        searchPlaceholder={activeTable === "projects" ? "Search projects..." : "Search employees..."}
                        toggleActions={
                            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
                                <button
                                    type="button"
                                    onClick={() => setActiveTable("projects")}
                                    className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                                        activeTable === "projects" ? "bg-[#2878C7] text-white" : "text-slate-600 hover:text-slate-900"
                                    }`}
                                >
                                    By Project ({(report.byProject || []).length})
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setActiveTable("claimants")}
                                    className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                                        activeTable === "claimants" ? "bg-[#2878C7] text-white" : "text-slate-600 hover:text-slate-900"
                                    }`}
                                >
                                    Top Claimants ({(report.byEmployee || []).length})
                                </button>
                            </div>
                        }
                    />
                </div>
            )}
        </div>
    );
}
