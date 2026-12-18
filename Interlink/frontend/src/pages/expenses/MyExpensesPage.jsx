import React, { useEffect, useState, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
    listExpenseClaims,
    getMyAllowances,
    submitExpenseClaim,
    cancelExpenseClaim
} from "../../api/expenseApi";
import {
    ClaimStatusBadge,
    ReimbursementStatusBadge,
    ExpenseSubNav,
    formatMoney
} from "../../components/expenses/ExpenseBadges";
import { usePermission } from "../../context/PermissionContext";

const STATUS_TABS = [
    { key: "ALL", label: "All Claims" },
    { key: "DRAFT", label: "Drafts" },
    { key: "IN_REVIEW", label: "In Review" },
    { key: "CLARIFICATION_REQUESTED", label: "Clarification Needed" },
    { key: "FINANCE_REVIEW", label: "Finance Review" },
    { key: "APPROVED", label: "Approved" },
    { key: "PAID", label: "Paid" },
    { key: "REJECTED", label: "Rejected" }
];

export default function MyExpensesPage() {
    const navigate = useNavigate();
    const { hasPermission, isAdmin } = usePermission();
    const canWrite = isAdmin || hasPermission("expenses", "write");

    const [claims, setClaims] = useState([]);
    const [allowances, setAllowances] = useState(null);
    const [loading, setLoading] = useState(true);
    const [activeStatus, setActiveStatus] = useState("ALL");
    const [search, setSearch] = useState("");
    const [actingId, setActingId] = useState(null);

    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            const [claimsRes, allowRes] = await Promise.all([
                listExpenseClaims({ scope: "mine" }),
                getMyAllowances()
            ]);
            if (claimsRes.data?.success) setClaims(claimsRes.data.claims || []);
            if (allowRes.data?.success) setAllowances(allowRes.data.data || null);
        } catch (err) {
            console.error("Failed to load expenses:", err);
            toast.error(err.response?.data?.message || "Failed to load expenses.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const filteredClaims = useMemo(() => {
        return claims.filter((c) => {
            if (activeStatus !== "ALL" && c.status !== activeStatus) return false;
            if (search.trim()) {
                const q = search.trim().toLowerCase();
                return (
                    (c.claim_code || "").toLowerCase().includes(q) ||
                    (c.title || "").toLowerCase().includes(q) ||
                    (c.payment_reference || "").toLowerCase().includes(q)
                );
            }
            return true;
        });
    }, [claims, activeStatus, search]);

    const summary = useMemo(() => {
        const baseCurr = allowances?.base_currency || "INR";
        const pendingTotal = claims
            .filter((c) => ["SUBMITTED", "IN_REVIEW", "FINANCE_REVIEW", "CLARIFICATION_REQUESTED"].includes(c.status))
            .reduce((s, c) => s + Number(c.total_base_amount || 0), 0);
        const approvedUnpaid = claims
            .filter((c) => ["APPROVED", "REIMBURSEMENT_PROCESSING"].includes(c.status))
            .reduce((s, c) => s + Number(c.approved_base_amount || c.total_base_amount || 0), 0);
        const paidTotal = claims
            .filter((c) => c.status === "PAID")
            .reduce((s, c) => s + Number(c.approved_base_amount || c.total_base_amount || 0), 0);
        const clarCount = claims.filter((c) => c.status === "CLARIFICATION_REQUESTED").length;
        return { baseCurr, pendingTotal, approvedUnpaid, paidTotal, clarCount };
    }, [claims, allowances]);

    const handleQuickSubmit = async (claimId) => {
        setActingId(claimId);
        try {
            const res = await submitExpenseClaim(claimId);
            if (res.data?.success) {
                toast.success("Claim submitted for approval");
                loadData();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to submit claim");
        } finally {
            setActingId(null);
        }
    };

    const handleCancel = async (claimId, code) => {
        if (!window.confirm(`Cancel expense claim ${code}?`)) return;
        setActingId(claimId);
        try {
            const res = await cancelExpenseClaim(claimId);
            if (res.data?.success) {
                toast.success("Expense claim cancelled");
                loadData();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to cancel claim");
        } finally {
            setActingId(null);
        }
    };

    return (
        <div className="w-full max-w-7xl mx-auto py-6 sm:py-8 px-4 sm:px-6 lg:px-8 bg-[#F6F8FB] min-h-full">
            {/* Page Toolbar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 text-[#2878C7] flex items-center justify-center text-base shadow-2xs shrink-0">
                        <i className="fa-solid fa-receipt"></i>
                    </div>
                    <div>
                        <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight">
                            Expenses &amp; Reimbursements
                        </h1>
                        <p className="text-xs sm:text-sm text-[#5B6573] mt-0.5">
                            Submit claims, track approvals, and monitor allowance balances.
                        </p>
                    </div>
                </div>

                {canWrite && (
                    <button
                        type="button"
                        onClick={() => navigate("/expenses/new")}
                        className="px-4 py-2 rounded-xl bg-[#17365D] hover:bg-[#102642] text-white text-xs sm:text-sm font-semibold shadow-xs transition-all cursor-pointer flex items-center gap-2 self-start sm:self-auto"
                    >
                        <i className="fa-solid fa-plus"></i>
                        <span>New Expense Claim</span>
                    </button>
                )}
            </div>

            <ExpenseSubNav />

            {/* Clarification Alert Banner */}
            {summary.clarCount > 0 && (
                <div className="mb-6 p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                            <i className="fa-solid fa-circle-question"></i>
                        </div>
                        <div>
                            <p className="text-xs font-bold text-amber-900">
                                {summary.clarCount} claim{summary.clarCount > 1 ? "s require" : " requires"} your clarification
                            </p>
                            <p className="text-xs text-amber-700">
                                Review reviewer questions, attach updated receipts if needed, and resubmit.
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => setActiveStatus("CLARIFICATION_REQUESTED")}
                        className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer self-start sm:self-auto"
                    >
                        Filter Clarification Needed
                    </button>
                </div>
            )}

            {/* KPI Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">In Review / Pending</span>
                    <div className="text-2xl font-black text-slate-900 mt-1">{formatMoney(summary.pendingTotal, summary.baseCurr)}</div>
                    <span className="text-xs text-indigo-600 font-semibold mt-1 block">Awaiting manager or finance approval</span>
                </div>
                <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Approved (Unpaid)</span>
                    <div className="text-2xl font-black text-emerald-700 mt-1">{formatMoney(summary.approvedUnpaid, summary.baseCurr)}</div>
                    <span className="text-xs text-slate-500 font-medium mt-1 block">Queued for reimbursement payout</span>
                </div>
                <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Reimbursed (Paid)</span>
                    <div className="text-2xl font-black text-teal-700 mt-1">{formatMoney(summary.paidTotal, summary.baseCurr)}</div>
                    <span className="text-xs text-slate-500 font-medium mt-1 block">Settled to bank / payroll</span>
                </div>
                <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Mileage &amp; Per-Diem</span>
                    <div className="flex flex-wrap gap-1.5 mt-2">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                            allowances?.allow_mileage ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-500 border-slate-200"
                        }`}>
                            Mileage: {allowances?.allow_mileage ? `${allowances.mileage_rate_per_unit}/${allowances.mileage_unit}` : "Not Approved"}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                            allowances?.allow_per_diem ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-500 border-slate-200"
                        }`}>
                            Per-Diem: {allowances?.allow_per_diem ? `${allowances.per_diem_daily_rate}/day` : "Not Approved"}
                        </span>
                    </div>
                </div>
            </div>

            {/* Eligible Allowance Balances */}
            {allowances?.policies?.length > 0 && (
                <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-2xs mb-6">
                    <div className="flex items-center justify-between mb-3">
                        <h2 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                            <i className="fa-solid fa-shield-check text-blue-600"></i>
                            <span>Your Active Allowance Limits &amp; Balances</span>
                        </h2>
                        <span className="text-xs text-slate-400">Base currency: {allowances.base_currency}</span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                        {allowances.policies.map((pol) => {
                            const pct = pol.limit_amount > 0 ? Math.min(100, Math.round((pol.utilized_amount / pol.limit_amount) * 100)) : 0;
                            return (
                                <div key={pol.id} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-bold text-slate-800 truncate">{pol.name}</span>
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                                            {pol.period_type}
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-slate-500 mt-0.5">
                                        {pol.category_name} &bull; Eligibility: {pol.matched_by}
                                    </p>
                                    <div className="mt-2.5 h-2 rounded-full bg-slate-200 overflow-hidden">
                                        <div
                                            className={`h-full rounded-full ${pct >= 90 ? "bg-rose-500" : pct >= 70 ? "bg-amber-500" : "bg-blue-600"}`}
                                            style={{ width: `${pct}%` }}
                                        />
                                    </div>
                                    <div className="mt-1.5 flex items-center justify-between text-[11px] font-semibold">
                                        <span className="text-slate-600">Used: {formatMoney(pol.utilized_amount, pol.currency)}</span>
                                        <span className="text-emerald-700">Left: {formatMoney(pol.remaining_amount, pol.currency)}</span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Claims Table Card */}
            <div className="bg-white border border-slate-200/80 rounded-2xl shadow-2xs overflow-hidden">
                <div className="p-4 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                        {STATUS_TABS.map((t) => (
                            <button
                                key={t.key}
                                type="button"
                                onClick={() => setActiveStatus(t.key)}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                                    activeStatus === t.key
                                        ? "bg-slate-900 text-white"
                                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                }`}
                            >
                                {t.label}
                            </button>
                        ))}
                    </div>

                    <div className="relative w-full lg:w-72">
                        <i className="fa-solid fa-magnifying-glass text-xs text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"></i>
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search claim code, title, payment ref..."
                            className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                    </div>
                </div>

                {loading ? (
                    <div className="p-10 text-center text-sm text-slate-400">Loading your expense claims...</div>
                ) : filteredClaims.length === 0 ? (
                    <div className="p-12 text-center">
                        <i className="fa-solid fa-receipt text-3xl text-slate-300 mb-3"></i>
                        <p className="text-sm font-bold text-slate-700">No expense claims found</p>
                        <p className="text-xs text-slate-400 mt-1">
                            Create a new expense claim to submit receipts for reimbursement.
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="org-themed-thead bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[11px]">
                                <tr>
                                    <th className="px-4 py-3 font-bold">Claim</th>
                                    <th className="px-4 py-3 font-bold">Lines / Receipts</th>
                                    <th className="px-4 py-3 font-bold">Total Amount</th>
                                    <th className="px-4 py-3 font-bold">Workflow Status</th>
                                    <th className="px-4 py-3 font-bold">Reimbursement</th>
                                    <th className="px-4 py-3 font-bold">Flags</th>
                                    <th className="px-4 py-3 font-bold text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filteredClaims.map((c) => (
                                    <tr key={c.id} className="hover:bg-slate-50/70 transition-colors">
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
                                                Updated {new Date(c.updated_at).toLocaleDateString()}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3.5 text-slate-600">
                                            <span className="font-semibold">{c.line_count || 0}</span> line(s) &bull;{" "}
                                            <span className="font-semibold">{c.receipt_count || 0}</span> receipt(s)
                                        </td>
                                        <td className="px-4 py-3.5 font-extrabold text-slate-900">
                                            {formatMoney(c.total_base_amount, c.base_currency)}
                                        </td>
                                        <td className="px-4 py-3.5">
                                            <ClaimStatusBadge status={c.status} />
                                        </td>
                                        <td className="px-4 py-3.5">
                                            <div className="space-y-1">
                                                <ReimbursementStatusBadge status={c.reimbursement_status} />
                                                {c.payment_reference && (
                                                    <div className="text-[10px] font-mono text-slate-500">Ref: {c.payment_reference}</div>
                                                )}
                                            </div>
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
                                                    <span className="text-slate-400">—</span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-4 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                                            <button
                                                type="button"
                                                onClick={() => navigate(`/expenses/${c.id}`)}
                                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 font-semibold cursor-pointer"
                                            >
                                                View / Receipts
                                            </button>
                                            {["DRAFT", "CLARIFICATION_REQUESTED"].includes(c.status) && (
                                                <>
                                                    <button
                                                        type="button"
                                                        onClick={() => navigate(`/expenses/${c.id}/edit`)}
                                                        className="px-2.5 py-1.5 rounded-lg border border-blue-200 text-blue-700 bg-blue-50 hover:bg-blue-100 font-semibold cursor-pointer"
                                                    >
                                                        Edit
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={actingId === c.id}
                                                        onClick={() => handleQuickSubmit(c.id)}
                                                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                                                    >
                                                        Submit
                                                    </button>
                                                </>
                                            )}
                                            {["DRAFT", "SUBMITTED", "IN_REVIEW", "CLARIFICATION_REQUESTED"].includes(c.status) && (
                                                <button
                                                    type="button"
                                                    disabled={actingId === c.id}
                                                    onClick={() => handleCancel(c.id, c.claim_code)}
                                                    className="px-2.5 py-1.5 rounded-lg text-rose-600 hover:bg-rose-50 font-semibold cursor-pointer"
                                                >
                                                    Cancel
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
        </div>
    );
}
