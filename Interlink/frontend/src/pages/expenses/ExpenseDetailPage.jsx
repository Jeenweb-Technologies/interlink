import React, { useEffect, useState, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
    getExpenseClaimById,
    submitExpenseClaim,
    replyExpenseClarification,
    approveExpenseClaim,
    rejectExpenseClaim,
    requestExpenseClarification,
    financeVerifyClaim
} from "../../api/expenseApi";
import {
    ClaimStatusBadge,
    ReimbursementStatusBadge,
    ExpenseSubNav,
    formatMoney,
    getReceiptUrl
} from "../../components/expenses/ExpenseBadges";
import ReceiptViewerModal from "../../components/expenses/ReceiptViewerModal";
import { usePermission } from "../../context/PermissionContext";

export default function ExpenseDetailPage() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { hasPermission, isAdmin } = usePermission();
    const currentUser = JSON.parse(localStorage.getItem("user") || "{}");

    const [claim, setClaim] = useState(null);
    const [loading, setLoading] = useState(true);
    const [selectedReceiptIdx, setSelectedReceiptIdx] = useState(0);
    const [zoom, setZoom] = useState(1);
    const [rotation, setRotation] = useState(0);
    const [fullViewerModal, setFullViewerModal] = useState(null);

    const [actionComment, setActionComment] = useState("");
    const [clarifyReply, setClarifyReply] = useState("");
    const [overrideDup, setOverrideDup] = useState(false);
    const [busy, setBusy] = useState(false);

    const loadClaim = useCallback(async () => {
        setLoading(true);
        try {
            const res = await getExpenseClaimById(id);
            if (res.data?.success) {
                setClaim(res.data.claim);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to load expense claim");
        } finally {
            setLoading(false);
        }
    }, [id]);

    useEffect(() => {
        loadClaim();
    }, [loadClaim]);

    if (loading) {
        return <div className="max-w-7xl mx-auto py-12 px-6 text-sm text-slate-500">Loading expense claim &amp; receipts...</div>;
    }

    if (!claim) {
        return (
            <div className="max-w-4xl mx-auto py-12 px-6 text-center">
                <p className="text-base font-bold text-slate-700">Expense claim not found or access denied.</p>
                <button
                    type="button"
                    onClick={() => navigate("/expenses")}
                    className="mt-4 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold cursor-pointer"
                >
                    Back to My Expenses
                </button>
            </div>
        );
    }

    const isOwner = Number(claim.user_id) === Number(currentUser.id);
    const activeStep = (claim.approval_steps || []).find((s) => s.status === "ACTIVE");
    const canActOnStep =
        activeStep &&
        (isAdmin ||
            Number(activeStep.assigned_user_id) === Number(currentUser.id) ||
            (activeStep.assigned_user_type_id && Number(activeStep.assigned_user_type_id) === Number(currentUser.user_type_id)) ||
            (activeStep.approver_type === "FINANCE_REVIEWER" && hasPermission("expense_finance", "write")));

    const isFinanceStage = claim.status === "FINANCE_REVIEW" && (isAdmin || hasPermission("expense_finance", "write"));

    const allReceipts = claim.receipts || [];
    const activeReceipt = allReceipts[selectedReceiptIdx] || allReceipts[0] || null;
    const activeReceiptUrl = activeReceipt ? getReceiptUrl(activeReceipt.file_path) : "";
    const activeExt = activeReceipt ? (activeReceipt.file_name || "").split(".").pop().toLowerCase() : "";
    const activeIsPdf = activeReceipt && (activeExt === "pdf" || (activeReceipt.mime_type || "").includes("pdf"));

    const handleSubmitDraft = async () => {
        setBusy(true);
        try {
            await submitExpenseClaim(claim.id);
            toast.success("Claim submitted for approval");
            loadClaim();
        } catch (err) {
            toast.error(err.response?.data?.message || "Submit failed");
        } finally {
            setBusy(false);
        }
    };

    const handleClarifyReply = async (e) => {
        e.preventDefault();
        if (!clarifyReply.trim()) return toast.error("Enter your response");
        setBusy(true);
        try {
            await replyExpenseClarification(claim.id, { comment: clarifyReply.trim() });
            toast.success("Clarification reply submitted");
            setClarifyReply("");
            loadClaim();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to send reply");
        } finally {
            setBusy(false);
        }
    };

    const handleDecision = async (type) => {
        if ((type === "reject" || type === "clarify") && !actionComment.trim()) {
            toast.error("Please enter a comment before rejecting or requesting clarification.");
            return;
        }
        setBusy(true);
        try {
            if (type === "finance_approve") {
                await financeVerifyClaim(claim.id, {
                    comment: actionComment.trim() || null,
                    override_duplicate: overrideDup,
                    override_reason: overrideDup ? (actionComment.trim() || "Verified by Finance") : null
                });
                toast.success("Claim approved by Finance for reimbursement");
            } else if (type === "approve") {
                await approveExpenseClaim(claim.id, { comment: actionComment.trim() || null });
                toast.success("Approval step completed");
            } else if (type === "reject") {
                await rejectExpenseClaim(claim.id, { comment: actionComment.trim() });
                toast.success("Claim rejected");
            } else if (type === "clarify") {
                await requestExpenseClarification(claim.id, { comment: actionComment.trim() });
                toast.success("Clarification requested");
            }
            setActionComment("");
            loadClaim();
        } catch (err) {
            toast.error(err.response?.data?.message || "Action failed");
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="w-full max-w-7xl mx-auto py-6 sm:py-8 px-4 sm:px-6 lg:px-8 bg-[#F6F8FB] min-h-full">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
                <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono text-sm font-bold px-2.5 py-1 rounded-lg bg-[#17365D] text-white">
                            {claim.claim_code}
                        </span>
                        <ClaimStatusBadge status={claim.status} />
                        <ReimbursementStatusBadge status={claim.reimbursement_status} />
                    </div>
                    <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight mt-2">{claim.title}</h1>
                    <p className="text-xs text-slate-500 mt-0.5">
                        Claimant: <span className="font-bold text-slate-700">{claim.claimant_name}</span>
                        {claim.department_name ? ` • ${claim.department_name}` : ""}
                        {claim.matched_rule_name ? ` • Rule: ${claim.matched_rule_name}` : ""}
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {isOwner && ["DRAFT", "CLARIFICATION_REQUESTED"].includes(claim.status) && (
                        <>
                            <button
                                type="button"
                                onClick={() => navigate(`/expenses/${claim.id}/edit`)}
                                className="px-4 py-2 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 text-xs font-bold cursor-pointer"
                            >
                                Edit Lines &amp; Receipts
                            </button>
                            {claim.status === "DRAFT" && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={handleSubmitDraft}
                                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                                >
                                    Submit Claim
                                </button>
                            )}
                        </>
                    )}
                    <button
                        type="button"
                        onClick={() => navigate(-1)}
                        className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                        Back
                    </button>
                </div>
            </div>

            <ExpenseSubNav />

            {/* Side-by-side Split Workspace: Left = Claim Breakdown & Audit, Right = Integrated Receipt Viewer */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left 7 Cols: Claim Summary, Lines, Approval Steps, Actions, Audit */}
                <div className="lg:col-span-7 space-y-6">
                    {/* Totals & Payout Info */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs grid grid-cols-2 sm:grid-cols-4 gap-4">
                        <div>
                            <span className="text-[11px] font-bold uppercase text-slate-400">Claimed Total</span>
                            <div className="text-lg font-black text-slate-900 mt-0.5">
                                {formatMoney(claim.total_base_amount, claim.base_currency)}
                            </div>
                        </div>
                        <div>
                            <span className="text-[11px] font-bold uppercase text-slate-400">Approved Amount</span>
                            <div className="text-lg font-black text-emerald-700 mt-0.5">
                                {claim.approved_base_amount > 0
                                    ? formatMoney(claim.approved_base_amount, claim.base_currency)
                                    : "Pending"}
                            </div>
                        </div>
                        <div>
                            <span className="text-[11px] font-bold uppercase text-slate-400">Payment Ref</span>
                            <div className="text-xs font-mono font-bold text-slate-800 mt-1.5">
                                {claim.payment_reference || "—"}
                            </div>
                        </div>
                        <div>
                            <span className="text-[11px] font-bold uppercase text-slate-400">Flags</span>
                            <div className="flex flex-wrap gap-1 mt-1.5">
                                {claim.has_duplicate_flags ? (
                                    <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                                        Duplicate
                                    </span>
                                ) : null}
                                {claim.has_policy_warnings ? (
                                    <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                                        Policy Warn
                                    </span>
                                ) : null}
                                {!claim.has_duplicate_flags && !claim.has_policy_warnings && (
                                    <span className="text-xs text-emerald-600 font-semibold">Clean</span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Line Items */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-3">
                        <h2 className="text-sm font-extrabold text-slate-900">
                            Expense Line Items ({claim.items?.length || 0})
                        </h2>
                        <div className="space-y-3">
                            {(claim.items || []).map((it) => (
                                <div key={it.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
                                    <div className="flex flex-wrap items-start justify-between gap-2">
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <span className="text-[11px] font-mono font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded">
                                                    #{it.line_number}
                                                </span>
                                                <span className="text-xs font-bold text-slate-900">{it.category_name}</span>
                                                <span className="text-[10px] px-2 py-0.5 rounded bg-slate-200/70 text-slate-700 font-semibold">
                                                    {it.line_type}
                                                </span>
                                                {it.is_billable ? (
                                                    <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">
                                                        Billable
                                                    </span>
                                                ) : null}
                                            </div>
                                            <p className="text-xs text-slate-700 mt-1 font-medium">{it.description}</p>
                                            <p className="text-[11px] text-slate-500 mt-0.5">
                                                Date: {String(it.expense_date).slice(0, 10)}
                                                {it.merchant_name ? ` • Merchant: ${it.merchant_name}` : ""}
                                                {it.project_name ? ` • Project: ${it.project_code} (${it.project_name})` : ""}
                                                {it.task_title ? ` • Task: ${it.task_code}` : ""}
                                            </p>
                                            {it.line_type === "MILEAGE" && (
                                                <p className="text-[11px] text-blue-700 font-semibold mt-0.5">
                                                    {it.distance_units} {it.distance_unit} &times; {it.rate_applied}
                                                    {it.origin_location || it.destination_location
                                                        ? ` (${it.origin_location || "?"} → ${it.destination_location || "?"})`
                                                        : ""}
                                                </p>
                                            )}
                                            {it.line_type === "PER_DIEM" && (
                                                <p className="text-[11px] text-indigo-700 font-semibold mt-0.5">
                                                    {it.per_diem_days} day(s) &times; {it.rate_applied}/day
                                                </p>
                                            )}
                                        </div>

                                        <div className="text-right">
                                            <div className="text-sm font-black text-slate-900">
                                                {formatMoney(it.base_amount, claim.base_currency)}
                                            </div>
                                            {it.currency !== claim.base_currency && (
                                                <div className="text-[11px] text-slate-500">
                                                    Orig: {formatMoney(it.amount, it.currency)} @ {it.fx_rate}
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {it.policy_warning && (
                                        <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 font-semibold">
                                            <i className="fa-solid fa-triangle-exclamation mr-1.5 text-amber-600"></i>
                                            {it.policy_warning}
                                        </div>
                                    )}

                                    {it.duplicate_flag && it.duplicate_flag !== "NONE" && (
                                        <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-900 space-y-1">
                                            <div className="font-bold">
                                                <i className="fa-solid fa-clone mr-1.5"></i>
                                                Duplicate Flag: {it.duplicate_flag.replace(/_/g, " ")}
                                            </div>
                                            {(it.duplicate_details_json || []).map((m, idx) => (
                                                <div key={idx} className="text-[11px] text-rose-700">
                                                    Matches{" "}
                                                    <button
                                                        type="button"
                                                        onClick={() => m.claim_id && navigate(`/expenses/${m.claim_id}`)}
                                                        className="underline font-bold cursor-pointer"
                                                    >
                                                        {m.claim_code || `Claim #${m.claim_id}`}
                                                    </button>{" "}
                                                    ({m.claim_status})
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {it.receipts?.length > 0 && (
                                        <div className="flex flex-wrap gap-2 pt-1">
                                            {it.receipts.map((rec) => {
                                                const globalIdx = allReceipts.findIndex((r) => r.id === rec.id);
                                                return (
                                                    <button
                                                        key={rec.id}
                                                        type="button"
                                                        onClick={() => {
                                                            if (globalIdx >= 0) setSelectedReceiptIdx(globalIdx);
                                                            setZoom(1);
                                                            setRotation(0);
                                                        }}
                                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer flex items-center gap-1.5 ${
                                                            globalIdx === selectedReceiptIdx
                                                                ? "bg-blue-600 text-white border-blue-600"
                                                                : "bg-white text-slate-700 border-slate-200 hover:border-blue-400"
                                                        }`}
                                                    >
                                                        <i className="fa-solid fa-paperclip"></i>
                                                        <span>{rec.file_name}</span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Clarification Response Box for Claimant */}
                    {isOwner && claim.status === "CLARIFICATION_REQUESTED" && (
                        <form onSubmit={handleClarifyReply} className="bg-amber-50 border border-amber-200 rounded-2xl p-5 space-y-3">
                            <h3 className="text-sm font-bold text-amber-900">Respond to Clarification Request</h3>
                            <textarea
                                rows={2}
                                value={clarifyReply}
                                onChange={(e) => setClarifyReply(e.target.value)}
                                placeholder="Provide details or explanation for the reviewer..."
                                className="w-full px-3.5 py-2.5 rounded-xl border border-amber-300 bg-white text-xs focus:outline-none"
                            />
                            <div className="flex flex-wrap gap-2">
                                <button
                                    type="submit"
                                    disabled={busy}
                                    className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                                >
                                    Send Reply &amp; Re-Queue
                                </button>
                                <button
                                    type="button"
                                    onClick={() => navigate(`/expenses/${claim.id}/edit`)}
                                    className="px-4 py-2 rounded-xl bg-white border border-amber-300 text-amber-900 text-xs font-bold cursor-pointer"
                                >
                                    Edit Claim Lines / Receipts
                                </button>
                            </div>
                        </form>
                    )}

                    {/* Reviewer / Finance Action Console */}
                    {(canActOnStep || isFinanceStage) && ["IN_REVIEW", "SUBMITTED", "FINANCE_REVIEW"].includes(claim.status) && (
                        <div className="bg-white border-2 border-blue-200 rounded-2xl p-5 shadow-sm space-y-3">
                            <h3 className="text-sm font-extrabold text-slate-900">
                                {isFinanceStage ? "Finance Review Decision" : `Approval Decision (${activeStep?.step_label || "Reviewer"})`}
                            </h3>
                            <textarea
                                rows={2}
                                value={actionComment}
                                onChange={(e) => setActionComment(e.target.value)}
                                placeholder="Add approval note, clarification question, or rejection reason..."
                                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                            {isFinanceStage && Boolean(claim.has_duplicate_flags) && (
                                <label className="flex items-center gap-2 text-xs font-bold text-rose-700 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={overrideDup}
                                        onChange={(e) => setOverrideDup(e.target.checked)}
                                        className="w-4 h-4 rounded text-rose-600"
                                    />
                                    <span>Confirm &amp; override duplicate receipt flag after verification</span>
                                </label>
                            )}
                            <div className="flex flex-wrap gap-2">
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleDecision(isFinanceStage ? "finance_approve" : "approve")}
                                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                                >
                                    <i className="fa-solid fa-check mr-1.5"></i>
                                    {isFinanceStage ? "Verify & Approve for Payout" : "Approve Step"}
                                </button>
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleDecision("clarify")}
                                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                                >
                                    <i className="fa-solid fa-circle-question mr-1.5"></i>
                                    Request Clarification
                                </button>
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleDecision("reject")}
                                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                                >
                                    <i className="fa-solid fa-xmark mr-1.5"></i>
                                    Reject
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Approval Chain Progress */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-3">
                        <h2 className="text-sm font-extrabold text-slate-900">Approval Chain</h2>
                        {(claim.approval_steps || []).length === 0 ? (
                            <p className="text-xs text-slate-400">Approval steps will be generated upon submission.</p>
                        ) : (
                            <div className="space-y-2.5">
                                {claim.approval_steps.map((s) => (
                                    <div key={s.id} className="flex items-start justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
                                        <div>
                                            <div className="font-bold text-slate-800">
                                                Step {s.step_order}: {s.step_label || s.approver_type}
                                            </div>
                                            <div className="text-[11px] text-slate-500 mt-0.5">
                                                Assigned:{" "}
                                                {s.assigned_user_name || s.assigned_user_type_name || (s.approver_type === "FINANCE_REVIEWER" ? "Finance Team" : "Auto-skipped")}
                                                {s.acted_by_name ? ` • Acted by: ${s.acted_by_name}` : ""}
                                            </div>
                                            {s.comment && <div className="text-[11px] text-slate-700 italic mt-1">"{s.comment}"</div>}
                                        </div>
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                                            s.status === "APPROVED" ? "bg-emerald-100 text-emerald-800" :
                                            s.status === "ACTIVE" ? "bg-blue-100 text-blue-800" :
                                            s.status === "REJECTED" ? "bg-rose-100 text-rose-800" :
                                            s.status === "CLARIFICATION_REQUESTED" ? "bg-amber-100 text-amber-800" :
                                            "bg-slate-200 text-slate-600"
                                        }`}>
                                            {s.status}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Audit History Timeline */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-3">
                        <h2 className="text-sm font-extrabold text-slate-900">Audit History &amp; Comments</h2>
                        <div className="space-y-2.5">
                            {(claim.audit_history || []).map((h) => (
                                <div key={h.id} className="p-3 rounded-xl border border-slate-100 bg-slate-50/70 text-xs flex items-start justify-between gap-3">
                                    <div>
                                        <span className="font-bold text-slate-800">{h.actor_name || "System"}</span>{" "}
                                        <span className="px-2 py-0.5 rounded bg-slate-200/70 text-[10px] font-bold text-slate-700 ml-1">
                                            {h.action_type.replace(/_/g, " ")}
                                        </span>
                                        {h.comment && <p className="text-slate-700 mt-1">{h.comment}</p>}
                                    </div>
                                    <span className="text-[10px] text-slate-400 shrink-0">
                                        {new Date(h.created_at).toLocaleString()}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>

                {/* Right 5 Cols: Built-In Receipt Viewer */}
                <div className="lg:col-span-5">
                    <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden sticky top-20">
                        <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between">
                            <div className="flex items-center gap-2 min-w-0">
                                <i className="fa-solid fa-file-invoice text-blue-400"></i>
                                <span className="text-xs font-bold truncate">
                                    Receipt Viewer ({allReceipts.length})
                                </span>
                            </div>
                            {activeReceipt && (
                                <div className="flex items-center gap-1.5">
                                    {!activeIsPdf && (
                                        <>
                                            <button
                                                type="button"
                                                onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                                                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] cursor-pointer"
                                            >
                                                -
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
                                                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] cursor-pointer"
                                            >
                                                +
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setRotation((r) => (r + 90) % 360)}
                                                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] cursor-pointer"
                                                title="Rotate"
                                            >
                                                <i className="fa-solid fa-rotate-right"></i>
                                            </button>
                                        </>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setFullViewerModal({
                                                receipts: allReceipts,
                                                initialIndex: selectedReceiptIdx,
                                                lineItem: (claim.items || []).find((it) => it.id === activeReceipt.claim_item_id) || null
                                            })
                                        }
                                        className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-700 text-[11px] font-bold cursor-pointer"
                                    >
                                        Expand
                                    </button>
                                </div>
                            )}
                        </div>

                        {!activeReceipt ? (
                            <div className="p-12 text-center text-slate-400 text-xs">
                                {/* <i className="fa-regular fa-image text-3xl mb-2 block"></i> */}
                                No receipts attached to this claim.
                            </div>
                        ) : (
                            <>
                                <div className="bg-slate-950 h-[420px] overflow-auto flex items-center justify-center p-4">
                                    {activeIsPdf ? (
                                        <iframe src={activeReceiptUrl} title={activeReceipt.file_name} className="w-full h-full bg-white rounded-lg" />
                                    ) : (
                                        <img
                                            src={activeReceiptUrl}
                                            alt={activeReceipt.file_name}
                                            style={{ transform: `scale(${zoom}) rotate(${rotation}deg)`, transition: "transform 0.15s" }}
                                            className="max-w-full max-h-full object-contain rounded"
                                        />
                                    )}
                                </div>
                                <div className="p-3 bg-slate-50 border-t border-slate-200 space-y-2">
                                    <div className="text-[11px] font-mono text-slate-500 truncate">
                                        {activeReceipt.file_name} &bull; SHA-256: {activeReceipt.sha256_hash?.slice(0, 14)}...
                                    </div>
                                    {allReceipts.length > 1 && (
                                        <div className="flex flex-wrap gap-1.5">
                                            {allReceipts.map((r, idx) => (
                                                <button
                                                    key={r.id}
                                                    type="button"
                                                    onClick={() => { setSelectedReceiptIdx(idx); setZoom(1); setRotation(0); }}
                                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                                                        idx === selectedReceiptIdx ? "bg-blue-600 text-white" : "bg-white border border-slate-200 text-slate-700"
                                                    }`}
                                                >
                                                    #{idx + 1}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </>
                        )}
                    </div>
                </div>
            </div>

            {fullViewerModal && (
                <ReceiptViewerModal
                    receipts={fullViewerModal.receipts}
                    initialIndex={fullViewerModal.initialIndex}
                    lineItem={fullViewerModal.lineItem}
                    baseCurrency={claim.base_currency}
                    onClose={() => setFullViewerModal(null)}
                />
            )}
        </div>
    );
}
