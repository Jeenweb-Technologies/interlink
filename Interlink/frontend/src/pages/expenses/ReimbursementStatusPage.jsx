import React, { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
    getReimbursements,
    createReimbursementBatch,
    markReimbursementPaid,
    markBatchPaid
} from "../../api/expenseApi";
import {
    ClaimStatusBadge,
    ReimbursementStatusBadge,
    ExpenseSubNav,
    formatMoney
} from "../../components/expenses/ExpenseBadges";

export default function ReimbursementStatusPage() {
    const navigate = useNavigate();
    const [claims, setClaims] = useState([]);
    const [batches, setBatches] = useState([]);
    const [canManage, setCanManage] = useState(false);
    const [loading, setLoading] = useState(true);
    const [selectedIds, setSelectedIds] = useState([]);

    const [payModal, setPayModal] = useState(null); // { mode: 'claim'|'batch', item }
    const [payMethod, setPayMethod] = useState("BANK_TRANSFER");
    const [payRef, setPayRef] = useState("");
    const [batchModalOpen, setBatchModalOpen] = useState(false);
    const [batchNotes, setBatchNotes] = useState("");

    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            const res = await getReimbursements();
            if (res.data?.success) {
                setClaims(res.data.claims || []);
                setBatches(res.data.batches || []);
                setCanManage(Boolean(res.data.canManagePayouts));
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to load reimbursements");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const toggleSelect = (id) => {
        setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    };

    const handleCreateBatch = async (e) => {
        e.preventDefault();
        try {
            const res = await createReimbursementBatch({
                claim_ids: selectedIds,
                payment_method: payMethod,
                notes: batchNotes
            });
            if (res.data?.success) {
                toast.success(res.data.message);
                setBatchModalOpen(false);
                setSelectedIds([]);
                setBatchNotes("");
                loadData();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create payout batch");
        }
    };

    const handleMarkPaid = async (e) => {
        e.preventDefault();
        if (!payRef.trim()) return toast.error("Payment reference is required");
        try {
            if (payModal.mode === "batch") {
                await markBatchPaid(payModal.item.id, { payment_reference: payRef.trim() });
                toast.success(`Batch ${payModal.item.batch_code} marked as paid`);
            } else {
                await markReimbursementPaid(payModal.item.id, { payment_method: payMethod, payment_reference: payRef.trim() });
                toast.success(`${payModal.item.claim_code} marked as reimbursed`);
            }
            setPayModal(null);
            setPayRef("");
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to mark as paid");
        }
    };

    return (
        <div className="w-full max-w-7xl mx-auto py-6 sm:py-8 px-4 sm:px-6 lg:px-8 bg-[#F6F8FB] min-h-full">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight">Reimbursement Status &amp; Payouts</h1>
                    <p className="text-xs sm:text-sm text-[#5B6573] mt-0.5">
                        Track reimbursement status, payout batches, and settlement payment references.
                    </p>
                </div>

                {canManage && selectedIds.length > 0 && (
                    <button
                        type="button"
                        onClick={() => setBatchModalOpen(true)}
                        className="px-4 py-2.5 rounded-xl bg-[#0056cf] text-white text-xs font-bold cursor-pointer shadow-sm"
                    >
                        Create Payout Batch ({selectedIds.length} selected)
                    </button>
                )}
            </div>

            <ExpenseSubNav />

            {/* Payout Batches (Finance) */}
            {canManage && batches.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs mb-6">
                    <h2 className="text-sm font-extrabold text-slate-900 mb-3">Reimbursement Batches</h2>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {batches.map((b) => (
                            <div key={b.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                                <div className="flex items-center justify-between">
                                    <span className="font-mono font-bold text-slate-900">{b.batch_code}</span>
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                        b.status === "PAID" ? "bg-emerald-100 text-emerald-800" : "bg-cyan-100 text-cyan-800"
                                    }`}>
                                        {b.status}
                                    </span>
                                </div>
                                <div className="text-base font-black text-slate-900">{formatMoney(b.total_amount, b.currency)}</div>
                                <div className="text-slate-500">{b.claim_count} claim(s) &bull; {b.payment_method}</div>
                                {b.payment_reference && <div className="font-mono text-[11px] text-emerald-700">Ref: {b.payment_reference}</div>}
                                {b.status !== "PAID" && (
                                    <button
                                        type="button"
                                        onClick={() => { setPayModal({ mode: "batch", item: b }); setPayRef(""); }}
                                        className="w-full mt-1 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                                    >
                                        Mark Batch Paid
                                    </button>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Claims Payout Table */}
            <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden">
                {loading ? (
                    <div className="p-10 text-center text-sm text-slate-400">Loading reimbursements...</div>
                ) : claims.length === 0 ? (
                    <div className="p-12 text-center text-sm text-slate-500">No approved or paid reimbursement records yet.</div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="org-themed-thead bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                                <tr>
                                    {canManage && <th className="px-4 py-3">Select</th>}
                                    <th className="px-4 py-3">Claim</th>
                                    <th className="px-4 py-3">Employee</th>
                                    <th className="px-4 py-3">Approved Amount</th>
                                    <th className="px-4 py-3">Workflow</th>
                                    <th className="px-4 py-3">Reimbursement</th>
                                    <th className="px-4 py-3">Payment Reference</th>
                                    <th className="px-4 py-3 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {claims.map((c) => {
                                    const canBatch = canManage && c.status === "APPROVED" && ["UNPAID", "FAILED"].includes(c.reimbursement_status);
                                    return (
                                        <tr key={c.id} className="hover:bg-slate-50/70">
                                            {canManage && (
                                                <td className="px-4 py-3.5">
                                                    {canBatch && (
                                                        <input
                                                            type="checkbox"
                                                            checked={selectedIds.includes(c.id)}
                                                            onChange={() => toggleSelect(c.id)}
                                                            className="w-4 h-4 rounded"
                                                        />
                                                    )}
                                                </td>
                                            )}
                                            <td className="px-4 py-3.5">
                                                <button type="button" onClick={() => navigate(`/expenses/${c.id}`)} className="font-mono font-bold text-[#0056cf] hover:underline cursor-pointer block">
                                                    {c.claim_code}
                                                </button>
                                                <span className="font-semibold text-slate-800">{c.title}</span>
                                                {c.batch_code && <span className="block text-[10px] font-mono text-slate-400">Batch: {c.batch_code}</span>}
                                            </td>
                                            <td className="px-4 py-3.5">
                                                <div className="font-bold text-slate-800">{c.claimant_name}</div>
                                                <div className="text-[11px] text-slate-500">{c.department_name || "—"}</div>
                                            </td>
                                            <td className="px-4 py-3.5 font-extrabold text-slate-900">
                                                {formatMoney(c.approved_base_amount || c.total_base_amount, c.base_currency)}
                                            </td>
                                            <td className="px-4 py-3.5"><ClaimStatusBadge status={c.status} /></td>
                                            <td className="px-4 py-3.5"><ReimbursementStatusBadge status={c.reimbursement_status} /></td>
                                            <td className="px-4 py-3.5">
                                                {c.payment_reference ? (
                                                    <div>
                                                        <span className="font-mono font-bold text-emerald-700">{c.payment_reference}</span>
                                                        <span className="block text-[10px] text-slate-400">
                                                            {c.payment_method} &bull; {c.paid_at ? new Date(c.paid_at).toLocaleDateString() : ""}
                                                        </span>
                                                    </div>
                                                ) : (
                                                    <span className="text-slate-400">—</span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3.5 text-right whitespace-nowrap space-x-1.5">
                                                <button type="button" onClick={() => navigate(`/expenses/${c.id}`)} className="px-2.5 py-1.5 rounded-lg border border-slate-200 font-semibold cursor-pointer">
                                                    View
                                                </button>
                                                {canManage && c.reimbursement_status !== "PAID" && (
                                                    <button
                                                        type="button"
                                                        onClick={() => { setPayModal({ mode: "claim", item: c }); setPayRef(""); }}
                                                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                                                    >
                                                        Mark Paid
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {batchModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
                    <form onSubmit={handleCreateBatch} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
                        <h3 className="text-base font-extrabold text-slate-900">Create Reimbursement Batch ({selectedIds.length} claims)</h3>
                        <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white">
                            <option value="BANK_TRANSFER">Bank Transfer / ACH / NEFT</option>
                            <option value="PAYROLL">Payroll Cycle</option>
                            <option value="CHECK">Check</option>
                            <option value="CORPORATE_CARD">Corporate Card Settlement</option>
                            <option value="CASH">Petty Cash</option>
                        </select>
                        <textarea rows={2} value={batchNotes} onChange={(e) => setBatchNotes(e.target.value)} placeholder="Batch remarks..." className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setBatchModalOpen(false)} className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer">Cancel</button>
                            <button type="submit" className="px-5 py-2 rounded-xl bg-[#0056cf] text-white text-xs font-bold cursor-pointer">Create Batch</button>
                        </div>
                    </form>
                </div>
            )}

            {payModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
                    <form onSubmit={handleMarkPaid} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
                        <h3 className="text-base font-extrabold text-slate-900">
                            Record Payment Reference — {payModal.mode === "batch" ? payModal.item.batch_code : payModal.item.claim_code}
                        </h3>
                        {payModal.mode === "claim" && (
                            <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white">
                                <option value="BANK_TRANSFER">Bank Transfer / ACH / NEFT</option>
                                <option value="PAYROLL">Payroll Cycle</option>
                                <option value="CHECK">Check</option>
                                <option value="CORPORATE_CARD">Corporate Card</option>
                                <option value="CASH">Cash</option>
                            </select>
                        )}
                        <input
                            type="text"
                            required
                            value={payRef}
                            onChange={(e) => setPayRef(e.target.value)}
                            placeholder="UTR / Wire Ref / Payroll Run ID"
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                        />
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setPayModal(null)} className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer">Cancel</button>
                            <button type="submit" className="px-5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer">Confirm Paid</button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
