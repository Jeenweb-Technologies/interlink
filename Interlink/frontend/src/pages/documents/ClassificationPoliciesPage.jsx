import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { ArrowLeft, Save, ShieldCheck } from "lucide-react";
import { getClassificationPolicies, updateClassificationPolicy } from "../../api/documentApi";
import { usePermission } from "../../context/PermissionContext";
import {
    ClassificationBadge,
    DocLoadingSkeleton,
    DocEmptyState,
    DocErrorState,
    DocPermissionDeniedState
} from "../../components/documents/docConstants";

export default function ClassificationPoliciesPage() {
    const navigate = useNavigate();
    const { hasPermission, isAdmin } = usePermission();
    const canEdit = isAdmin || hasPermission("document_policies", "update");

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);
    const [policies, setPolicies] = useState([]);
    const [savingKey, setSavingKey] = useState("");

    const loadPolicies = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            setPermissionDenied(false);
            const res = await getClassificationPolicies();
            setPolicies(res.data?.policies || []);
        } catch (err) {
            if (err.response?.status === 403) {
                setPermissionDenied(true);
            } else {
                setError(err.response?.data?.message || "Failed to load classification policies.");
            }
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const t = setTimeout(() => {
            loadPolicies();
        }, 0);
        return () => clearTimeout(t);
    }, [loadPolicies]);

    const toggleField = (levelKey, field) => {
        setPolicies((prev) =>
            prev.map((p) => (p.level_key === levelKey ? { ...p, [field]: p[field] ? 0 : 1 } : p))
        );
    };

    const updateField = (levelKey, field, value) => {
        setPolicies((prev) => prev.map((p) => (p.level_key === levelKey ? { ...p, [field]: value } : p)));
    };

    const handleSave = async (policy) => {
        try {
            setSavingKey(policy.level_key);
            const res = await updateClassificationPolicy(policy.level_key, policy);
            setPolicies(res.data?.policies || policies);
            toast.success(`${policy.display_name} policy updated.`);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update policy.");
        } finally {
            setSavingKey("");
        }
    };

    if (permissionDenied) {
        return <DocPermissionDeniedState onBack={() => navigate("/documents")} />;
    }

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-4" data-screen-id="DOC-07">
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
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
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#17365D] text-white">DOC-07</span>
                        <h1 className="text-lg font-bold text-[#17212F]">Classification Policies</h1>
                    </div>
                </div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 border border-blue-200 text-xs font-semibold text-[#17365D]">
                    <ShieldCheck className="w-4 h-4 text-[#2878C7]" />
                    {canEdit ? "Policy Editor Active" : "Read-Only View"}
                </div>
            </div>

            {error ? (
                <DocErrorState message={error} onRetry={loadPolicies} />
            ) : loading ? (
                <DocLoadingSkeleton count={4} />
            ) : policies.length === 0 ? (
                <DocEmptyState title="No Classification Tiers Configured" description="Default tiers will be initialized automatically." />
            ) : (
                <div className="space-y-4">
                    {policies.map((p) => (
                        <div key={p.level_key} className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2">
                                        <ClassificationBadge level={p.level_key} />
                                        <h2 className="text-sm font-bold text-[#17212F]">{p.display_name}</h2>
                                    </div>
                                    <p className="text-xs text-[#5B6573]">{p.description}</p>
                                </div>
                                {canEdit && (
                                    <button
                                        type="button"
                                        disabled={savingKey === p.level_key}
                                        onClick={() => handleSave(p)}
                                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold cursor-pointer shrink-0"
                                    >
                                        <Save className="w-3.5 h-3.5" />
                                        {savingKey === p.level_key ? "Saving..." : "Save Tier Policy"}
                                    </button>
                                )}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                                {[
                                    ["require_watermark", "Require Dynamic Watermark"],
                                    ["allow_download_default", "Allow Download (Default)"],
                                    ["allow_print_default", "Allow Print (Default)"],
                                    ["allow_copy_default", "Allow Copy Text (Default)"],
                                    ["allow_external_share", "Allow External Sharing"],
                                    ["require_mfa_view", "Require MFA to View"],
                                    ["require_mfa_download", "Require MFA to Download"],
                                    ["force_rendered_preview_only", "Force Rendered Preview Only"],
                                    ["require_managed_device", "Require Managed Device"]
                                ].map(([field, label]) => (
                                    <label
                                        key={field}
                                        className={`flex items-center gap-2 px-3 py-2 rounded-xl border cursor-pointer ${
                                            p[field] ? "bg-blue-50/70 border-[#2878C7] text-[#17365D]" : "bg-[#F6F8FB] border-[#E2E8F0] text-[#5B6573]"
                                        }`}
                                    >
                                        <input
                                            type="checkbox"
                                            disabled={!canEdit}
                                            checked={!!p[field]}
                                            onChange={() => toggleField(p.level_key, field)}
                                            className="accent-[#2878C7]"
                                        />
                                        <span className="font-semibold">{label}</span>
                                    </label>
                                ))}
                                <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]">
                                    <span className="text-[#5B6573] font-semibold whitespace-nowrap">Session TTL (s):</span>
                                    <input
                                        type="number"
                                        min={60}
                                        max={86400}
                                        disabled={!canEdit}
                                        value={p.session_ttl_seconds || 900}
                                        onChange={(e) => updateField(p.level_key, "session_ttl_seconds", e.target.value)}
                                        className="w-20 px-2 py-1 text-xs rounded-lg border border-[#E2E8F0] bg-white"
                                    />
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
