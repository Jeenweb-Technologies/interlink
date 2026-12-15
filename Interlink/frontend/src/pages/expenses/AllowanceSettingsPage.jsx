import React, { useEffect, useState, useCallback } from "react";
import toast from "react-hot-toast";
import {
    getExpenseMetadata,
    getExpenseSettingsBundle,
    updateGeneralExpenseSettings,
    saveExpenseCategory,
    deleteExpenseCategory,
    saveAllowancePolicy,
    deleteAllowancePolicy,
    saveApprovalRule,
    deleteApprovalRule,
    saveFxRate,
    deleteFxRate
} from "../../api/expenseApi";
import { ExpenseSubNav } from "../../components/expenses/ExpenseBadges";

export default function AllowanceSettingsPage() {
    const [activeTab, setActiveTab] = useState("policies"); // policies | categories | rules | general
    const [loading, setLoading] = useState(true);
    const [meta, setMeta] = useState({ departments: [], userTypes: [], users: [], currencies: ["INR", "USD", "EUR", "GBP", "AED", "SGD", "CAD", "AUD"] });
    const [bundle, setBundle] = useState({
        settings: {},
        categories: [],
        policies: [],
        approvalRules: [],
        fxRates: []
    });

    const [generalForm, setGeneralForm] = useState({
        block_duplicate_receipts: false,
        require_finance_review: true,
        sync_project_actual_cost: true,
        mileage_unit: "KM",
        default_mileage_rate: "12.0000",
        default_per_diem_rate: "1500.00"
    });

    const [catForm, setCatForm] = useState(null);
    const [polForm, setPolForm] = useState(null);
    const [ruleForm, setRuleForm] = useState(null);
    const [fxForm, setFxForm] = useState({ from_currency: "USD", to_currency: "INR", rate: "84.00" });

    const loadAll = useCallback(async () => {
        setLoading(true);
        try {
            const [mRes, bRes] = await Promise.all([getExpenseMetadata(), getExpenseSettingsBundle()]);
            if (mRes.data?.data) setMeta(mRes.data.data);
            if (bRes.data?.data) {
                const d = bRes.data.data;
                setBundle(d);
                if (d.settings) {
                    setGeneralForm({
                        block_duplicate_receipts: Boolean(d.settings.block_duplicate_receipts),
                        require_finance_review: Boolean(d.settings.require_finance_review),
                        sync_project_actual_cost: Boolean(d.settings.sync_project_actual_cost),
                        mileage_unit: d.settings.mileage_unit || "KM",
                        default_mileage_rate: String(d.settings.default_mileage_rate ?? "12.0000"),
                        default_per_diem_rate: String(d.settings.default_per_diem_rate ?? "1500.00")
                    });
                }
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to load allowance settings");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadAll();
    }, [loadAll]);

    const handleSaveGeneral = async (e) => {
        e.preventDefault();
        try {
            await updateGeneralExpenseSettings(generalForm);
            toast.success("General expense settings saved");
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save settings");
        }
    };

    const handleSaveCategory = async (e) => {
        e.preventDefault();
        try {
            await saveExpenseCategory(catForm);
            toast.success("Category saved");
            setCatForm(null);
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save category");
        }
    };

    const handleSavePolicy = async (e) => {
        e.preventDefault();
        try {
            await saveAllowancePolicy(polForm);
            toast.success("Allowance policy saved");
            setPolForm(null);
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save policy");
        }
    };

    const handleSaveRule = async (e) => {
        e.preventDefault();
        try {
            await saveApprovalRule(ruleForm);
            toast.success("Approval chain rule saved");
            setRuleForm(null);
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save approval rule");
        }
    };

    const handleAddFx = async (e) => {
        e.preventDefault();
        try {
            await saveFxRate(fxForm);
            toast.success("FX rate saved");
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save FX rate");
        }
    };

    return (
        <div className="w-full max-w-7xl mx-auto py-6 sm:py-8 px-4 sm:px-6 lg:px-8 bg-[#F6F8FB] min-h-full">
            <div className="mb-6">
                <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight">Allowance &amp; Policy Settings</h1>
                <p className="text-xs sm:text-sm text-[#5B6573] mt-0.5">
                    Configure expense categories, employee allowance limits, eligibility targeting, mileage/per-diem rates, and approval chains.
                </p>
            </div>

            <ExpenseSubNav />

            {/* Sub-tabs */}
            <div className="flex flex-wrap gap-2 mb-6">
                {[
                    { key: "policies", label: "Allowance Policies & Eligibility", icon: "fa-solid fa-shield-halved" },
                    { key: "categories", label: "Expense Categories & GL Codes", icon: "fa-solid fa-tags" },
                    { key: "rules", label: "Approval Chain Rules", icon: "fa-solid fa-diagram-next" },
                    { key: "general", label: "General & FX Rates", icon: "fa-solid fa-coins" }
                ].map((t) => (
                    <button
                        key={t.key}
                        type="button"
                        onClick={() => setActiveTab(t.key)}
                        className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-2 border ${
                            activeTab === t.key
                                ? "bg-slate-900 text-white border-slate-900"
                                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                        }`}
                    >
                        <i className={t.icon}></i>
                        <span>{t.label}</span>
                    </button>
                ))}
            </div>

            {loading ? (
                <div className="p-10 text-center text-sm text-slate-400">Loading settings...</div>
            ) : (
                <>
                    {/* TAB 1: ALLOWANCE POLICIES & ELIGIBILITY */}
                    {activeTab === "policies" && (
                        <div className="space-y-4">
                            <div className="flex justify-between items-center">
                                <h2 className="text-base font-extrabold text-slate-900">Allowance Policies ({bundle.policies.length})</h2>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setPolForm({
                                            name: "",
                                            description: "",
                                            category_id: "",
                                            currency: meta.baseCurrency || "INR",
                                            period_type: "MONTHLY",
                                            limit_amount: "25000",
                                            per_transaction_limit: "10000",
                                            allow_mileage: false,
                                            mileage_rate_per_unit: generalForm.default_mileage_rate,
                                            mileage_unit: generalForm.mileage_unit,
                                            allow_per_diem: false,
                                            per_diem_daily_rate: generalForm.default_per_diem_rate,
                                            require_receipt_above: "500",
                                            is_active: true,
                                            eligibility: [{ target_type: "ALL", target_id: null, target_text: "All Employees", override_limit_amount: "" }]
                                        })
                                    }
                                    className="px-4 py-2 rounded-xl bg-[#0056cf] text-white text-xs font-bold cursor-pointer"
                                >
                                    + New Allowance Policy
                                </button>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {bundle.policies.map((p) => (
                                    <div key={p.id} className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-3">
                                        <div className="flex items-start justify-between gap-2">
                                            <div>
                                                <h3 className="text-sm font-extrabold text-slate-900">{p.name}</h3>
                                                <p className="text-xs text-slate-500">{p.description || "No description"}</p>
                                            </div>
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${p.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                                                {p.is_active ? "Active" : "Inactive"}
                                            </span>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-3 rounded-xl border border-slate-100">
                                            <div><span className="text-slate-400">Category:</span> <strong className="text-slate-800">{p.category_name || "All"}</strong></div>
                                            <div><span className="text-slate-400">Period Cap:</span> <strong className="text-slate-800">{p.currency} {p.limit_amount} ({p.period_type})</strong></div>
                                            <div><span className="text-slate-400">Mileage:</span> <strong>{p.allow_mileage ? `Approved (${p.mileage_rate_per_unit}/${p.mileage_unit})` : "Disabled"}</strong></div>
                                            <div><span className="text-slate-400">Per-Diem:</span> <strong>{p.allow_per_diem ? `Approved (${p.per_diem_daily_rate}/day)` : "Disabled"}</strong></div>
                                        </div>

                                        <div className="flex flex-wrap gap-1.5">
                                            {(p.eligibility || []).map((el, i) => (
                                                <span key={i} className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">
                                                    {el.target_type}: {el.target_text || `#${el.target_id}`}
                                                    {el.override_limit_amount ? ` (Override: ${el.override_limit_amount})` : ""}
                                                </span>
                                            ))}
                                        </div>

                                        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                                            <button
                                                type="button"
                                                onClick={() => setPolForm({ ...p, category_id: p.category_id ? String(p.category_id) : "", eligibility: p.eligibility?.length ? p.eligibility : [{ target_type: "ALL", target_id: null, target_text: "All Employees" }] })}
                                                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
                                            >
                                                Edit
                                            </button>
                                            <button
                                                type="button"
                                                onClick={async () => {
                                                    if (!window.confirm(`Delete policy "${p.name}"?`)) return;
                                                    await deleteAllowancePolicy(p.id);
                                                    toast.success("Policy deleted");
                                                    loadAll();
                                                }}
                                                className="px-3 py-1.5 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                                            >
                                                Delete
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* TAB 2: CATEGORIES */}
                    {activeTab === "categories" && (
                        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4">
                            <div className="flex justify-between items-center">
                                <h2 className="text-base font-extrabold text-slate-900">Expense Categories &amp; GL Accounts</h2>
                                <button
                                    type="button"
                                    onClick={() => setCatForm({ name: "", code: "", gl_account_code: "", description: "", category_type: "STANDARD", requires_receipt: true, receipt_threshold_amount: "0", default_per_transaction_limit: "", is_active: true })}
                                    className="px-4 py-2 rounded-xl bg-[#0056cf] text-white text-xs font-bold cursor-pointer"
                                >
                                    + Add Category
                                </button>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                    <thead className="org-themed-thead bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                                        <tr>
                                            <th className="px-4 py-3">Category</th>
                                            <th className="px-4 py-3">Code / GL</th>
                                            <th className="px-4 py-3">Type</th>
                                            <th className="px-4 py-3">Receipt Rule</th>
                                            <th className="px-4 py-3">Txn Limit</th>
                                            <th className="px-4 py-3">Status</th>
                                            <th className="px-4 py-3 text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {bundle.categories.map((c) => (
                                            <tr key={c.id}>
                                                <td className="px-4 py-3 font-bold text-slate-800">{c.name}</td>
                                                <td className="px-4 py-3 font-mono text-slate-600">{c.code} / GL-{c.gl_account_code || "—"}</td>
                                                <td className="px-4 py-3">{c.category_type}</td>
                                                <td className="px-4 py-3">{c.requires_receipt ? `Required (>= ${c.receipt_threshold_amount})` : "Optional"}</td>
                                                <td className="px-4 py-3">{c.default_per_transaction_limit || "Unlimited"}</td>
                                                <td className="px-4 py-3">{c.is_active ? "Active" : "Inactive"}</td>
                                                <td className="px-4 py-3 text-right space-x-2">
                                                    <button type="button" onClick={() => setCatForm({ ...c, requires_receipt: Boolean(c.requires_receipt), is_active: Boolean(c.is_active) })} className="text-blue-600 font-bold cursor-pointer">Edit</button>
                                                    <button type="button" onClick={async () => { await deleteExpenseCategory(c.id); toast.success("Category deactivated"); loadAll(); }} className="text-rose-600 font-bold cursor-pointer">Deactivate</button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    {/* TAB 3: APPROVAL RULES */}
                    {activeTab === "rules" && (
                        <div className="space-y-4">
                            <div className="flex justify-between items-center">
                                <h2 className="text-base font-extrabold text-slate-900">Approval Chain Rules ({bundle.approvalRules.length})</h2>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setRuleForm({
                                            name: "",
                                            description: "",
                                            priority_order: 50,
                                            is_active: true,
                                            conditions_json: { min_amount: 0, max_amount: "", department_ids: [], project_linked: false, out_of_policy_only: false },
                                            steps_json: [
                                                { step_order: 1, approver_type: "REPORTING_MANAGER", label: "Reporting Manager", fallback_to_dept_head: true },
                                                { step_order: 2, approver_type: "FINANCE_REVIEWER", label: "Finance Review" }
                                            ]
                                        })
                                    }
                                    className="px-4 py-2 rounded-xl bg-[#0056cf] text-white text-xs font-bold cursor-pointer"
                                >
                                    + New Approval Rule
                                </button>
                            </div>

                            <div className="space-y-3">
                                {bundle.approvalRules.map((r) => (
                                    <div key={r.id} className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
                                        <div className="space-y-1.5">
                                            <div className="flex items-center gap-2">
                                                <span className="px-2 py-0.5 rounded bg-slate-900 text-white text-[10px] font-mono font-bold">P{r.priority_order}</span>
                                                <h3 className="text-sm font-extrabold text-slate-900">{r.name}</h3>
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${r.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                                                    {r.is_active ? "Active" : "Inactive"}
                                                </span>
                                            </div>
                                            <p className="text-xs text-slate-500">{r.description}</p>
                                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                                {(r.steps_json || []).map((st, idx) => (
                                                    <React.Fragment key={idx}>
                                                        <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 text-[11px] font-bold">
                                                            {idx + 1}. {st.label || st.approver_type}
                                                        </span>
                                                        {idx < r.steps_json.length - 1 && <i className="fa-solid fa-arrow-right text-[10px] text-slate-400"></i>}
                                                    </React.Fragment>
                                                ))}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0">
                                            <button type="button" onClick={() => setRuleForm(r)} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold cursor-pointer">Edit</button>
                                            <button type="button" onClick={async () => { await deleteApprovalRule(r.id); toast.success("Rule deleted"); loadAll(); }} className="px-3 py-1.5 rounded-lg text-rose-600 text-xs font-bold cursor-pointer">Delete</button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* TAB 4: GENERAL & FX RATES */}
                    {activeTab === "general" && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                            <form onSubmit={handleSaveGeneral} className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
                                <h2 className="text-base font-extrabold text-slate-900">Company Expense Controls</h2>
                                <div className="space-y-2.5 text-xs">
                                    <label className="flex items-center gap-2.5 cursor-pointer font-semibold text-slate-700">
                                        <input type="checkbox" checked={generalForm.block_duplicate_receipts} onChange={(e) => setGeneralForm({ ...generalForm, block_duplicate_receipts: e.target.checked })} className="w-4 h-4 rounded" />
                                        <span>Block submission when duplicate receipt hash is detected (otherwise warn &amp; allow Finance override)</span>
                                    </label>
                                    <label className="flex items-center gap-2.5 cursor-pointer font-semibold text-slate-700">
                                        <input type="checkbox" checked={generalForm.require_finance_review} onChange={(e) => setGeneralForm({ ...generalForm, require_finance_review: e.target.checked })} className="w-4 h-4 rounded" />
                                        <span>Always include Finance Review stage before final payout approval</span>
                                    </label>
                                    <label className="flex items-center gap-2.5 cursor-pointer font-semibold text-slate-700">
                                        <input type="checkbox" checked={generalForm.sync_project_actual_cost} onChange={(e) => setGeneralForm({ ...generalForm, sync_project_actual_cost: e.target.checked })} className="w-4 h-4 rounded" />
                                        <span>Automatically roll up approved project expenses into Project Actual Cost</span>
                                    </label>
                                </div>
                                <div className="grid grid-cols-3 gap-3">
                                    <div>
                                        <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Mileage Unit</label>
                                        <select value={generalForm.mileage_unit} onChange={(e) => setGeneralForm({ ...generalForm, mileage_unit: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white">
                                            <option value="KM">KM</option>
                                            <option value="MILE">MILE</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Default Mileage Rate</label>
                                        <input type="number" step="0.0001" value={generalForm.default_mileage_rate} onChange={(e) => setGeneralForm({ ...generalForm, default_mileage_rate: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Default Per-Diem</label>
                                        <input type="number" step="0.01" value={generalForm.default_per_diem_rate} onChange={(e) => setGeneralForm({ ...generalForm, default_per_diem_rate: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                                    </div>
                                </div>
                                <button type="submit" className="px-5 py-2.5 rounded-xl bg-[#0056cf] text-white text-xs font-bold cursor-pointer">
                                    Save Controls
                                </button>
                            </form>

                            <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
                                <h2 className="text-base font-extrabold text-slate-900">Exchange Rates (FX)</h2>
                                <form onSubmit={handleAddFx} className="grid grid-cols-4 gap-2">
                                    <select value={fxForm.from_currency} onChange={(e) => setFxForm({ ...fxForm, from_currency: e.target.value })} className="px-2.5 py-2 rounded-xl border border-slate-300 text-xs bg-white">
                                        {(meta.currencies || []).map((c) => <option key={c} value={c}>{c}</option>)}
                                    </select>
                                    <select value={fxForm.to_currency} onChange={(e) => setFxForm({ ...fxForm, to_currency: e.target.value })} className="px-2.5 py-2 rounded-xl border border-slate-300 text-xs bg-white">
                                        {(meta.currencies || []).map((c) => <option key={c} value={c}>{c}</option>)}
                                    </select>
                                    <input type="number" step="0.000001" value={fxForm.rate} onChange={(e) => setFxForm({ ...fxForm, rate: e.target.value })} className="px-2.5 py-2 rounded-xl border border-slate-300 text-xs" placeholder="Rate" />
                                    <button type="submit" className="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer">Add Rate</button>
                                </form>

                                <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto text-xs">
                                    {bundle.fxRates.map((fx) => (
                                        <div key={fx.id} className="py-2 flex items-center justify-between">
                                            <span className="font-mono font-bold text-slate-800">
                                                1 {fx.from_currency} = {Number(fx.rate)} {fx.to_currency}
                                            </span>
                                            <button type="button" onClick={async () => { await deleteFxRate(fx.id); loadAll(); }} className="text-rose-600 font-bold cursor-pointer">
                                                Remove
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}
                </>
            )}

            {/* Category Modal */}
            {catForm && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
                    <form onSubmit={handleSaveCategory} className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
                        <h3 className="text-base font-extrabold text-slate-900">{catForm.id ? "Edit Category" : "New Expense Category"}</h3>
                        <div className="grid grid-cols-2 gap-3 text-xs">
                            <input type="text" required placeholder="Category Name" value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300" />
                            <input type="text" required placeholder="Code (e.g. TRV)" value={catForm.code} onChange={(e) => setCatForm({ ...catForm, code: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 uppercase" />
                            <input type="text" placeholder="GL Account (e.g. 6110)" value={catForm.gl_account_code || ""} onChange={(e) => setCatForm({ ...catForm, gl_account_code: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300" />
                            <select value={catForm.category_type} onChange={(e) => setCatForm({ ...catForm, category_type: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 bg-white">
                                <option value="STANDARD">STANDARD</option>
                                <option value="MILEAGE">MILEAGE</option>
                                <option value="PER_DIEM">PER_DIEM</option>
                            </select>
                            <input type="number" step="0.01" placeholder="Receipt Threshold" value={catForm.receipt_threshold_amount} onChange={(e) => setCatForm({ ...catForm, receipt_threshold_amount: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300" />
                            <input type="number" step="0.01" placeholder="Max Per-Txn Limit" value={catForm.default_per_transaction_limit || ""} onChange={(e) => setCatForm({ ...catForm, default_per_transaction_limit: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300" />
                        </div>
                        <label className="flex items-center gap-2 text-xs font-semibold">
                            <input type="checkbox" checked={catForm.requires_receipt} onChange={(e) => setCatForm({ ...catForm, requires_receipt: e.target.checked })} />
                            <span>Requires Receipt Attachment</span>
                        </label>
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setCatForm(null)} className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer">Cancel</button>
                            <button type="submit" className="px-5 py-2 rounded-xl bg-[#0056cf] text-white text-xs font-bold cursor-pointer">Save</button>
                        </div>
                    </form>
                </div>
            )}

            {/* Policy Modal */}
            {polForm && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
                    <form onSubmit={handleSavePolicy} className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-2xl">
                        <h3 className="text-base font-extrabold text-slate-900">{polForm.id ? "Edit Allowance Policy" : "New Allowance Policy"}</h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                            <input type="text" required placeholder="Policy Name" value={polForm.name} onChange={(e) => setPolForm({ ...polForm, name: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 sm:col-span-2" />
                            <select value={polForm.category_id} onChange={(e) => setPolForm({ ...polForm, category_id: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 bg-white">
                                <option value="">All Categories (General)</option>
                                {bundle.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                            <select value={polForm.period_type} onChange={(e) => setPolForm({ ...polForm, period_type: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 bg-white">
                                <option value="PER_CLAIM">PER CLAIM</option>
                                <option value="DAILY">DAILY</option>
                                <option value="MONTHLY">MONTHLY</option>
                                <option value="QUARTERLY">QUARTERLY</option>
                                <option value="YEARLY">YEARLY</option>
                            </select>
                            <input type="number" step="0.01" required placeholder="Allowance Limit Amount" value={polForm.limit_amount} onChange={(e) => setPolForm({ ...polForm, limit_amount: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300" />
                            <input type="number" step="0.01" placeholder="Per-Transaction Limit" value={polForm.per_transaction_limit || ""} onChange={(e) => setPolForm({ ...polForm, per_transaction_limit: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300" />
                            <div className="flex items-center gap-2">
                                <input type="checkbox" checked={Boolean(polForm.allow_mileage)} onChange={(e) => setPolForm({ ...polForm, allow_mileage: e.target.checked })} />
                                <span className="font-bold">Approve Mileage</span>
                                <input type="number" step="0.0001" placeholder="Rate" value={polForm.mileage_rate_per_unit || ""} onChange={(e) => setPolForm({ ...polForm, mileage_rate_per_unit: e.target.value })} className="w-24 px-2 py-1 rounded border border-slate-300 ml-auto" />
                            </div>
                            <div className="flex items-center gap-2">
                                <input type="checkbox" checked={Boolean(polForm.allow_per_diem)} onChange={(e) => setPolForm({ ...polForm, allow_per_diem: e.target.checked })} />
                                <span className="font-bold">Approve Per-Diem</span>
                                <input type="number" step="0.01" placeholder="Daily Rate" value={polForm.per_diem_daily_rate || ""} onChange={(e) => setPolForm({ ...polForm, per_diem_daily_rate: e.target.value })} className="w-24 px-2 py-1 rounded border border-slate-300 ml-auto" />
                            </div>
                        </div>

                        <div className="space-y-2 border-t pt-3">
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-bold uppercase text-slate-600">Eligibility Targets</span>
                                <button type="button" onClick={() => setPolForm({ ...polForm, eligibility: [...polForm.eligibility, { target_type: "DEPARTMENT", target_id: "", target_text: "", override_limit_amount: "" }] })} className="text-xs font-bold text-blue-600 cursor-pointer">+ Add Target</button>
                            </div>
                            {(polForm.eligibility || []).map((el, idx) => (
                                <div key={idx} className="grid grid-cols-12 gap-2 text-xs items-center">
                                    <select
                                        value={el.target_type}
                                        onChange={(e) => {
                                            const copy = [...polForm.eligibility];
                                            copy[idx] = { ...copy[idx], target_type: e.target.value, target_id: "", target_text: "" };
                                            setPolForm({ ...polForm, eligibility: copy });
                                        }}
                                        className="col-span-4 px-2 py-1.5 rounded-lg border border-slate-300 bg-white"
                                    >
                                        <option value="ALL">All Employees</option>
                                        <option value="DEPARTMENT">Department</option>
                                        <option value="USER_TYPE">User Type</option>
                                        <option value="DESIGNATION">Designation</option>
                                        <option value="USER">Specific Employee</option>
                                    </select>
                                    <div className="col-span-5">
                                        {el.target_type === "DEPARTMENT" ? (
                                            <select value={el.target_id || ""} onChange={(e) => {
                                                const d = meta.departments.find((x) => String(x.id) === e.target.value);
                                                const copy = [...polForm.eligibility];
                                                copy[idx] = { ...copy[idx], target_id: e.target.value, target_text: d?.department_name || "" };
                                                setPolForm({ ...polForm, eligibility: copy });
                                            }} className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white">
                                                <option value="">Select Dept</option>
                                                {meta.departments.map((d) => <option key={d.id} value={d.id}>{d.department_name}</option>)}
                                            </select>
                                        ) : el.target_type === "USER_TYPE" ? (
                                            <select value={el.target_id || ""} onChange={(e) => {
                                                const ut = meta.userTypes.find((x) => String(x.id) === e.target.value);
                                                const copy = [...polForm.eligibility];
                                                copy[idx] = { ...copy[idx], target_id: e.target.value, target_text: ut?.type_name || "" };
                                                setPolForm({ ...polForm, eligibility: copy });
                                            }} className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white">
                                                <option value="">Select User Type</option>
                                                {meta.userTypes.map((ut) => <option key={ut.id} value={ut.id}>{ut.type_name}</option>)}
                                            </select>
                                        ) : el.target_type === "USER" ? (
                                            <select value={el.target_id || ""} onChange={(e) => {
                                                const u = meta.users.find((x) => String(x.id) === e.target.value);
                                                const copy = [...polForm.eligibility];
                                                copy[idx] = { ...copy[idx], target_id: e.target.value, target_text: u?.name || "" };
                                                setPolForm({ ...polForm, eligibility: copy });
                                            }} className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white">
                                                <option value="">Select Employee</option>
                                                {meta.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                                            </select>
                                        ) : el.target_type === "DESIGNATION" ? (
                                            <input type="text" placeholder="Exact Designation" value={el.target_text || ""} onChange={(e) => {
                                                const copy = [...polForm.eligibility];
                                                copy[idx] = { ...copy[idx], target_text: e.target.value };
                                                setPolForm({ ...polForm, eligibility: copy });
                                            }} className="w-full px-2 py-1.5 rounded-lg border border-slate-300" />
                                        ) : (
                                            <span className="text-slate-500 px-2">Company-wide default</span>
                                        )}
                                    </div>
                                    <input
                                        type="number"
                                        placeholder="Override Cap"
                                        value={el.override_limit_amount || ""}
                                        onChange={(e) => {
                                            const copy = [...polForm.eligibility];
                                            copy[idx] = { ...copy[idx], override_limit_amount: e.target.value };
                                            setPolForm({ ...polForm, eligibility: copy });
                                        }}
                                        className="col-span-2 px-2 py-1.5 rounded-lg border border-slate-300"
                                    />
                                    <button type="button" onClick={() => setPolForm({ ...polForm, eligibility: polForm.eligibility.filter((_, i) => i !== idx) })} className="col-span-1 text-rose-600 font-bold cursor-pointer">&times;</button>
                                </div>
                            ))}
                        </div>

                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setPolForm(null)} className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer">Cancel</button>
                            <button type="submit" className="px-5 py-2 rounded-xl bg-[#0056cf] text-white text-xs font-bold cursor-pointer">Save Policy</button>
                        </div>
                    </form>
                </div>
            )}

            {/* Approval Rule Modal */}
            {ruleForm && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
                    <form onSubmit={handleSaveRule} className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-2xl">
                        <h3 className="text-base font-extrabold text-slate-900">{ruleForm.id ? "Edit Approval Rule" : "New Approval Chain Rule"}</h3>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                            <input type="text" required placeholder="Rule Name" value={ruleForm.name} onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 sm:col-span-2" />
                            <input type="number" placeholder="Priority (lower runs first)" value={ruleForm.priority_order} onChange={(e) => setRuleForm({ ...ruleForm, priority_order: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300" />
                            <input type="number" step="0.01" placeholder="Min Amount" value={ruleForm.conditions_json?.min_amount ?? ""} onChange={(e) => setRuleForm({ ...ruleForm, conditions_json: { ...ruleForm.conditions_json, min_amount: e.target.value === "" ? null : Number(e.target.value) } })} className="px-3 py-2 rounded-xl border border-slate-300" />
                            <input type="number" step="0.01" placeholder="Max Amount (blank = no max)" value={ruleForm.conditions_json?.max_amount ?? ""} onChange={(e) => setRuleForm({ ...ruleForm, conditions_json: { ...ruleForm.conditions_json, max_amount: e.target.value === "" ? null : Number(e.target.value) } })} className="px-3 py-2 rounded-xl border border-slate-300" />
                            <label className="flex items-center gap-2 font-semibold px-2">
                                <input type="checkbox" checked={Boolean(ruleForm.conditions_json?.out_of_policy_only)} onChange={(e) => setRuleForm({ ...ruleForm, conditions_json: { ...ruleForm.conditions_json, out_of_policy_only: e.target.checked } })} />
                                <span>Out-of-Policy Only</span>
                            </label>
                        </div>

                        <div className="space-y-2 border-t pt-3">
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-bold uppercase text-slate-600">Approval Chain Steps</span>
                                <button type="button" onClick={() => setRuleForm({ ...ruleForm, steps_json: [...ruleForm.steps_json, { step_order: ruleForm.steps_json.length + 1, approver_type: "DEPARTMENT_HEAD", label: "Department Head" }] })} className="text-xs font-bold text-blue-600 cursor-pointer">+ Add Step</button>
                            </div>
                            {(ruleForm.steps_json || []).map((st, idx) => (
                                <div key={idx} className="grid grid-cols-12 gap-2 text-xs items-center">
                                    <span className="col-span-1 font-mono font-bold text-slate-500">#{idx + 1}</span>
                                    <select
                                        value={st.approver_type}
                                        onChange={(e) => {
                                            const copy = [...ruleForm.steps_json];
                                            copy[idx] = { ...copy[idx], approver_type: e.target.value, label: e.target.value.replace(/_/g, " ") };
                                            setRuleForm({ ...ruleForm, steps_json: copy });
                                        }}
                                        className="col-span-5 px-2 py-1.5 rounded-lg border border-slate-300 bg-white"
                                    >
                                        <option value="REPORTING_MANAGER">Reporting Manager</option>
                                        <option value="DEPARTMENT_HEAD">Department Head</option>
                                        <option value="PROJECT_MANAGER">Project Manager</option>
                                        <option value="FINANCE_REVIEWER">Finance Reviewer</option>
                                        <option value="USER_TYPE">Specific User Type</option>
                                        <option value="SPECIFIC_USER">Specific User</option>
                                    </select>
                                    <div className="col-span-5">
                                        {st.approver_type === "SPECIFIC_USER" ? (
                                            <select value={st.user_id || ""} onChange={(e) => {
                                                const copy = [...ruleForm.steps_json];
                                                copy[idx] = { ...copy[idx], user_id: e.target.value ? Number(e.target.value) : null };
                                                setRuleForm({ ...ruleForm, steps_json: copy });
                                            }} className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white">
                                                <option value="">Select Approver</option>
                                                {meta.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                                            </select>
                                        ) : st.approver_type === "USER_TYPE" ? (
                                            <select value={st.user_type_id || ""} onChange={(e) => {
                                                const copy = [...ruleForm.steps_json];
                                                copy[idx] = { ...copy[idx], user_type_id: e.target.value ? Number(e.target.value) : null };
                                                setRuleForm({ ...ruleForm, steps_json: copy });
                                            }} className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white">
                                                <option value="">Select User Type</option>
                                                {meta.userTypes.map((ut) => <option key={ut.id} value={ut.id}>{ut.type_name}</option>)}
                                            </select>
                                        ) : (
                                            <input type="text" value={st.label || ""} placeholder="Step Label" onChange={(e) => {
                                                const copy = [...ruleForm.steps_json];
                                                copy[idx] = { ...copy[idx], label: e.target.value };
                                                setRuleForm({ ...ruleForm, steps_json: copy });
                                            }} className="w-full px-2 py-1.5 rounded-lg border border-slate-300" />
                                        )}
                                    </div>
                                    <button type="button" onClick={() => setRuleForm({ ...ruleForm, steps_json: ruleForm.steps_json.filter((_, i) => i !== idx) })} className="col-span-1 text-rose-600 font-bold cursor-pointer">&times;</button>
                                </div>
                            ))}
                        </div>

                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setRuleForm(null)} className="px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer">Cancel</button>
                            <button type="submit" className="px-5 py-2 rounded-xl bg-[#0056cf] text-white text-xs font-bold cursor-pointer">Save Rule</button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
