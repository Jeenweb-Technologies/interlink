import React, { useEffect, useState, useCallback } from "react";
import toast from "react-hot-toast";
import { getExpenseReportsSummary, getExpenseMetadata, exportFinanceExpenses } from "../../api/expenseApi";
import { ExpenseSubNav, formatMoney, exportRowsToXlsx } from "../../components/expenses/ExpenseBadges";

export default function ExpenseReportsPage() {
    const [loading, setLoading] = useState(true);
    const [meta, setMeta] = useState({ departments: [], categories: [], projects: [] });
    const [filters, setFilters] = useState({ date_from: "", date_to: "", department_id: "", category_id: "", project_id: "" });
    const [report, setReport] = useState(null);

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
        loadReport();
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

    return (
        <div className="w-full max-w-7xl mx-auto py-6 sm:py-8 px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                    <h1 className="text-2xl sm:text-3xl font-black text-slate-900">Expense Analytics &amp; Reports</h1>
                    <p className="text-sm text-slate-500 mt-1">
                        Analyze spend across categories, departments, projects, employees, policy breaches, and payout status.
                    </p>
                </div>

                <button
                    type="button"
                    onClick={handleDownloadXlsx}
                    className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer flex items-center gap-2 self-start"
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

                    {/* Project & Employee Tables */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs overflow-x-auto">
                            <h2 className="text-sm font-extrabold text-slate-900 mb-3">Project Expense Attribution</h2>
                            <table className="w-full text-left text-xs">
                                <thead className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                                    <tr>
                                        <th className="px-3 py-2">Project</th>
                                        <th className="px-3 py-2">Total</th>
                                        <th className="px-3 py-2">Billable</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {(report.byProject || []).map((p) => (
                                        <tr key={p.id}>
                                            <td className="px-3 py-2.5 font-semibold">{p.code} — {p.name}</td>
                                            <td className="px-3 py-2.5 font-bold">{formatMoney(p.total_amount, curr)}</td>
                                            <td className="px-3 py-2.5 text-emerald-700 font-bold">{formatMoney(p.billable_amount, curr)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs overflow-x-auto">
                            <h2 className="text-sm font-extrabold text-slate-900 mb-3">Top Claimants</h2>
                            <table className="w-full text-left text-xs">
                                <thead className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                                    <tr>
                                        <th className="px-3 py-2">Employee</th>
                                        <th className="px-3 py-2">Claims</th>
                                        <th className="px-3 py-2">Total Claimed</th>
                                        <th className="px-3 py-2">Paid</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {(report.byEmployee || []).map((e) => (
                                        <tr key={e.id}>
                                            <td className="px-3 py-2.5 font-semibold">{e.name}</td>
                                            <td className="px-3 py-2.5">{e.claim_count}</td>
                                            <td className="px-3 py-2.5 font-bold">{formatMoney(e.total_amount, curr)}</td>
                                            <td className="px-3 py-2.5 text-teal-700 font-bold">{formatMoney(e.paid_amount, curr)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
