import React, { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
    getFinanceQueue,
    financeVerifyClaim,
    rejectExpenseClaim,
    requestExpenseClarification,
    exportFinanceExpenses
} from "../../api/expenseApi";
import {
    ClaimStatusBadge,
    ReimbursementStatusBadge,
    ExpenseSubNav,
    formatMoney,
    exportRowsToXlsx
} from "../../components/expenses/ExpenseBadges";

export default function FinanceReviewPage() {
    const navigate = useNavigate();
    const [statusFilter, setStatusFilter] = useState("FINANCE_REVIEW");
    const [claims, setClaims] = useState([]);
    const [exportsHistory, setExportsHistory] = useState([]);
    const [loading, setLoading] = useState(true);

    const [reviewModal, setReviewModal] = useState(null);
    const [comment, setComment] = useState("");
    const [approvedAmount, setApprovedAmount] = useState("");
    const [overrideDuplicate, setOverrideDuplicate] = useState(false);
    const [busy, setBusy] = useState(false);

    const loadQueue = useCallback(async () => {
        setLoading(true);
        try {
            const res = await getFinanceQueue({ status: statusFilter });
            if (res.data?.success) {
                setClaims(res.data.claims || []);
                setExportsHistory(res.data.exports || []);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to load finance review queue");
        } finally {
            setLoading(false);
        }
    }, [statusFilter]);

    useEffect(() => {
        loadQueue();
    }, [loadQueue]);

    const handleExport = async (format) => {
        try {
            if (format === "XLSX") {
                const res = await exportFinanceExpenses({ format: "XLSX" });
                const rows = res.data?.rows || [];
                if (rows.length === 0) return toast.error("No approved/finance records to export");
                exportRowsToXlsx(rows, `interlink-expenses-${new Date().toISOString().slice(0, 10)}.xlsx`, "Expense Accounting");
                toast.success(`Exported ${rows.length} line(s) to Excel`);
            } else {
                const res = await exportFinanceExpenses({ format });
                const blob = new Blob([res.data], { type: "text/csv;charset=utf-8;" });
                const url = window.URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `interlink-expenses-${format.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
                a.click();
                window.URL.revokeObjectURL(url);
                toast.success(`Downloaded ${format} export`);
            }
            loadQueue();
        } catch (err) {
            toast.error(err.response?.data?.message || "Export failed");
        }
    };

    const handleFinanceAction = async (actionType) => {
        if (!reviewModal) return;
        if ((actionType === "reject" || actionType === "clarify") && !comment.trim()) {
            toast.error("Comment is required for rejection or clarification.");
            return;
        }
        setBusy(true);
        try {
            if (actionType === "approve") {
                await financeVerifyClaim(reviewModal.id, {
                    comment: comment.trim() || null,
                    approved_base_amount: approvedAmount !== "" ? Number(approvedAmount) : null,
                    override_duplicate: overrideDuplicate,
                    override_reason: overrideDuplicate ? (comment.trim() || "Finance verified") : null
                });
                toast.success("Claim verified & approved for reimbursement");
            } else if (actionType === "clarify") {
                await requestExpenseClarification(reviewModal.id, { comment: comment.trim() });
                toast.success("Returned to claimant for clarification");
            } else if (actionType === "reject") {
                await rejectExpenseClaim(reviewModal.id, { comment: comment.trim() });
                toast.success("Claim rejected by Finance");
            }
            setReviewModal(null);
            setComment("");
            setApprovedAmount("");
            setOverrideDuplicate(false);
            loadQueue();
        } catch (err) {
            toast.error(err.response?.data?.message || "Finance action failed");
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="w-full max-w-7xl mx-auto py-6 sm:py-8 px-4 sm:px-6 lg:px-8 bg-[#F6F8FB] min-h-full">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight">Finance Review &amp; Accounting Export</h1>
                    <p className="text-xs sm:text-sm text-[#5B6573] mt-0.5">
                        Audit receipts, resolve duplicate warnings, approve claims for payout, and export GL accounting journals.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => handleExport("CSV")}
                        className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer flex items-center gap-1.5"
                    >
                        <i className="fa-solid fa-file-csv text-emerald-600"></i>
                        <span>Export CSV</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => handleExport("XLSX")}
                        className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer flex items-center gap-1.5"
                    >
                        <i className="fa-solid fa-file-excel text-emerald-700"></i>
                        <span>Export Excel (.xlsx)</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => handleExport("ERP_JOURNAL_CSV")}
                        className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer flex items-center gap-1.5"
                    >
                        <i className="fa-solid fa-file-invoice-dollar"></i>
                        <span>ERP Journal CSV</span>
                    </button>
                </div>
            </div>

            <ExpenseSubNav />

            <div className="flex flex-wrap gap-1.5 mb-5">
                {[
                    { key: "FINANCE_REVIEW", label: "Pending Finance Audit" },
                    { key: "APPROVED", label: "Approved (Ready for Payout)" },
                    { key: "PAID", label: "Reimbursed / Paid" },
                    { key: "ALL", label: "All Finance Records" }
                ].map((t) => (
                    <button
                        key={t.key}
                        type="button"
                        onClick={() => setStatusFilter(t.key)}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                            statusFilter === t.key ? "bg-[#0056cf] text-white" : "bg-white border border-slate-200 text-slate-600"
                        }`}
                    >
                        {t.label}
                    </button>
                ))}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden mb-6">
                {loading ? (
                    <div className="p-10 text-center text-sm text-slate-400">Loading finance review queue...</div>
                ) : claims.length === 0 ? (
                    <div className="p-12 text-center text-sm text-slate-500">No claims in this finance view.</div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="org-themed-thead bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                                <tr>
                                    <th className="px-4 py-3">Claim</th>
                                    <th className="px-4 py-3">Employee / Cost Center</th>
                                    <th className="px-4 py-3">Amount</th>
                                    <th className="px-4 py-3">Audit Flags</th>
                                    <th className="px-4 py-3">Status</th>
                                    <th className="px-4 py-3">Payout</th>
                                    <th className="px-4 py-3 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {claims.map((c) => (
                                    <tr key={c.id} className="hover:bg-slate-50/70">
                                        <td className="px-4 py-3.5">
                                            <button type="button" onClick={() => navigate(`/expenses/${c.id}`)} className="font-mono font-bold text-[#0056cf] hover:underline cursor-pointer block">
                                                {c.claim_code}
                                            </button>
                                            <span className="font-semibold text-slate-800">{c.title}</span>
                                        </td>
                                        <td className="px-4 py-3.5">
                                            <div className="font-bold text-slate-800">{c.claimant_name}</div>
                                            <div className="text-[11px] text-slate-500">
                                                {c.department_name || "—"} {c.cost_center_code ? `(${c.cost_center_code})` : ""}
                                            </div>
                                        </td>
                                        <td className="px-4 py-3.5 font-extrabold text-slate-900">
                                            {formatMoney(c.total_base_amount, c.base_currency)}
                                        </td>
                                        <td className="px-4 py-3.5">
                                            <div className="flex flex-wrap gap-1">
                                                {Boolean(c.has_duplicate_flags) && (
                                                    <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                                                        Duplicate Alert
                                                    </span>
                                                )}
                                                {Boolean(c.has_policy_warnings) && (
                                                    <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                                                        Policy Warning
                                                    </span>
                                                )}
                                                {!c.has_duplicate_flags && !c.has_policy_warnings && (
                                                    <span className="text-emerald-600 font-semibold">Verified</span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-4 py-3.5"><ClaimStatusBadge status={c.status} /></td>
                                        <td className="px-4 py-3.5"><ReimbursementStatusBadge status={c.reimbursement_status} /></td>
                                        <td className="px-4 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                                            <button type="button" onClick={() => navigate(`/expenses/${c.id}`)} className="px-2.5 py-1.5 rounded-lg border border-slate-200 font-semibold cursor-pointer">
                                                Receipts
                                            </button>
                                            {c.status === "FINANCE_REVIEW" && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setReviewModal(c);
                                                        setApprovedAmount(String(c.total_base_amount || ""));
                                                        setOverrideDuplicate(false);
                                                        setComment("");
                                                    }}
                                                    className="px-3 py-1.5 rounded-lg bg-[#0056cf] hover:bg-[#0044a8] text-white font-bold cursor-pointer"
                                                >
                                                    Audit &amp; Decide
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Export History */}
            {exportsHistory.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
                    <h3 className="text-sm font-extrabold text-slate-900 mb-3">Recent Accounting Exports</h3>
                    <div className="divide-y divide-slate-100 text-xs">
                        {exportsHistory.map((ex) => (
                            <div key={ex.id} className="py-2 flex items-center justify-between">
                                <div>
                                    <span className="px-2 py-0.5 rounded bg-slate-100 font-mono font-bold text-slate-700 mr-2">{ex.export_format}</span>
                                    <span className="font-semibold text-slate-800">{ex.record_count} line(s)</span>
                                    <span className="text-slate-500 ml-2">&bull; By {ex.exported_by_name || "Finance"}</span>
                                </div>
                                <span className="text-slate-400">{new Date(ex.created_at).toLocaleString()}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Finance Decision Modal */}
            {reviewModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
                        <h3 className="text-base font-extrabold text-slate-900">
                            Finance Audit — {reviewModal.claim_code}
                        </h3>
                        <p className="text-xs text-slate-500">
                            {reviewModal.claimant_name} &bull; Claimed {formatMoney(reviewModal.total_base_amount, reviewModal.base_currency)}
                        </p>

                        <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">
                                Approved Payout Amount ({reviewModal.base_currency})
                            </label>
                            <input
                                type="number"
                                step="0.01"
                                value={approvedAmount}
                                onChange={(e) => setApprovedAmount(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold"
                            />
                        </div>

                        {Boolean(reviewModal.has_duplicate_flags) && (
                            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 font-bold cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={overrideDuplicate}
                                    onChange={(e) => setOverrideDuplicate(e.target.checked)}
                                    className="mt-0.5"
                                />
                                <span>I inspected the flagged duplicate receipt(s) and confirm overriding the duplicate alert.</span>
                            </label>
                        )}

                        <textarea
                            rows={3}
                            value={comment}
                            onChange={(e) => setComment(e.target.value)}
                            placeholder="Audit notes, adjustment reason, or clarification question..."
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                        />

                        <div className="flex flex-wrap justify-between gap-2 pt-2">
                            <button type="button" onClick={() => setReviewModal(null)} className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer">
                                Cancel
                            </button>
                            <div className="flex flex-wrap gap-2">
                                <button type="button" disabled={busy} onClick={() => handleFinanceAction("reject")} className="px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer">
                                    Reject
                                </button>
                                <button type="button" disabled={busy} onClick={() => handleFinanceAction("clarify")} className="px-3.5 py-2 rounded-xl bg-amber-500 text-white text-xs font-bold cursor-pointer">
                                    Clarify
                                </button>
                                <button type="button" disabled={busy} onClick={() => handleFinanceAction("approve")} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer">
                                    Approve for Payout
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
