import React, { useEffect, useState, useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
    getExpenseMetadata,
    getExpenseClaimById,
    createExpenseClaim,
    updateExpenseClaim,
    uploadExpenseReceipt,
    deleteExpenseReceipt
} from "../../api/expenseApi";
import { ExpenseSubNav, formatMoney } from "../../components/expenses/ExpenseBadges";
import ReceiptViewerModal from "../../components/expenses/ReceiptViewerModal";

const todayStr = () => {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
};

const makeEmptyLine = (defaultCurrency = "INR", defaultCategoryId = "") => ({
    tempId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    line_type: "STANDARD",
    expense_date: todayStr(),
    category_id: defaultCategoryId,
    project_id: "",
    task_id: "",
    is_billable: false,
    merchant_name: "",
    description: "",
    currency: defaultCurrency,
    amount: "",
    fx_rate: 1,
    distance_units: "",
    per_diem_days: "",
    origin_location: "",
    destination_location: "",
    receipts: [],
    duplicateMatches: []
});

export default function ExpenseClaimFormPage() {
    const navigate = useNavigate();
    const { id } = useParams();
    const isEdit = Boolean(id);

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [uploadingLineId, setUploadingLineId] = useState(null);
    const [previewModal, setPreviewModal] = useState(null);

    const [meta, setMeta] = useState({
        categories: [],
        projects: [],
        tasks: [],
        departments: [],
        currencies: ["INR", "USD", "EUR", "GBP", "AED", "SGD", "CAD", "AUD"],
        fxRates: [],
        baseCurrency: "INR",
        allowanceProfile: null,
        settings: {}
    });

    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [departmentId, setDepartmentId] = useState("");
    const [replyComment, setReplyComment] = useState("");
    const [claimStatus, setClaimStatus] = useState("DRAFT");
    const [lines, setLines] = useState([]);
    const [policyConfirmOpen, setPolicyConfirmOpen] = useState(false);

    const lookupFxRate = (fromCurr, toCurr, fxList) => {
        const from = String(fromCurr || "INR").toUpperCase();
        const to = String(toCurr || "INR").toUpperCase();
        if (from === to) return 1;
        const direct = fxList.find((f) => f.from_currency === from && f.to_currency === to);
        if (direct) return Number(direct.rate);
        const inv = fxList.find((f) => f.from_currency === to && f.to_currency === from);
        if (inv && Number(inv.rate) > 0) return Number((1 / Number(inv.rate)).toFixed(6));
        return 1;
    };

    useEffect(() => {
        const load = async () => {
            setLoading(true);
            try {
                const mRes = await getExpenseMetadata();
                const d = mRes.data?.data || {};
                setMeta(d);

                const activeCats = (d.categories || []).filter((c) => c.is_active);
                const defCatId = activeCats[0]?.id ? String(activeCats[0].id) : "";
                const baseCurr = d.baseCurrency || "INR";

                if (isEdit) {
                    const cRes = await getExpenseClaimById(id);
                    const c = cRes.data?.claim;
                    if (!c) {
                        toast.error("Claim not found");
                        navigate("/expenses");
                        return;
                    }
                    setTitle(c.title || "");
                    setDescription(c.description || "");
                    setDepartmentId(c.department_id ? String(c.department_id) : "");
                    setClaimStatus(c.status || "DRAFT");
                    setLines(
                        (c.items || []).map((it) => ({
                            tempId: `item-${it.id}`,
                            line_type: it.line_type || "STANDARD",
                            expense_date: String(it.expense_date).slice(0, 10),
                            category_id: String(it.category_id || defCatId),
                            project_id: it.project_id ? String(it.project_id) : "",
                            task_id: it.task_id ? String(it.task_id) : "",
                            is_billable: Boolean(it.is_billable),
                            merchant_name: it.merchant_name || "",
                            description: it.description || "",
                            currency: it.currency || baseCurr,
                            amount: String(it.amount || ""),
                            fx_rate: Number(it.fx_rate || 1),
                            distance_units: it.distance_units ? String(it.distance_units) : "",
                            per_diem_days: it.per_diem_days ? String(it.per_diem_days) : "",
                            origin_location: it.origin_location || "",
                            destination_location: it.destination_location || "",
                            receipts: it.receipts || [],
                            duplicateMatches: Array.isArray(it.duplicate_details_json) ? it.duplicate_details_json : []
                        }))
                    );
                } else {
                    const user = JSON.parse(localStorage.getItem("user") || "{}");
                    if (user.department_id) setDepartmentId(String(user.department_id));
                    setLines([makeEmptyLine(baseCurr, defCatId)]);
                }
            } catch (err) {
                console.error("Load claim form error:", err);
                toast.error("Failed to load claim form metadata");
            } finally {
                setLoading(false);
            }
        };
        load();
    }, [id, isEdit, navigate]);

    const allowMileage = Boolean(meta.allowanceProfile?.allow_mileage);
    const allowPerDiem = Boolean(meta.allowanceProfile?.allow_per_diem);
    const mileageRate = Number(meta.allowanceProfile?.mileage_rate_per_unit || 0.45);
    const mileageUnit = meta.allowanceProfile?.mileage_unit || "KM";
    const perDiemRate = Number(meta.allowanceProfile?.per_diem_daily_rate || 65);

    const updateLine = (tempId, patch) => {
        setLines((prev) =>
            prev.map((line) => {
                if (line.tempId !== tempId) return line;
                const next = { ...line, ...patch };

                if (patch.project_id !== undefined && patch.project_id !== line.project_id) {
                    next.task_id = "";
                }
                if (patch.currency !== undefined) {
                    next.fx_rate = lookupFxRate(patch.currency, meta.baseCurrency, meta.fxRates || []);
                }
                if (patch.line_type === "MILEAGE") {
                    const milCat = (meta.categories || []).find((c) => c.category_type === "MILEAGE" && c.is_active);
                    if (milCat) next.category_id = String(milCat.id);
                    next.currency = meta.baseCurrency;
                    next.fx_rate = 1;
                    const dist = Number(next.distance_units || 0);
                    next.amount = dist > 0 ? (dist * mileageRate).toFixed(2) : "";
                } else if (patch.line_type === "PER_DIEM") {
                    const pdCat = (meta.categories || []).find((c) => c.category_type === "PER_DIEM" && c.is_active);
                    if (pdCat) next.category_id = String(pdCat.id);
                    next.currency = meta.baseCurrency;
                    next.fx_rate = 1;
                    const days = Number(next.per_diem_days || 0);
                    next.amount = days > 0 ? (days * perDiemRate).toFixed(2) : "";
                }

                if (next.line_type === "MILEAGE" && patch.distance_units !== undefined) {
                    const dist = Number(patch.distance_units || 0);
                    next.amount = dist > 0 ? (dist * mileageRate).toFixed(2) : "";
                }
                if (next.line_type === "PER_DIEM" && patch.per_diem_days !== undefined) {
                    const days = Number(patch.per_diem_days || 0);
                    next.amount = days > 0 ? (days * perDiemRate).toFixed(2) : "";
                }

                return next;
            })
        );
    };

    const handleUploadReceipt = async (tempId, file) => {
        if (!file) return;
        setUploadingLineId(tempId);
        try {
            const res = await uploadExpenseReceipt(file, isEdit ? { claim_id: id } : {});
            if (res.data?.success) {
                const { receipt, duplicateCheck } = res.data;
                setLines((prev) =>
                    prev.map((l) =>
                        l.tempId === tempId
                            ? {
                                  ...l,
                                  receipts: [...l.receipts, receipt],
                                  duplicateMatches: duplicateCheck?.isDuplicate
                                      ? [...l.duplicateMatches, ...(duplicateCheck.matches || [])]
                                      : l.duplicateMatches
                              }
                            : l
                    )
                );
                if (duplicateCheck?.isDuplicate) {
                    toast.error("Duplicate receipt detected! Same file hash already exists on another claim.");
                } else {
                    toast.success("Receipt uploaded & verified");
                }
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to upload receipt");
        } finally {
            setUploadingLineId(null);
        }
    };

    const handleRemoveReceipt = async (tempId, receiptId) => {
        try {
            await deleteExpenseReceipt(receiptId);
            setLines((prev) =>
                prev.map((l) =>
                    l.tempId === tempId
                        ? { ...l, receipts: l.receipts.filter((r) => r.id !== receiptId) }
                        : l
                )
            );
            toast.success("Receipt removed");
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to remove receipt");
        }
    };

    const lineEvaluations = useMemo(() => {
        const categories = meta.categories || [];
        const policies = meta.allowanceProfile?.policies || [];
        const baseCurrency = meta.baseCurrency || "INR";
        const today = todayStr();
        const runningPolicyAdditions = new Map();

        return lines.map((line, index) => {
            const lineNum = index + 1;
            const rawAmt = line.amount === "" || line.amount === null || line.amount === undefined ? null : Number(line.amount);
            const rawDist = line.distance_units === "" || line.distance_units === null || line.distance_units === undefined ? null : Number(line.distance_units);
            const rawDays = line.per_diem_days === "" || line.per_diem_days === null || line.per_diem_days === undefined ? null : Number(line.per_diem_days);
            const fxRate = Number(line.fx_rate);

            let dateError = "";
            if (line.expense_date && line.expense_date > today) {
                dateError = "Expense date cannot be in the future.";
            }

            let amountError = "";
            if (line.line_type === "MILEAGE") {
                if (rawDist !== null && (!Number.isFinite(rawDist) || rawDist <= 0)) {
                    amountError = "Distance must be greater than zero (negative values are not allowed).";
                }
            } else if (line.line_type === "PER_DIEM") {
                if (rawDays !== null && (!Number.isFinite(rawDays) || rawDays <= 0)) {
                    amountError = "Number of days must be greater than zero (negative values are not allowed).";
                }
            } else if (rawAmt !== null && (!Number.isFinite(rawAmt) || rawAmt <= 0)) {
                amountError = "Amount must be greater than zero (negative values are not allowed).";
            }

            let fxError = "";
            if (line.fx_rate !== "" && (!Number.isFinite(fxRate) || fxRate <= 0)) {
                fxError = "FX rate must be greater than zero.";
            }

            const validAmount = rawAmt !== null && Number.isFinite(rawAmt) && rawAmt > 0 ? rawAmt : 0;
            const validFx = Number.isFinite(fxRate) && fxRate > 0 ? fxRate : 1;
            const baseAmount = amountError || fxError ? 0 : Number((validAmount * validFx).toFixed(2));

            const warnings = [];
            let isOverLimit = false;

            if (!amountError && !fxError && baseAmount > 0) {
                const cat = categories.find((c) => Number(c.id) === Number(line.category_id));
                const matchingPolicy =
                    policies.find((p) => Number(p.category_id) === Number(line.category_id)) ||
                    policies.find((p) => !p.category_id) ||
                    null;

                if (cat?.default_per_transaction_limit && baseAmount > Number(cat.default_per_transaction_limit)) {
                    isOverLimit = true;
                    warnings.push(
                        `Exceeds ${cat.name} transaction limit (${formatMoney(cat.default_per_transaction_limit, baseCurrency)})`
                    );
                }

                if (matchingPolicy) {
                    const polCurrency = matchingPolicy.currency || baseCurrency;
                    if (
                        matchingPolicy.per_transaction_limit !== null &&
                        matchingPolicy.per_transaction_limit !== undefined &&
                        baseAmount > Number(matchingPolicy.per_transaction_limit)
                    ) {
                        isOverLimit = true;
                        warnings.push(
                            `Exceeds per-transaction policy limit (${formatMoney(matchingPolicy.per_transaction_limit, polCurrency)})`
                        );
                    }

                    const prevAdded = runningPolicyAdditions.get(matchingPolicy.id) || 0;
                    const nextAdded = prevAdded + baseAmount;
                    runningPolicyAdditions.set(matchingPolicy.id, nextAdded);

                    if (matchingPolicy.period_type === "PER_CLAIM") {
                        if (nextAdded > Number(matchingPolicy.limit_amount)) {
                            isOverLimit = true;
                            warnings.push(
                                `Exceeds per-claim allowance (${formatMoney(matchingPolicy.limit_amount, polCurrency)})`
                            );
                        }
                    } else if (nextAdded > Number(matchingPolicy.remaining_amount)) {
                        isOverLimit = true;
                        warnings.push(
                            `Exceeds remaining ${String(matchingPolicy.period_type || "MONTHLY").toLowerCase()} allowance (${formatMoney(matchingPolicy.remaining_amount, polCurrency)} left)`
                        );
                    }
                }

                const hasReceipt = Array.isArray(line.receipts) && line.receipts.length > 0;
                const receiptThreshold = matchingPolicy
                    ? Number(matchingPolicy.require_receipt_above || 0)
                    : Number(cat?.receipt_threshold_amount || 0);
                if (cat?.requires_receipt && line.line_type === "STANDARD" && baseAmount >= receiptThreshold && !hasReceipt) {
                    warnings.push(
                        `Receipt required for amounts >= ${formatMoney(receiptThreshold, baseCurrency)}`
                    );
                }
            }

            return {
                tempId: line.tempId,
                lineNum,
                dateError,
                amountError,
                fxError,
                hasInvalidNumber: Boolean(amountError || fxError),
                hasValidationError: Boolean(dateError || amountError || fxError),
                baseAmount,
                warnings,
                isOverLimit
            };
        });
    }, [lines, meta.categories, meta.allowanceProfile, meta.baseCurrency]);

    const evaluationByTempId = useMemo(() => {
        const map = new Map();
        for (const ev of lineEvaluations) {
            map.set(ev.tempId, ev);
        }
        return map;
    }, [lineEvaluations]);

    const totalBaseAmount = useMemo(() => {
        return lineEvaluations.reduce((sum, ev) => sum + ev.baseAmount, 0);
    }, [lineEvaluations]);

    const hasInvalidLineErrors = useMemo(
        () => lineEvaluations.some((ev) => ev.hasValidationError),
        [lineEvaluations]
    );

    const hasInvalidLineNumbers = useMemo(
        () => lineEvaluations.some((ev) => ev.hasInvalidNumber),
        [lineEvaluations]
    );

    const policyAlerts = useMemo(
        () => lineEvaluations.filter((ev) => ev.warnings.length > 0),
        [lineEvaluations]
    );

    const hasPolicyBreach = useMemo(
        () => lineEvaluations.some((ev) => ev.isOverLimit),
        [lineEvaluations]
    );

    const hasAnyDuplicate = useMemo(() => lines.some((l) => l.duplicateMatches.length > 0), [lines]);

    const executeSave = async (submitNow) => {
        const payload = {
            title: title.trim(),
            description: description.trim() || null,
            department_id: departmentId ? parseInt(departmentId, 10) : null,
            submitNow,
            reply_comment: replyComment.trim() || null,
            items: lines.map((l) => ({
                line_type: l.line_type,
                expense_date: l.expense_date,
                category_id: parseInt(l.category_id, 10),
                project_id: l.project_id ? parseInt(l.project_id, 10) : null,
                task_id: l.task_id ? parseInt(l.task_id, 10) : null,
                is_billable: l.is_billable,
                merchant_name: l.merchant_name,
                description: l.description,
                currency: l.currency,
                amount: Number(l.amount || 0),
                fx_rate: Number(l.fx_rate || 1),
                distance_units: l.line_type === "MILEAGE" ? Number(l.distance_units || 0) : null,
                per_diem_days: l.line_type === "PER_DIEM" ? Number(l.per_diem_days || 0) : null,
                origin_location: l.origin_location || null,
                destination_location: l.destination_location || null,
                receipt_ids: l.receipts.map((r) => r.id)
            }))
        };

        setSaving(true);
        try {
            const res = isEdit ? await updateExpenseClaim(id, payload) : await createExpenseClaim(payload);
            if (res.data?.success) {
                toast.success(res.data.message || "Saved!");
                navigate(`/expenses/${res.data.claim.id}`);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save expense claim");
        } finally {
            setSaving(false);
        }
    };

    const handleSave = async (submitNow) => {
        if (!title.trim()) {
            toast.error("Please enter a claim title");
            return;
        }
        if (lines.length === 0) {
            toast.error("Add at least one expense line item");
            return;
        }

        const today = todayStr();
        for (let i = 0; i < lines.length; i++) {
            const l = lines[i];
            const num = i + 1;
            if (!l.category_id) {
                toast.error(`Line #${num}: Please select an expense category.`);
                return;
            }
            if (!l.expense_date) {
                toast.error(`Line #${num}: Expense date is required.`);
                return;
            }
            if (l.expense_date > today) {
                toast.error(`Line #${num}: Expense date cannot be in the future.`);
                return;
            }
            if (l.line_type === "MILEAGE") {
                const dist = Number(l.distance_units);
                if (!l.distance_units || !Number.isFinite(dist) || dist <= 0) {
                    toast.error(`Line #${num}: Distance must be greater than zero.`);
                    return;
                }
            } else if (l.line_type === "PER_DIEM") {
                const days = Number(l.per_diem_days);
                if (!l.per_diem_days || !Number.isFinite(days) || days <= 0) {
                    toast.error(`Line #${num}: Number of days must be greater than zero.`);
                    return;
                }
            } else {
                const amt = Number(l.amount);
                if (l.amount === "" || !Number.isFinite(amt) || amt <= 0) {
                    toast.error(`Line #${num}: Amount must be greater than zero (negative or zero amounts are not allowed).`);
                    return;
                }
            }
            const fx = Number(l.fx_rate);
            if (!Number.isFinite(fx) || fx <= 0) {
                toast.error(`Line #${num}: FX rate must be greater than zero.`);
                return;
            }
        }

        if (submitNow && policyAlerts.length > 0) {
            setPolicyConfirmOpen(true);
            return;
        }

        await executeSave(submitNow);
    };

    if (loading) {
        return <div className="max-w-6xl mx-auto py-12 px-6 text-sm text-slate-500">Loading claim builder...</div>;
    }

    const activeCategories = (meta.categories || []).filter((c) => c.is_active);
    const maxExpenseDate = todayStr();

    return (
        <div className="w-full max-w-7xl mx-auto py-6 sm:py-8 px-4 sm:px-6 lg:px-8 min-w-0 overflow-x-hidden bg-[#F6F8FB] min-h-full">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight">
                        {isEdit ? "Edit Expense Claim" : "New Multi-Line Expense Claim"}
                    </h1>
                </div>
                <button
                    type="button"
                    onClick={() => navigate("/expenses")}
                    className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer self-start shadow-2xs"
                >
                    Back to My Expenses
                </button>
            </div>

            <ExpenseSubNav />

            {hasAnyDuplicate && (
                <div className="mb-5 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-start gap-3">
                    <i className="fa-solid fa-clone text-rose-600 text-base mt-0.5"></i>
                    <div>
                        <p className="font-bold">Duplicate Receipt File Detected</p>
                        <p className="mt-0.5 text-rose-700">
                            One or more uploaded receipts match an existing receipt file hash in your organization.
                            {meta.settings?.block_duplicate_receipts
                                ? " Your company policy blocks submitting duplicate receipts — please replace the file."
                                : " Submitting will attach a duplicate alert flag for Finance review."}
                        </p>
                    </div>
                </div>
            )}

            {/* Header Info Card */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-2xs mb-6 space-y-4 min-w-0">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="md:col-span-2 min-w-0">
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                            Claim Title <span className="text-rose-500">*</span>
                        </label>
                        <input
                            type="text"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder="e.g. Client Onsite Visit - Mumbai / Q4 Software Tools"
                            className="w-full min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                    </div>
                    <div className="min-w-0">
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                            Department / Cost Center
                        </label>
                        <select
                            value={departmentId}
                            onChange={(e) => setDepartmentId(e.target.value)}
                            className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                        >
                            <option value="">Select Department</option>
                            {(meta.departments || []).map((d) => (
                                <option key={d.id} value={d.id}>
                                    {d.department_name} {d.cost_center_code ? `(${d.cost_center_code})` : ""}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                        Business Purpose / Notes
                    </label>
                    <textarea
                        rows={2}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="Summarize the trip, client engagement, or operational reason..."
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                    />
                </div>

                {claimStatus === "CLARIFICATION_REQUESTED" && (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200">
                        <label className="block text-xs font-bold text-amber-900 mb-1">
                            Clarification Response Note (sent on resubmit)
                        </label>
                        <input
                            type="text"
                            value={replyComment}
                            onChange={(e) => setReplyComment(e.target.value)}
                            placeholder="Explain updated receipts or line-item adjustments..."
                            className="w-full px-3 py-2 rounded-lg border border-amber-300 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                    </div>
                )}
            </div>

            {/* Line Items Section */}
            <div className="space-y-4 mb-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                        <h2 className="text-base font-extrabold text-slate-900">
                            Expense Line Items ({lines.length})
                        </h2>
                        <p className="text-xs text-slate-500">
                            Mileage ({allowMileage ? `Approved @ ${mileageRate}/${mileageUnit}` : "Locked by Policy"}) &bull;{" "}
                            Per Diem ({allowPerDiem ? `Approved @ ${perDiemRate}/day` : "Locked by Policy"})
                        </p>
                        {(meta.allowanceProfile?.policies || []).length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mt-2">
                                {meta.allowanceProfile.policies.map((pol) => (
                                    <span
                                        key={pol.id}
                                        className="inline-flex flex-wrap items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200 text-[11px] font-semibold max-w-full"
                                    >
                                        <span>{pol.name}:</span>
                                        <span>
                                            {formatMoney(pol.remaining_amount, pol.currency || meta.baseCurrency)} left
                                        </span>
                                        {pol.per_transaction_limit !== null && pol.per_transaction_limit !== undefined && (
                                            <span className="text-blue-600">
                                                (Max {formatMoney(pol.per_transaction_limit, pol.currency || meta.baseCurrency)}/tx)
                                            </span>
                                        )}
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={() =>
                            setLines((prev) => [
                                ...prev,
                                makeEmptyLine(meta.baseCurrency, activeCategories[0]?.id ? String(activeCategories[0].id) : "")
                            ])
                        }
                        className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer flex items-center gap-2"
                    >
                        <i className="fa-solid fa-plus"></i>
                        <span>Add Expense Line</span>
                    </button>
                </div>

                {lines.map((line, index) => {
                    const projectTasks = (meta.tasks || []).filter(
                        (t) => line.project_id && Number(t.project_id) === Number(line.project_id)
                    );
                    const lineEval = evaluationByTempId.get(line.tempId) || {
                        dateError: "",
                        amountError: "",
                        fxError: "",
                        hasInvalidNumber: false,
                        hasValidationError: false,
                        baseAmount: 0,
                        warnings: [],
                        isOverLimit: false
                    };
                    const baseAmt = lineEval.baseAmount;

                    return (
                        <div
                            key={line.tempId}
                            className={`bg-white border rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4 min-w-0 ${
                                lineEval.hasValidationError
                                    ? "border-rose-300 ring-1 ring-rose-200"
                                    : lineEval.isOverLimit
                                    ? "border-amber-300 ring-1 ring-amber-200"
                                    : "border-slate-200"
                            }`}
                        >
                            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                                <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
                                    <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-mono text-xs font-extrabold shrink-0">
                                        Line #{index + 1}
                                    </span>
                                    <select
                                        value={line.line_type}
                                        onChange={(e) => updateLine(line.tempId, { line_type: e.target.value })}
                                        className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-bold bg-white min-w-0 max-w-full"
                                    >
                                        <option value="STANDARD">Standard Expense</option>
                                        <option value="MILEAGE" disabled={!allowMileage}>
                                            Mileage {!allowMileage ? "(Policy Approval Required)" : `(${mileageRate}/${mileageUnit})`}
                                        </option>
                                        <option value="PER_DIEM" disabled={!allowPerDiem}>
                                            Per Diem {!allowPerDiem ? "(Policy Approval Required)" : `(${perDiemRate}/day)`}
                                        </option>
                                    </select>
                                    {lineEval.isOverLimit && (
                                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-bold flex items-center gap-1">
                                            <i className="fa-solid fa-triangle-exclamation"></i>
                                            Policy Breach
                                        </span>
                                    )}
                                </div>

                                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                                    {lineEval.dateError && (
                                        <span className="px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold">
                                            Future Date Blocked
                                        </span>
                                    )}
                                    {lineEval.hasInvalidNumber ? (
                                        <span className="px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold">
                                            Invalid Amount
                                        </span>
                                    ) : (
                                        <span className="text-xs font-bold text-slate-700">
                                            Base: {formatMoney(baseAmt, meta.baseCurrency)}
                                        </span>
                                    )}
                                    {lines.length > 1 && (
                                        <button
                                            type="button"
                                            onClick={() => setLines((prev) => prev.filter((x) => x.tempId !== line.tempId))}
                                            className="text-xs font-bold text-rose-600 hover:text-rose-700 cursor-pointer"
                                        >
                                            <i className="fa-solid fa-trash"></i>
                                        </button>
                                    )}
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                                <div className="min-w-0">
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Expense Date *</label>
                                    <input
                                        type="date"
                                        max={maxExpenseDate}
                                        value={line.expense_date}
                                        onChange={(e) => updateLine(line.tempId, { expense_date: e.target.value })}
                                        className={`w-full min-w-0 px-3 py-2 rounded-xl border text-xs ${
                                            lineEval.dateError
                                                ? "border-rose-500 bg-rose-50/40 text-rose-700 focus:outline-none focus:ring-2 focus:ring-rose-500"
                                                : "border-slate-300"
                                        }`}
                                    />
                                    {lineEval.dateError && (
                                        <p className="text-[11px] font-bold text-rose-600 mt-1">
                                            <i className="fa-solid fa-circle-exclamation mr-1"></i>
                                            {lineEval.dateError}
                                        </p>
                                    )}
                                </div>

                                <div className="min-w-0">
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Category *</label>
                                    <select
                                        value={line.category_id}
                                        onChange={(e) => updateLine(line.tempId, { category_id: e.target.value })}
                                        className="w-full min-w-0 max-w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                                    >
                                        <option value="">Select Category</option>
                                        {activeCategories.map((cat) => (
                                            <option key={cat.id} value={cat.id}>
                                                {cat.name} ({cat.code})
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div className="min-w-0">
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Project (Optional)</label>
                                    <select
                                        value={line.project_id}
                                        onChange={(e) => updateLine(line.tempId, { project_id: e.target.value })}
                                        className="w-full min-w-0 max-w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                                    >
                                        <option value="">No Project</option>
                                        {(meta.projects || []).map((p) => (
                                            <option key={p.id} value={p.id}>
                                                {p.code} — {p.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div className="min-w-0">
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Task (Optional)</label>
                                    <select
                                        value={line.task_id}
                                        disabled={!line.project_id}
                                        onChange={(e) => updateLine(line.tempId, { task_id: e.target.value })}
                                        className="w-full min-w-0 max-w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white disabled:bg-slate-100"
                                    >
                                        <option value="">{line.project_id ? "Select Task" : "Select project first"}</option>
                                        {projectTasks.map((t) => (
                                            <option key={t.id} value={t.id}>
                                                {t.task_code} — {t.title}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            {line.line_type === "MILEAGE" ? (
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 p-3.5 rounded-xl bg-blue-50/50 border border-blue-200/80">
                                    <div className="min-w-0">
                                        <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                                            Distance ({mileageUnit}) *
                                        </label>
                                        <input
                                            type="number"
                                            min="0.1"
                                            step="0.1"
                                            value={line.distance_units}
                                            onChange={(e) => updateLine(line.tempId, { distance_units: e.target.value })}
                                            placeholder="e.g. 42.5"
                                            className={`w-full min-w-0 px-3 py-2 rounded-xl border bg-white text-xs ${
                                                lineEval.amountError ? "border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500" : "border-slate-300"
                                            }`}
                                        />
                                        {lineEval.amountError && (
                                            <p className="text-[11px] font-bold text-rose-600 mt-1">{lineEval.amountError}</p>
                                        )}
                                    </div>
                                    <div className="min-w-0">
                                        <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Origin</label>
                                        <input
                                            type="text"
                                            value={line.origin_location}
                                            onChange={(e) => updateLine(line.tempId, { origin_location: e.target.value })}
                                            placeholder="Office HQ"
                                            className="w-full min-w-0 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
                                        />
                                    </div>
                                    <div className="min-w-0">
                                        <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Destination</label>
                                        <input
                                            type="text"
                                            value={line.destination_location}
                                            onChange={(e) => updateLine(line.tempId, { destination_location: e.target.value })}
                                            placeholder="Client Site"
                                            className="w-full min-w-0 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
                                        />
                                    </div>
                                    <div className="min-w-0">
                                        <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                                            Computed ({meta.baseCurrency})
                                        </label>
                                        <input
                                            type="text"
                                            readOnly
                                            value={line.amount || "0.00"}
                                            className="w-full min-w-0 px-3 py-2 rounded-xl border border-slate-200 bg-slate-100 text-xs font-extrabold"
                                        />
                                    </div>
                                </div>
                            ) : line.line_type === "PER_DIEM" ? (
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 p-3.5 rounded-xl bg-indigo-50/50 border border-indigo-200/80">
                                    <div className="min-w-0">
                                        <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Number of Days *</label>
                                        <input
                                            type="number"
                                            min="0.5"
                                            step="0.5"
                                            value={line.per_diem_days}
                                            onChange={(e) => updateLine(line.tempId, { per_diem_days: e.target.value })}
                                            placeholder="e.g. 3"
                                            className={`w-full min-w-0 px-3 py-2 rounded-xl border bg-white text-xs ${
                                                lineEval.amountError ? "border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500" : "border-slate-300"
                                            }`}
                                        />
                                        {lineEval.amountError && (
                                            <p className="text-[11px] font-bold text-rose-600 mt-1">{lineEval.amountError}</p>
                                        )}
                                    </div>
                                    <div className="min-w-0">
                                        <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Approved Daily Rate</label>
                                        <input
                                            type="text"
                                            readOnly
                                            value={`${meta.baseCurrency} ${perDiemRate.toFixed(2)} / day`}
                                            className="w-full min-w-0 px-3 py-2 rounded-xl border border-slate-200 bg-slate-100 text-xs font-semibold"
                                        />
                                    </div>
                                    <div className="min-w-0">
                                        <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Computed Total</label>
                                        <input
                                            type="text"
                                            readOnly
                                            value={`${meta.baseCurrency} ${line.amount || "0.00"}`}
                                            className="w-full min-w-0 px-3 py-2 rounded-xl border border-slate-200 bg-slate-100 text-xs font-extrabold"
                                        />
                                    </div>
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                                    <div className="min-w-0">
                                        <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Merchant / Vendor</label>
                                        <input
                                            type="text"
                                            value={line.merchant_name}
                                            onChange={(e) => updateLine(line.tempId, { merchant_name: e.target.value })}
                                            placeholder="e.g. Uber, Hilton, AWS"
                                            className="w-full min-w-0 px-3 py-2 rounded-xl border border-slate-300 text-xs"
                                        />
                                    </div>
                                    <div className="min-w-0">
                                        <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Currency</label>
                                        <select
                                            value={line.currency}
                                            onChange={(e) => updateLine(line.tempId, { currency: e.target.value })}
                                            className="w-full min-w-0 max-w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                                        >
                                            {(meta.currencies || []).map((cur) => (
                                                <option key={cur} value={cur}>{cur}</option>
                                            ))}
                                        </select>
                                    </div>
                                    <div className="min-w-0">
                                        <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Amount *</label>
                                        <input
                                            type="number"
                                            min="0.01"
                                            step="0.01"
                                            value={line.amount}
                                            onChange={(e) => updateLine(line.tempId, { amount: e.target.value })}
                                            placeholder="0.00"
                                            className={`w-full min-w-0 px-3 py-2 rounded-xl border text-xs font-bold ${
                                                lineEval.amountError
                                                    ? "border-rose-500 bg-rose-50/40 text-rose-700 focus:outline-none focus:ring-2 focus:ring-rose-500"
                                                    : "border-slate-300"
                                            }`}
                                        />
                                        {lineEval.amountError && (
                                            <p className="text-[11px] font-bold text-rose-600 mt-1">
                                                <i className="fa-solid fa-circle-exclamation mr-1"></i>
                                                {lineEval.amountError}
                                            </p>
                                        )}
                                    </div>
                                    <div className="min-w-0">
                                        <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                                            FX Rate (to {meta.baseCurrency})
                                        </label>
                                        <input
                                            type="number"
                                            min="0.000001"
                                            step="0.000001"
                                            value={line.fx_rate}
                                            onChange={(e) => updateLine(line.tempId, { fx_rate: e.target.value })}
                                            className={`w-full min-w-0 px-3 py-2 rounded-xl border text-xs font-mono ${
                                                lineEval.fxError
                                                    ? "border-rose-500 bg-rose-50/40 text-rose-700 focus:outline-none focus:ring-2 focus:ring-rose-500"
                                                    : "border-slate-300"
                                            }`}
                                        />
                                        {lineEval.fxError && (
                                            <p className="text-[11px] font-bold text-rose-600 mt-1">{lineEval.fxError}</p>
                                        )}
                                    </div>
                                </div>
                            )}

                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-center">
                                <div className="lg:col-span-6 min-w-0">
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Description *</label>
                                    <input
                                        type="text"
                                        value={line.description}
                                        onChange={(e) => updateLine(line.tempId, { description: e.target.value })}
                                        placeholder="Describe the expense item..."
                                        className="w-full min-w-0 px-3 py-2 rounded-xl border border-slate-300 text-xs"
                                    />
                                </div>
                                <div className="lg:col-span-2 lg:pt-4 min-w-0">
                                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={line.is_billable}
                                            onChange={(e) => updateLine(line.tempId, { is_billable: e.target.checked })}
                                            className="w-4 h-4 rounded text-blue-600"
                                        />
                                        <span>Billable to Client</span>
                                    </label>
                                </div>
                                <div className="lg:col-span-4 min-w-0">
                                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                                        Receipt Attachment (JPG, PNG, PDF)
                                    </label>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <label className="px-3 py-2 rounded-xl border border-dashed border-blue-400 bg-blue-50/50 hover:bg-blue-50 text-blue-700 text-xs font-bold cursor-pointer flex items-center gap-1.5">
                                            <i className={`fa-solid ${uploadingLineId === line.tempId ? "fa-spinner fa-spin" : "fa-cloud-arrow-up"}`}></i>
                                            <span>{uploadingLineId === line.tempId ? "Uploading..." : "Attach Receipt"}</span>
                                            <input
                                                type="file"
                                                accept=".jpg,.jpeg,.png,.webp,.gif,.pdf"
                                                className="hidden"
                                                onChange={(e) => {
                                                    const f = e.target.files?.[0];
                                                    if (f) handleUploadReceipt(line.tempId, f);
                                                    e.target.value = "";
                                                }}
                                            />
                                        </label>

                                        {line.receipts.map((rec, rIdx) => (
                                            <div key={rec.id} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-[11px]">
                                                <button
                                                    type="button"
                                                    onClick={() => setPreviewModal({ receipts: line.receipts, initialIndex: rIdx, lineItem: line })}
                                                    className="font-semibold text-blue-700 hover:underline truncate max-w-[130px] cursor-pointer"
                                                >
                                                    {rec.file_name}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveReceipt(line.tempId, rec.id)}
                                                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                                >
                                                    <i className="fa-solid fa-xmark"></i>
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                    {line.duplicateMatches.length > 0 && (
                                        <p className="text-[11px] font-bold text-rose-600 mt-1">
                                            <i className="fa-solid fa-triangle-exclamation mr-1"></i>
                                            Duplicate match: {line.duplicateMatches.map((m) => m.claim_code || `Claim #${m.claim_id}`).join(", ")}
                                        </p>
                                    )}
                                </div>
                            </div>

                            {lineEval.warnings.length > 0 && (
                                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
                                    <i className="fa-solid fa-triangle-exclamation text-amber-600 mt-0.5 shrink-0"></i>
                                    <div>
                                        <p className="font-bold">
                                            {lineEval.isOverLimit ? "Allowance / Policy Breach Warning" : "Policy Requirement Notice"}
                                        </p>
                                        <p className="mt-0.5 text-amber-800">{lineEval.warnings.join(" • ")}</p>
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            {/* Pre-Submit Policy Breach / Validation Warnings Summary */}
            {policyAlerts.length > 0 && (
                <div className="mb-5 p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-start gap-3">
                    <i className="fa-solid fa-triangle-exclamation text-amber-600 text-base mt-0.5 shrink-0"></i>
                    <div className="flex-1 min-w-0 break-words">
                        <p className="font-extrabold">
                            {hasPolicyBreach ? "Policy Breach Detected Before Submit" : "Policy Warnings Detected"}
                        </p>
                        <ul className="mt-1 space-y-0.5 list-disc list-inside text-amber-800">
                            {policyAlerts.map((alert) => (
                                <li key={alert.tempId}>
                                    <span className="font-bold">Line #{alert.lineNum}:</span> {alert.warnings.join("; ")}
                                </li>
                            ))}
                        </ul>
                        <p className="mt-1.5 text-[11px] text-amber-700 font-medium">
                            Submitting this claim will attach a policy breach flag for Manager &amp; Finance review.
                        </p>
                    </div>
                </div>
            )}

            {/* Footer Totals & Submit Bar */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 min-w-0">
                <div className="min-w-0">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Claim Total ({meta.baseCurrency})</span>
                    <div className="text-2xl font-black text-slate-900">{formatMoney(totalBaseAmount, meta.baseCurrency)}</div>
                    {hasInvalidLineErrors && (
                        <p className="text-[11px] font-bold text-rose-600 mt-0.5">
                            {hasInvalidLineNumbers
                                ? "Fix invalid or negative line amounts and dates before saving or submitting."
                                : "Fix future or invalid expense dates before saving or submitting."}
                        </p>
                    )}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleSave(false)}
                        className="px-5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                        Save as Draft
                    </button>
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleSave(true)}
                        className="px-6 py-2.5 rounded-xl bg-[#0056cf] hover:bg-[#0044a8] text-white text-xs font-bold shadow-md shadow-blue-600/20 cursor-pointer disabled:opacity-50 flex items-center gap-2"
                    >
                        <i className="fa-solid fa-paper-plane"></i>
                        <span>{claimStatus === "CLARIFICATION_REQUESTED" ? "Save & Resubmit" : "Submit for Approval"}</span>
                    </button>
                </div>
            </div>

            {policyConfirmOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full p-6 space-y-4">
                        <div className="flex items-start gap-3">
                            <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center shrink-0 text-lg">
                                <i className="fa-solid fa-triangle-exclamation"></i>
                            </div>
                            <div>
                                <h3 className="text-base font-extrabold text-slate-900">
                                    {hasPolicyBreach ? "Confirm Submit Above Allowance?" : "Confirm Submit with Policy Notice?"}
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    One or more line items trigger a company expense policy warning:
                                </p>
                            </div>
                        </div>

                        <div className="max-h-48 overflow-y-auto rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-1.5 text-xs text-amber-900">
                            {policyAlerts.map((alert) => (
                                <div key={alert.tempId}>
                                    <span className="font-bold">Line #{alert.lineNum}:</span> {alert.warnings.join("; ")}
                                </div>
                            ))}
                        </div>

                        <div className="flex items-center justify-end gap-2.5 pt-2">
                            <button
                                type="button"
                                onClick={() => setPolicyConfirmOpen(false)}
                                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                            >
                                Go Back &amp; Edit
                            </button>
                            <button
                                type="button"
                                disabled={saving}
                                onClick={async () => {
                                    setPolicyConfirmOpen(false);
                                    await executeSave(true);
                                }}
                                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                                Submit with Policy Flag
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {previewModal && (
                <ReceiptViewerModal
                    receipts={previewModal.receipts}
                    initialIndex={previewModal.initialIndex}
                    lineItem={previewModal.lineItem}
                    baseCurrency={meta.baseCurrency}
                    onClose={() => setPreviewModal(null)}
                />
            )}
        </div>
    );
}
