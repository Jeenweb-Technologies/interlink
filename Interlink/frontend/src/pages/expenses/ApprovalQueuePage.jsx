import React, { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
    getApprovalQueue,
    approveExpenseClaim,
    rejectExpenseClaim,
    requestExpenseClarification
} from "../../api/expenseApi";
import { ClaimStatusBadge, ExpenseSubNav, formatMoney } from "../../components/expenses/ExpenseBadges";

export default function ApprovalQueuePage() {
    const navigate = useNavigate();
    const [view, setView] = useState("pending"); // pending | acted
    const [claims, setClaims] = useState([]);
    const [loading, setLoading] = useState(true);
    const [modalState, setModalState] = useState(null); // { claim, action: 'approve'|'reject'|'clarify' }
    const [comment, setComment] = useState("");
    const [submitting, setSubmitting] = useState(false);

    const loadQueue = useCallback(async () => {
        setLoading(true);
        try {
            const res = await getApprovalQueue({ view });
            if (res.data?.success) setClaims(res.data.claims || []);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to load approval queue");
        } finally {
            setLoading(false);
        }
    }, [view]);

    useEffect(() => {
        loadQueue();
    }, [loadQueue]);

    const handleConfirmAction = async (e) => {
        e.preventDefault();
        if (!modalState) return;
        const { claim, action } = modalState;
        if ((action === "reject" || action === "clarify") && !comment.trim()) {
            toast.error("Please provide a comment");
            return;
        }
        setSubmitting(true);
        try {
            if (action === "approve") {
                await approveExpenseClaim(claim.id, { comment: comment.trim() || null });
                toast.success(`${claim.claim_code} approved`);
            } else if (action === "reject") {
                await rejectExpenseClaim(claim.id, { comment: comment.trim() });
                toast.success(`${claim.claim_code} rejected`);
            } else if (action === "clarify") {
                await requestExpenseClarification(claim.id, { comment: comment.trim() });
                toast.success(`Clarification requested for ${claim.claim_code}`);
            }
            setModalState(null);
            setComment("");
            loadQueue();
        } catch (err) {
            toast.error(err.response?.data?.message || "Action failed");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="w-full max-w-7xl mx-auto py-6 sm:py-8 px-4 sm:px-6 lg:px-8 bg-[#F6F8FB] min-h-full">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight">Expense Approval Queue</h1>
                    <p className="text-xs sm:text-sm text-[#5B6573] mt-0.5">
                        Review employee expense claims routed to you — synced automatically with Central Approvals.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => navigate("/workflows/inbox?process_type=EXPENSE_CLAIM")}
                        className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-[#17365D] cursor-pointer"
                    >
                        Open in Central Approvals
                    </button>
                    <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl p-1">
                        <button
                            type="button"
                            onClick={() => setView("pending")}
                            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${view === "pending" ? "bg-slate-900 text-white" : "text-slate-600"}`}
                        >
                            Awaiting My Action
                        </button>
                        <button
                            type="button"
                            onClick={() => setView("acted")}
                            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${view === "acted" ? "bg-slate-900 text-white" : "text-slate-600"}`}
                        >
                            Recently Reviewed
                        </button>
                    </div>
                </div>
            </div>

            <ExpenseSubNav />

            <div className="bg-white border border-slate-200/80 rounded-2xl shadow-2xs overflow-hidden">
                {loading ? (
                    <div className="p-10 text-center text-sm text-slate-400">Loading approval queue...</div>
                ) : claims.length === 0 ? (
                    <div className="p-12 text-center">
                        <i className="fa-solid fa-stamp text-3xl text-slate-300 mb-2"></i>
                        <p className="text-sm font-bold text-slate-700">
                            {view === "pending" ? "No expense claims awaiting your approval" : "No previously reviewed claims"}
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="org-themed-thead bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                                <tr>
                                    <th className="px-4 py-3">Claim</th>
                                    <th className="px-4 py-3">Employee / Dept</th>
                                    <th className="px-4 py-3">Step</th>
                                    <th className="px-4 py-3">Total</th>
                                    <th className="px-4 py-3">Checks</th>
                                    <th className="px-4 py-3">Status</th>
                                    <th className="px-4 py-3 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {claims.map((c) => (
                                    <tr key={c.id} className="hover:bg-slate-50/70">
                                        <td className="px-4 py-3.5">
                                            <button
                                                type="button"
                                                onClick={() => navigate(`/expenses/${c.id}`)}
                                                className="font-mono font-bold text-[#0056cf] hover:underline cursor-pointer block"
                                            >
                                                {c.claim_code}
                                            </button>
                                            <span className="font-semibold text-slate-800 block mt-0.5">{c.title}</span>
                                            <span className="text-[11px] text-slate-400">
                                                {c.line_count || 0} line(s) &bull; {c.receipt_count || 0} receipt(s)
                                            </span>
                                        </td>
                                        <td className="px-4 py-3.5">
                                            <div className="font-bold text-slate-800">{c.claimant_name}</div>
                                            <div className="text-[11px] text-slate-500">{c.department_name || c.claimant_designation || "—"}</div>
                                        </td>
                                        <td className="px-4 py-3.5">
                                            <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-bold text-[10px]">
                                                Step {c.my_step_order}: {c.my_step_label || c.my_approver_type}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3.5 font-extrabold text-slate-900">
                                            {formatMoney(c.total_base_amount, c.base_currency)}
                                        </td>
                                        <td className="px-4 py-3.5">
                                            <div className="flex flex-wrap gap-1">
                                                {Boolean(c.has_duplicate_flags) && (
                                                    <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                                                        Duplicate
                                                    </span>
                                                )}
                                                {Boolean(c.has_policy_warnings) && (
                                                    <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                                                        Over Policy
                                                    </span>
                                                )}
                                                {!c.has_duplicate_flags && !c.has_policy_warnings && (
                                                    <span className="text-emerald-600 font-semibold">Within Policy</span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-4 py-3.5">
                                            <ClaimStatusBadge status={c.status} />
                                        </td>
                                        <td className="px-4 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                                            <button
                                                type="button"
                                                onClick={() => navigate(`/expenses/${c.id}`)}
                                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                                            >
                                                Inspect Receipts
                                            </button>
                                            {view === "pending" && (
                                                <>
                                                    <button
                                                        type="button"
                                                        onClick={() => { setModalState({ claim: c, action: "approve" }); setComment(""); }}
                                                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                                                    >
                                                        Approve
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => { setModalState({ claim: c, action: "clarify" }); setComment(""); }}
                                                        className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold cursor-pointer"
                                                    >
                                                        Clarify
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => { setModalState({ claim: c, action: "reject" }); setComment(""); }}
                                                        className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
                                                    >
                                                        Reject
                                                    </button>
                                                </>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {modalState && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
                    <form onSubmit={handleConfirmAction} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
                        <h3 className="text-base font-extrabold text-slate-900 capitalize">
                            {modalState.action === "clarify" ? "Request Clarification" : `${modalState.action} Expense Claim`} — {modalState.claim.claim_code}
                        </h3>
                        <p className="text-xs text-slate-500">
                            {modalState.claim.claimant_name} &bull; {formatMoney(modalState.claim.total_base_amount, modalState.claim.base_currency)}
                        </p>
                        <textarea
                            rows={3}
                            required={modalState.action !== "approve"}
                            value={comment}
                            onChange={(e) => setComment(e.target.value)}
                            placeholder={modalState.action === "approve" ? "Optional approval comment..." : "Enter comment / reason (required)..."}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setModalState(null)} className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer">Cancel</button>
                            <button
                                type="submit"
                                disabled={submitting}
                                className={`px-5 py-2 rounded-xl text-white text-xs font-bold cursor-pointer ${
                                    modalState.action === "approve" ? "bg-emerald-600" : modalState.action === "clarify" ? "bg-amber-600" : "bg-rose-600"
                                }`}
                            >
                                Confirm
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
