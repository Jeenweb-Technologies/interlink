import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { UserCheck, Shield, Plus, Trash2 } from "lucide-react";
import {
    listWorkflowDelegations,
    createWorkflowDelegation,
    deleteWorkflowDelegation,
    listWorkflowLimits,
    upsertWorkflowLimit,
    getWorkflowMeta
} from "../../api/workflowApi";
import { PROCESS_TYPE_META } from "../../components/workflows/workflowTokens";
import {
    ProcessBadge,
    WorkflowLoadingSkeleton,
    WorkflowEmptyState,
    WorkflowErrorState,
    WorkflowPermissionDenied,
    WorkflowSuccessBanner,
    WorkflowNavHeader
} from "../../components/workflows/workflowUi";

export default function WorkflowDelegationsPage() {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);
    const [successMsg, setSuccessMsg] = useState("");

    const [activeTab, setActiveTab] = useState("delegations");
    const [delegations, setDelegations] = useState([]);
    const [limits, setLimits] = useState([]);
    const [meta, setMeta] = useState({ users: [], userTypes: [], permissions: {} });

    const [delForm, setDelForm] = useState({
        delegatee_id: "",
        start_at: "",
        end_at: "",
        reason: ""
    });

    const [limitForm, setLimitForm] = useState({
        scope_type: "USER_TYPE",
        scope_id: "",
        process_type: "EXPENSE_CLAIM",
        max_amount: "",
        max_hours: "",
        currency: "INR"
    });

    const loadData = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            setPermissionDenied(false);
            const metaRes = await getWorkflowMeta();
            const metaData = metaRes.data?.data || { users: [], userTypes: [], permissions: {} };
            setMeta(metaData);

            const isDesignerOrAdmin = metaData.permissions?.isAdmin;
            const [delRes, limRes] = await Promise.all([
                listWorkflowDelegations(metaData.permissions?.isAdmin ? { scope: "all" } : {}),
                isDesignerOrAdmin ? listWorkflowLimits().catch(() => ({ data: { limits: [] } })) : Promise.resolve({ data: { limits: [] } })
            ]);
            setDelegations(delRes.data?.delegations || []);
            setLimits(limRes.data?.limits || []);
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load delegation settings.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const t = setTimeout(() => loadData(), 0);
        return () => clearTimeout(t);
    }, [loadData]);

    const handleCreateDelegation = async (e) => {
        e.preventDefault();
        if (!delForm.delegatee_id || !delForm.start_at || !delForm.end_at) {
            return toast.error("Select a backup colleague and date range.");
        }
        try {
            await createWorkflowDelegation({
                ...delForm,
                delegatee_id: Number(delForm.delegatee_id),
                start_at: `${delForm.start_at}T00:00:00`,
                end_at: `${delForm.end_at}T23:59:59`
            });
            setSuccessMsg("Out-of-office backup saved.");
            toast.success("Out-of-office backup saved.");
            setDelForm({ delegatee_id: "", start_at: "", end_at: "", reason: "" });
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save backup.");
        }
    };

    const handleDeleteDelegation = async (id) => {
        try {
            await deleteWorkflowDelegation(id);
            toast.success("Delegation removed.");
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to delete delegation.");
        }
    };

    const handleSaveLimit = async (e) => {
        e.preventDefault();
        if (!limitForm.scope_id) return toast.error("Select a role or user.");
        try {
            await upsertWorkflowLimit({
                ...limitForm,
                scope_id: Number(limitForm.scope_id),
                max_amount: limitForm.max_amount ? Number(limitForm.max_amount) : null,
                max_hours: limitForm.max_hours ? Number(limitForm.max_hours) : null
            });
            setSuccessMsg("Approval authority limit saved.");
            toast.success("Limit saved.");
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save approval limit.");
        }
    };

    if (permissionDenied) {
        return <WorkflowPermissionDenied onBack={() => navigate("/workflows/inbox")} />;
    }

    const canManageLimits = meta.permissions?.isAdmin;

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-4" data-screen-id="WF-05">
            <WorkflowNavHeader
                title={canManageLimits ? "Out-of-Office Backup & Approval Limits" : "Out-of-Office Backup"}
                subtitle={
                    canManageLimits
                        ? "Set temporary approval backups while away and configure spending or hour limits."
                        : "Temporarily route your pending approvals to a colleague while you are away."
                }
                activePath="/workflows/delegations"
                onNavigate={navigate}
            />

            <WorkflowSuccessBanner message={successMsg} onDismiss={() => setSuccessMsg("")} />

            {canManageLimits && (
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setActiveTab("delegations")}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                            activeTab === "delegations" ? "bg-[#17365D] text-white" : "bg-white border border-[#E2E8F0] text-[#5B6573]"
                        }`}
                    >
                        Out-of-Office Backup
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab("limits")}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                            activeTab === "limits" ? "bg-[#17365D] text-white" : "bg-white border border-[#E2E8F0] text-[#5B6573]"
                        }`}
                    >
                        Approval Limits
                    </button>
                </div>
            )}

            {loading ? (
                <WorkflowLoadingSkeleton count={3} />
            ) : error ? (
                <WorkflowErrorState message={error} onRetry={loadData} />
            ) : activeTab === "delegations" ? (
                <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                    <form onSubmit={handleCreateDelegation} className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-3 h-fit">
                        <div className="flex items-center gap-2">
                            <UserCheck className="w-4 h-4 text-[#2878C7]" />
                            <h2 className="text-sm font-bold text-[#17212F]">Set Out-of-Office Backup</h2>
                        </div>
                        <div className="space-y-3 text-xs">
                            <div>
                                <label className="block font-bold text-[#5B6573] mb-1">Who should cover for you?</label>
                                <select
                                    value={delForm.delegatee_id}
                                    onChange={(e) => setDelForm({ ...delForm, delegatee_id: e.target.value })}
                                    className="w-full rounded-xl border border-[#E2E8F0] p-2.5"
                                    required
                                >
                                    <option value="">Select a colleague...</option>
                                    {meta.users.map((u) => (
                                        <option key={u.id} value={u.id}>{u.name} ({u.designation || u.email})</option>
                                    ))}
                                </select>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                                <div>
                                    <label className="block font-bold text-[#5B6573] mb-1">From Date</label>
                                    <input
                                        type="date"
                                        value={delForm.start_at}
                                        onChange={(e) => setDelForm({ ...delForm, start_at: e.target.value })}
                                        className="w-full rounded-xl border border-[#E2E8F0] p-2"
                                        required
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold text-[#5B6573] mb-1">To Date</label>
                                    <input
                                        type="date"
                                        value={delForm.end_at}
                                        min={delForm.start_at || undefined}
                                        onChange={(e) => setDelForm({ ...delForm, end_at: e.target.value })}
                                        className="w-full rounded-xl border border-[#E2E8F0] p-2"
                                        required
                                    />
                                </div>
                            </div>
                            <div>
                                <label className="block font-bold text-[#5B6573] mb-1">Note (Optional)</label>
                                <input
                                    type="text"
                                    value={delForm.reason}
                                    onChange={(e) => setDelForm({ ...delForm, reason: e.target.value })}
                                    placeholder="e.g., On annual leave"
                                    className="w-full rounded-xl border border-[#E2E8F0] p-2.5"
                                />
                            </div>
                        </div>
                        <button
                            type="submit"
                            className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold cursor-pointer"
                        >
                            <Plus className="w-3.5 h-3.5" />
                            Save Backup
                        </button>
                    </form>

                    <div className="xl:col-span-2 space-y-3">
                        {delegations.length === 0 ? (
                            <WorkflowEmptyState
                                title="No active backups"
                                description="Add a colleague above to automatically cover your approvals while you are away."
                                icon={UserCheck}
                            />
                        ) : (
                            delegations.map((del) => (
                                <div key={del.id} className="bg-white rounded-2xl border border-[#E2E8F0] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <div className="space-y-1.5">
                                        <div className="text-xs font-bold text-[#17212F]">
                                            {del.delegator_name} → covered by {del.delegatee_name}
                                        </div>
                                        <div className="text-xs text-[#5B6573]">
                                            Dates: {new Date(del.start_at).toLocaleDateString()} — {new Date(del.end_at).toLocaleDateString()}
                                        </div>
                                        {del.reason && <div className="text-[11px] text-[#5B6573]">Note: {del.reason}</div>}
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => handleDeleteDelegation(del.id)}
                                            className="p-2 rounded-xl border border-rose-200 hover:bg-rose-50 text-rose-600 cursor-pointer"
                                            title="Delete"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            ) : (
                <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                    <form onSubmit={handleSaveLimit} className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-3 h-fit text-xs">
                        <div className="flex items-center gap-2">
                            <Shield className="w-4 h-4 text-[#2878C7]" />
                            <h2 className="text-sm font-bold text-[#17212F]">Set Approval Limit</h2>
                        </div>
                        <div>
                            <label className="block font-bold text-[#5B6573] mb-1">Scope Type</label>
                            <select
                                value={limitForm.scope_type}
                                onChange={(e) => setLimitForm({ ...limitForm, scope_type: e.target.value, scope_id: "" })}
                                className="w-full rounded-xl border border-[#E2E8F0] p-2.5"
                            >
                                <option value="USER_TYPE">User Role / Type</option>
                                <option value="USER">Specific User</option>
                            </select>
                        </div>
                        <div>
                            <label className="block font-bold text-[#5B6573] mb-1">
                                {limitForm.scope_type === "USER" ? "Select User" : "Select Role"}
                            </label>
                            <select
                                value={limitForm.scope_id}
                                onChange={(e) => setLimitForm({ ...limitForm, scope_id: e.target.value })}
                                className="w-full rounded-xl border border-[#E2E8F0] p-2.5"
                                required
                            >
                                <option value="">Choose...</option>
                                {(limitForm.scope_type === "USER" ? meta.users : meta.userTypes).map((opt) => (
                                    <option key={opt.id} value={opt.id}>{opt.name || opt.type_name}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block font-bold text-[#5B6573] mb-1">Business Process</label>
                            <select
                                value={limitForm.process_type}
                                onChange={(e) => setLimitForm({ ...limitForm, process_type: e.target.value })}
                                className="w-full rounded-xl border border-[#E2E8F0] p-2.5"
                            >
                                {Object.values(PROCESS_TYPE_META).map((p) => (
                                    <option key={p.key} value={p.key}>{p.label}</option>
                                ))}
                            </select>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="block font-bold text-[#5B6573] mb-1">Max Amount</label>
                                <input
                                    type="number"
                                    value={limitForm.max_amount}
                                    onChange={(e) => setLimitForm({ ...limitForm, max_amount: e.target.value })}
                                    placeholder="e.g. 25000"
                                    className="w-full rounded-xl border border-[#E2E8F0] p-2"
                                />
                            </div>
                            <div>
                                <label className="block font-bold text-[#5B6573] mb-1">Max Hours / Qty</label>
                                <input
                                    type="number"
                                    value={limitForm.max_hours}
                                    onChange={(e) => setLimitForm({ ...limitForm, max_hours: e.target.value })}
                                    placeholder="e.g. 60"
                                    className="w-full rounded-xl border border-[#E2E8F0] p-2"
                                />
                            </div>
                        </div>
                        <button type="submit" className="w-full py-2.5 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white font-bold cursor-pointer">
                            Save Limit
                        </button>
                    </form>

                    <div className="xl:col-span-2 bg-white rounded-2xl border border-[#E2E8F0] p-4 overflow-x-auto">
                        {limits.length === 0 ? (
                            <WorkflowEmptyState
                                title="No approval limits configured"
                                description="Add role or user monetary/hour limits to enforce authority boundaries."
                                icon={Shield}
                            />
                        ) : (
                            <table className="w-full text-xs text-left">
                                <thead className="org-themed-thead">
                                    <tr className="border-b border-[#E2E8F0] text-[#5B6573]">
                                        <th className="py-2 px-3">Scope</th>
                                        <th className="py-2 px-3">Process</th>
                                        <th className="py-2 px-3">Max Amount</th>
                                        <th className="py-2 px-3">Max Hours</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {limits.map((l) => (
                                        <tr key={l.id} className="border-b border-[#E2E8F0]/60">
                                            <td className="py-2.5 px-3 font-bold text-[#17212F]">
                                                {l.scope_label || `#${l.scope_id}`} <span className="text-[#5B6573] font-normal">({l.scope_type})</span>
                                            </td>
                                            <td className="py-2.5 px-3"><ProcessBadge processType={l.process_type} /></td>
                                            <td className="py-2.5 px-3 font-semibold">{l.max_amount !== null ? `${l.currency} ${Number(l.max_amount).toLocaleString()}` : "Unlimited"}</td>
                                            <td className="py-2.5 px-3 font-semibold">{l.max_hours !== null ? `${l.max_hours} hrs` : "Unlimited"}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
