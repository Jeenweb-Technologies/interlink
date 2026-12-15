import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { ArrowLeft, Scale, Clock, Plus, Play, ShieldAlert } from "lucide-react";
import {
    getRetentionDashboard,
    createRetentionPolicy,
    createLegalHold,
    releaseLegalHold,
    triggerGovernanceSweep,
    searchDocuments
} from "../../api/documentApi";
import { usePermission } from "../../context/PermissionContext";
import {
    ClassificationBadge,
    DocLoadingSkeleton,
    DocEmptyState,
    DocErrorState,
    DocPermissionDeniedState
} from "../../components/documents/docConstants";

export default function RetentionGovernancePage() {
    const navigate = useNavigate();
    const { hasPermission, isAdmin } = usePermission();
    const canWrite = isAdmin || hasPermission("document_retention", "write");
    const canUpdate = isAdmin || hasPermission("document_retention", "update");

    const [tab, setTab] = useState("policies"); // policies | expiring | holds
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [policies, setPolicies] = useState([]);
    const [expiring, setExpiring] = useState([]);
    const [holds, setHolds] = useState([]);
    const [allDocs, setAllDocs] = useState([]);

    const [policyForm, setPolicyForm] = useState({
        name: "",
        scopeType: "classification",
        scopeValue: "confidential",
        retentionDays: 365,
        postRetentionAction: "archive"
    });

    const [holdForm, setHoldForm] = useState({
        matterName: "",
        caseReference: "",
        reason: "",
        documentId: ""
    });

    const loadDashboard = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            setPermissionDenied(false);
            const [dashRes, docsRes] = await Promise.all([
                getRetentionDashboard(),
                searchDocuments({ viewMode: "all" })
            ]);
            setPolicies(dashRes.data?.policies || []);
            setExpiring(dashRes.data?.expiring || []);
            setHolds(dashRes.data?.holds || []);
            setAllDocs(docsRes.data?.documents || []);
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load retention governance.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const t = setTimeout(() => {
            loadDashboard();
        }, 0);
        return () => clearTimeout(t);
    }, [loadDashboard]);

    const handleCreatePolicy = async (e) => {
        e.preventDefault();
        try {
            await createRetentionPolicy(policyForm);
            toast.success("Retention policy created.");
            setPolicyForm({ name: "", scopeType: "classification", scopeValue: "confidential", retentionDays: 365, postRetentionAction: "archive" });
            loadDashboard();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create policy.");
        }
    };

    const handleCreateHold = async (e) => {
        e.preventDefault();
        try {
            await createLegalHold({
                matterName: holdForm.matterName,
                caseReference: holdForm.caseReference,
                reason: holdForm.reason,
                documentIds: holdForm.documentId ? [Number(holdForm.documentId)] : []
            });
            toast.success("Legal hold placed. Deletion & retention purge blocked.");
            setHoldForm({ matterName: "", caseReference: "", reason: "", documentId: "" });
            loadDashboard();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to place legal hold.");
        }
    };

    const handleReleaseHold = async (holdId) => {
        try {
            await releaseLegalHold(holdId);
            toast.success("Legal hold released.");
            loadDashboard();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to release hold.");
        }
    };

    if (permissionDenied) {
        return <DocPermissionDeniedState onBack={() => navigate("/documents")} />;
    }

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-4" data-screen-id="DOC-15">
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="space-y-1">
                    <button
                        type="button"
                        onClick={() => navigate("/documents")}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2878C7] hover:underline cursor-pointer"
                    >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        Back to Document Center
                    </button>
                    <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#17365D] text-white">DOC-15</span>
                        <h1 className="text-lg font-bold text-[#17212F]">Retention, Expiry &amp; Legal Hold</h1>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {canUpdate && (
                        <button
                            type="button"
                            onClick={async () => {
                                try {
                                    await triggerGovernanceSweep();
                                    toast.success("Governance retention sweep executed.");
                                    loadDashboard();
                                } catch (err) {
                                    toast.error(err.response?.data?.message || "Failed to execute governance sweep.");
                                }
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#17365D] cursor-pointer"
                        >
                            <Play className="w-3.5 h-3.5 text-[#2878C7]" /> Run Sweep Now
                        </button>
                    )}
                    <button type="button" onClick={() => setTab("policies")} className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${tab === "policies" ? "bg-[#17365D] text-white" : "bg-[#F6F8FB] text-[#5B6573]"}`}>
                        Policies ({policies.length})
                    </button>
                    <button type="button" onClick={() => setTab("expiring")} className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${tab === "expiring" ? "bg-[#17365D] text-white" : "bg-[#F6F8FB] text-[#5B6573]"}`}>
                        Expiring &amp; Archived ({expiring.length})
                    </button>
                    <button type="button" onClick={() => setTab("holds")} className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${tab === "holds" ? "bg-[#17365D] text-white" : "bg-[#F6F8FB] text-[#5B6573]"}`}>
                        Legal Holds ({holds.filter((h) => h.status === "active").length})
                    </button>
                </div>
            </div>

            {error ? (
                <DocErrorState message={error} onRetry={loadDashboard} />
            ) : loading ? (
                <DocLoadingSkeleton count={3} />
            ) : tab === "policies" ? (
                <div className="space-y-4">
                    {canWrite && (
                        <form onSubmit={handleCreatePolicy} className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-3">
                            <h2 className="text-sm font-bold text-[#17212F]">Create Retention Policy</h2>
                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                                <input
                                    type="text"
                                    required
                                    value={policyForm.name}
                                    onChange={(e) => setPolicyForm((p) => ({ ...p, name: e.target.value }))}
                                    placeholder="Policy Name (e.g. 7-Year Tax Records)"
                                    className="px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                                />
                                <input
                                    type="number"
                                    min={1}
                                    value={policyForm.retentionDays}
                                    onChange={(e) => setPolicyForm((p) => ({ ...p, retentionDays: Number(e.target.value) }))}
                                    placeholder="Days"
                                    className="px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                                />
                                <select
                                    value={policyForm.postRetentionAction}
                                    onChange={(e) => setPolicyForm((p) => ({ ...p, postRetentionAction: e.target.value }))}
                                    className="px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-white"
                                >
                                    <option value="archive">Auto-Archive</option>
                                    <option value="require_review">Require Review</option>
                                    <option value="secure_delete">Secure Delete (Vault Wipe)</option>
                                </select>
                                <button type="submit" className="inline-flex items-center justify-center gap-1 px-4 py-2 rounded-xl bg-[#17365D] text-white text-xs font-bold cursor-pointer">
                                    <Plus className="w-3.5 h-3.5" /> Add Policy
                                </button>
                            </div>
                        </form>
                    )}

                    {policies.length === 0 ? (
                        <DocEmptyState title="No Retention Policies" description="Create a policy to automate expiry reminders and archival." icon={Clock} />
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {policies.map((p) => (
                                <div key={p.id} className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-1">
                                    <div className="flex items-center justify-between">
                                        <span className="text-sm font-bold text-[#17212F]">{p.name}</span>
                                        <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded-full bg-blue-50 text-[#2878C7]">
                                            {p.post_retention_action.replace("_", " ")}
                                        </span>
                                    </div>
                                    <p className="text-xs text-[#5B6573]">Retention Window: {p.retention_days} days</p>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            ) : tab === "expiring" ? (
                expiring.length === 0 ? (
                    <DocEmptyState title="No Expiring or Archived Documents" description="Assign a retention schedule on a document detail page to track expiry." />
                ) : (
                    <div className="bg-white rounded-2xl border border-[#E2E8F0] overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                            <thead className="org-themed-thead">
                                <tr className="bg-[#F6F8FB] border-b border-[#E2E8F0] text-[#5B6573] font-bold">
                                    <th className="py-3 px-4">Document</th>
                                    <th className="py-3 px-4">Classification</th>
                                    <th className="py-3 px-4">Policy</th>
                                    <th className="py-3 px-4">Expires At</th>
                                    <th className="py-3 px-4">Hold Status</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E2E8F0]">
                                {expiring.map((d) => (
                                    <tr key={d.id} onClick={() => navigate(`/documents/${d.id}`)} className="hover:bg-[#F6F8FB] cursor-pointer">
                                        <td className="py-3 px-4 font-bold text-[#17212F]">{d.title} ({d.doc_code})</td>
                                        <td className="py-3 px-4"><ClassificationBadge level={d.classification_key} /></td>
                                        <td className="py-3 px-4 text-[#5B6573]">{d.policy_name || "Custom"}</td>
                                        <td className="py-3 px-4 text-[#5B6573]">{d.expires_at ? new Date(d.expires_at).toLocaleDateString() : "-"}</td>
                                        <td className="py-3 px-4">
                                            {d.has_legal_hold ? (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-bold text-[11px]">
                                                    <Scale className="w-3 h-3" /> Legal Hold
                                                </span>
                                            ) : d.is_archived ? (
                                                <span className="text-slate-500 font-semibold">Archived</span>
                                            ) : (
                                                <span className="text-emerald-700 font-semibold">Active</span>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )
            ) : (
                <div className="space-y-4">
                    {canWrite && (
                        <form onSubmit={handleCreateHold} className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-3">
                            <h2 className="text-sm font-bold text-[#17212F] flex items-center gap-1.5">
                                <Scale className="w-4 h-4 text-amber-600" /> Place Legal Hold
                            </h2>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <input
                                    type="text"
                                    required
                                    value={holdForm.matterName}
                                    onChange={(e) => setHoldForm((h) => ({ ...h, matterName: e.target.value }))}
                                    placeholder="Matter Name (e.g. Regulatory Audit 2026)"
                                    className="px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                                />
                                <input
                                    type="text"
                                    value={holdForm.caseReference}
                                    onChange={(e) => setHoldForm((h) => ({ ...h, caseReference: e.target.value }))}
                                    placeholder="Case Reference #"
                                    className="px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                                />
                                <select
                                    required
                                    value={holdForm.documentId}
                                    onChange={(e) => setHoldForm((h) => ({ ...h, documentId: e.target.value }))}
                                    className="px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-white"
                                >
                                    <option value="">Select document to hold...</option>
                                    {allDocs.map((d) => (
                                        <option key={d.id} value={d.id}>
                                            {d.doc_code} — {d.title}
                                        </option>
                                    ))}
                                </select>
                                <input
                                    type="text"
                                    required
                                    value={holdForm.reason}
                                    onChange={(e) => setHoldForm((h) => ({ ...h, reason: e.target.value }))}
                                    placeholder="Legal hold reason"
                                    className="px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                                />
                            </div>
                            <button type="submit" className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer">
                                Place Legal Hold
                            </button>
                        </form>
                    )}

                    {holds.length === 0 ? (
                        <DocEmptyState title="No Legal Holds Placed" description="Legal holds prevent deletion or retention destruction of preserved documents." icon={Scale} />
                    ) : (
                        <div className="space-y-3">
                            {holds.map((h) => (
                                <div key={h.id} className="bg-white rounded-2xl border border-[#E2E8F0] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <div className="space-y-1">
                                        <div className="flex items-center gap-2">
                                            <ShieldAlert className={`w-4 h-4 ${h.status === "active" ? "text-amber-600" : "text-slate-400"}`} />
                                            <span className="text-sm font-bold text-[#17212F]">{h.matter_name}</span>
                                            {h.case_reference && <span className="text-xs text-[#5B6573]">({h.case_reference})</span>}
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${h.status === "active" ? "bg-amber-50 text-amber-800 border border-amber-200" : "bg-slate-100 text-slate-500"}`}>
                                                {h.status}
                                            </span>
                                        </div>
                                        <p className="text-xs text-[#5B6573]">{h.reason}</p>
                                        <p className="text-[11px] text-[#5B6573]">
                                            Held items: {(h.items || []).map((i) => i.document_title || i.folder_name).join(", ") || `${h.item_count} item(s)`}
                                        </p>
                                    </div>
                                    {h.status === "active" && canUpdate && (
                                        <button
                                            type="button"
                                            onClick={() => handleReleaseHold(h.id)}
                                            className="px-3 py-1.5 rounded-xl border border-[#E2E8F0] hover:border-emerald-600 text-xs font-bold text-emerald-700 cursor-pointer shrink-0"
                                        >
                                            Release Hold
                                        </button>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
