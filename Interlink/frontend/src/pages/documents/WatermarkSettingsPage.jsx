import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { ArrowLeft, Save, Droplets, Eye } from "lucide-react";
import { getWatermarkPolicy, updateWatermarkPolicy } from "../../api/documentApi";
import { usePermission } from "../../context/PermissionContext";
import DynamicWatermarkOverlay from "../../components/documents/DynamicWatermarkOverlay";
import {
    DocLoadingSkeleton,
    DocErrorState,
    DocPermissionDeniedState
} from "../../components/documents/docConstants";

const TOKEN_CHIPS = [
    "{user_name}",
    "{employee_id}",
    "{company_name}",
    "{email}",
    "{doc_code}",
    "{timestamp}",
    "{ip_address}"
];

export default function WatermarkSettingsPage() {
    const navigate = useNavigate();
    const { hasPermission, isAdmin } = usePermission();
    const canEdit = isAdmin || hasPermission("document_policies", "update");

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);
    const [saving, setSaving] = useState(false);
    const [policy, setPolicy] = useState({
        enabled: true,
        template_text: "{user_name} ({employee_id}) • {company_name} • {email} • {doc_code} • {timestamp}",
        privacy_mask_email: false,
        privacy_mask_ip: true,
        privacy_hide_employee_id: false,
        opacity_percent: 22,
        rotation_deg: -30,
        font_size_px: 14,
        color_hex: "#17365D",
        density: "medium"
    });

    const loadPolicy = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            setPermissionDenied(false);
            const res = await getWatermarkPolicy();
            if (res.data?.policy) {
                setPolicy(res.data.policy);
            }
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load watermark settings.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const t = setTimeout(() => {
            loadPolicy();
        }, 0);
        return () => clearTimeout(t);
    }, [loadPolicy]);

    const insertToken = (tok) => {
        if (!canEdit) return;
        setPolicy((p) => ({
            ...p,
            template_text: p.template_text.includes(tok) ? p.template_text : `${p.template_text} • ${tok}`.trim()
        }));
    };

    const handleSave = async (e) => {
        e.preventDefault();
        try {
            setSaving(true);
            const res = await updateWatermarkPolicy(policy);
            if (res.data?.policy) setPolicy(res.data.policy);
            toast.success("Watermark settings saved.");
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update watermark settings.");
        } finally {
            setSaving(false);
        }
    };

    if (permissionDenied) {
        return <DocPermissionDeniedState onBack={() => navigate("/documents")} />;
    }

    const previewText = String(policy.template_text || "")
        .replace(/\{user_name\}/gi, "Aarav Mehta")
        .replace(/\{employee_id\}|\{user_id\}/gi, policy.privacy_hide_employee_id ? "ID-HIDDEN" : "EMP-1042")
        .replace(/\{company_name\}/gi, "Interlink Corp")
        .replace(/\{email\}/gi, policy.privacy_mask_email ? "aa***@interlink.com" : "aarav@interlink.com")
        .replace(/\{doc_code\}/gi, "DOC-2026-104")
        .replace(/\{timestamp\}/gi, "2026-12-02 12:30 UTC")
        .replace(/\{ip_address\}/gi, policy.privacy_mask_ip ? "192.168.1.*" : "192.168.1.48");

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-4" data-screen-id="DOC-08">
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#17365D] text-white">DOC-08</span>
                        <h1 className="text-lg font-bold text-[#17212F]">Dynamic Watermark Settings</h1>
                    </div>
                    <p className="text-xs text-[#5B6573]">
                        Customize watermark tokens, privacy masking rules, opacity, rotation, and density for protected views.
                    </p>
                </div>
            </div>

            {error ? (
                <DocErrorState message={error} onRetry={loadPolicy} />
            ) : loading ? (
                <DocLoadingSkeleton count={2} />
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                    <form onSubmit={handleSave} className="lg:col-span-6 bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
                        <div className="flex items-center justify-between">
                            <span className="text-sm font-bold text-[#17212F] flex items-center gap-2">
                                <Droplets className="w-4 h-4 text-[#2878C7]" />
                                Watermark Configuration
                            </span>
                            <label className="inline-flex items-center gap-2 text-xs font-bold text-[#17212F] cursor-pointer">
                                <input
                                    type="checkbox"
                                    disabled={!canEdit}
                                    checked={!!policy.enabled}
                                    onChange={(e) => setPolicy((p) => ({ ...p, enabled: e.target.checked }))}
                                    className="accent-[#2878C7]"
                                />
                                Enable Globally
                            </label>
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-[#17212F] mb-1">Watermark Template</label>
                            <textarea
                                rows={2}
                                disabled={!canEdit}
                                value={policy.template_text}
                                onChange={(e) => setPolicy((p) => ({ ...p, template_text: e.target.value }))}
                                className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                            />
                            <div className="flex flex-wrap gap-1.5 mt-2">
                                {TOKEN_CHIPS.map((tok) => (
                                    <button
                                        key={tok}
                                        type="button"
                                        disabled={!canEdit}
                                        onClick={() => insertToken(tok)}
                                        className="px-2 py-1 rounded-lg bg-[#F6F8FB] border border-[#E2E8F0] hover:border-[#2878C7] text-[11px] font-mono text-[#17365D] cursor-pointer"
                                    >
                                        + {tok}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] mb-1">
                                    Opacity: {policy.opacity_percent}%
                                </label>
                                <input
                                    type="range"
                                    min={10}
                                    max={50}
                                    disabled={!canEdit}
                                    value={policy.opacity_percent}
                                    onChange={(e) => setPolicy((p) => ({ ...p, opacity_percent: Number(e.target.value) }))}
                                    className="w-full accent-[#2878C7]"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] mb-1">
                                    Rotation: {policy.rotation_deg}°
                                </label>
                                <input
                                    type="range"
                                    min={-75}
                                    max={45}
                                    disabled={!canEdit}
                                    value={policy.rotation_deg}
                                    onChange={(e) => setPolicy((p) => ({ ...p, rotation_deg: Number(e.target.value) }))}
                                    className="w-full accent-[#2878C7]"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] mb-1">
                                    Font Size: {policy.font_size_px}px
                                </label>
                                <input
                                    type="range"
                                    min={10}
                                    max={28}
                                    disabled={!canEdit}
                                    value={policy.font_size_px}
                                    onChange={(e) => setPolicy((p) => ({ ...p, font_size_px: Number(e.target.value) }))}
                                    className="w-full accent-[#2878C7]"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] mb-1">Density &amp; Color</label>
                                <div className="flex items-center gap-2">
                                    <select
                                        disabled={!canEdit}
                                        value={policy.density}
                                        onChange={(e) => setPolicy((p) => ({ ...p, density: e.target.value }))}
                                        className="flex-1 px-2.5 py-1.5 text-xs rounded-xl border border-[#E2E8F0] bg-white"
                                    >
                                        <option value="low">Low</option>
                                        <option value="medium">Medium</option>
                                        <option value="high">High</option>
                                    </select>
                                    <input
                                        type="color"
                                        disabled={!canEdit}
                                        value={policy.color_hex || "#17365D"}
                                        onChange={(e) => setPolicy((p) => ({ ...p, color_hex: e.target.value }))}
                                        className="w-10 h-8 rounded-lg border border-[#E2E8F0] cursor-pointer"
                                    />
                                </div>
                            </div>
                        </div>

                        <div className="pt-2 border-t border-[#E2E8F0] space-y-2">
                            <h3 className="text-xs font-bold text-[#17212F]">Privacy Policy Controls</h3>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                                <label className="flex items-center gap-1.5 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        disabled={!canEdit}
                                        checked={!!policy.privacy_mask_email}
                                        onChange={(e) => setPolicy((p) => ({ ...p, privacy_mask_email: e.target.checked }))}
                                        className="accent-[#2878C7]"
                                    />
                                    Mask Email
                                </label>
                                <label className="flex items-center gap-1.5 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        disabled={!canEdit}
                                        checked={!!policy.privacy_mask_ip}
                                        onChange={(e) => setPolicy((p) => ({ ...p, privacy_mask_ip: e.target.checked }))}
                                        className="accent-[#2878C7]"
                                    />
                                    Mask IP Subnet
                                </label>
                                <label className="flex items-center gap-1.5 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        disabled={!canEdit}
                                        checked={!!policy.privacy_hide_employee_id}
                                        onChange={(e) => setPolicy((p) => ({ ...p, privacy_hide_employee_id: e.target.checked }))}
                                        className="accent-[#2878C7]"
                                    />
                                    Hide Employee ID
                                </label>
                            </div>
                        </div>

                        {canEdit && (
                            <button
                                type="submit"
                                disabled={saving}
                                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold cursor-pointer"
                            >
                                <Save className="w-3.5 h-3.5" />
                                {saving ? "Saving..." : "Save Watermark Policy"}
                            </button>
                        )}
                    </form>

                    {/* Live Preview */}
                    <div className="lg:col-span-6 bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-3">
                        <div className="flex items-center gap-2 text-sm font-bold text-[#17212F]">
                            <Eye className="w-4 h-4 text-[#2878C7]" />
                            Live Watermark Preview
                        </div>
                        <div className="relative h-96 rounded-2xl border border-[#E2E8F0] bg-white p-6 overflow-hidden">
                            <div className="space-y-3 text-xs text-[#17212F]">
                                <h3 className="text-base font-bold text-[#17365D]">Confidential Board Briefing — Q4</h3>
                                <p className="leading-relaxed text-[#5B6573]">
                                    This simulated page demonstrates how the dynamic watermark renders across protected document previews.
                                    Tokens automatically populate with the authenticated viewer&apos;s identity, timestamp, and document reference.
                                </p>
                                <div className="h-24 rounded-xl bg-[#F6F8FB] border border-[#E2E8F0] p-3 text-[#5B6573]">
                                    Financial &amp; Compliance Summary Table Placeholder
                                </div>
                            </div>
                            <DynamicWatermarkOverlay
                                watermark={{
                                    active: !!policy.enabled,
                                    text: previewText,
                                    opacity: Number(policy.opacity_percent || 22) / 100,
                                    rotation_deg: Number(policy.rotation_deg ?? -30),
                                    font_size_px: Number(policy.font_size_px || 14),
                                    color_hex: policy.color_hex || "#17365D",
                                    density: policy.density || "medium"
                                }}
                            />
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
