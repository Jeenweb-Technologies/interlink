import { useState, useEffect, useCallback } from "react";
import toast from "react-hot-toast";
import { X, Link2, Shield, Copy, Trash2, Lock, Users } from "lucide-react";
import {
    getDocumentShareLinks,
    createDocumentShareLink,
    revokeShareLink,
    getPrincipalDirectory,
    upsertDocumentPermission
} from "../../api/documentApi";

export default function DocumentShareDialog({ isOpen, onClose, documentItem, policy }) {
    const [tab, setTab] = useState("internal"); // internal | external
    const [links, setLinks] = useState([]);
    const [directory, setDirectory] = useState({ users: [], departments: [], teams: [], projects: [] });

    // Internal direct grant
    const [targetType, setTargetType] = useState("user");
    const [targetId, setTargetId] = useState("");
    const [allowEdit, setAllowEdit] = useState(false);

    // Link options
    const [recipientEmail, setRecipientEmail] = useState("");
    const [expiryPreset, setExpiryPreset] = useState("7d");
    const [customExpiry, setCustomExpiry] = useState("");
    const [password, setPassword] = useState("");
    const [requireOtpMfa, setRequireOtpMfa] = useState(true);
    const [allowDownload, setAllowDownload] = useState(false);
    const [maxViews, setMaxViews] = useState("");
    const [createdSharePath, setCreatedSharePath] = useState("");
    const [saving, setSaving] = useState(false);

    const docId = documentItem?.id;

    const loadSharing = useCallback(async () => {
        if (!docId) return;
        try {
            const [linksRes, dirRes] = await Promise.all([
                getDocumentShareLinks(docId),
                getPrincipalDirectory()
            ]);
            setLinks(linksRes.data?.links || []);
            setDirectory(dirRes.data?.directory || { users: [], departments: [], teams: [], projects: [] });
        } catch {
            // handled gracefully if view-only
        }
    }, [docId]);

    useEffect(() => {
        if (!isOpen) return;
        const t = setTimeout(() => {
            setCreatedSharePath("");
            loadSharing();
        }, 0);
        return () => clearTimeout(t);
    }, [isOpen, loadSharing]);

    if (!isOpen || !documentItem) return null;

    const computeExpiryIso = () => {
        if (expiryPreset === "custom" && customExpiry) {
            return new Date(customExpiry).toISOString().slice(0, 19).replace("T", " ");
        }
        const hours = expiryPreset === "24h" ? 24 : expiryPreset === "30d" ? 24 * 30 : 24 * 7;
        return new Date(Date.now() + hours * 3600 * 1000).toISOString().slice(0, 19).replace("T", " ");
    };

    const handleInternalDirectShare = async (e) => {
        e.preventDefault();
        if (!targetId) return toast.error("Select a recipient.");
        try {
            setSaving(true);
            await upsertDocumentPermission(documentItem.id, {
                principalType: targetType,
                principalId: Number(targetId),
                permissions: {
                    view: true,
                    comment: true,
                    edit: allowEdit,
                    upload_version: allowEdit,
                    download_original: allowDownload && !!policy?.allow_download_default
                }
            });
            toast.success("Shared internally with selected principal.");
            setTargetId("");
        } catch (err) {
            toast.error(err.response?.data?.message || "Internal share failed.");
        } finally {
            setSaving(false);
        }
    };

    const handleCreateLink = async (e) => {
        e.preventDefault();
        try {
            setSaving(true);
            const res = await createDocumentShareLink(documentItem.id, {
                linkType: tab === "external" ? "external_authenticated" : "internal",
                isPublicEnabled: false,
                recipientEmail: recipientEmail.trim() || null,
                expiresAt: computeExpiryIso(),
                requireOtpMfa,
                password: password.trim() || null,
                allowDownload,
                maxViews: maxViews ? Number(maxViews) : null
            });
            const fullUrl = `${window.location.origin}${res.data.sharePath}`;
            setCreatedSharePath(fullUrl);
            toast.success("Authenticated share link created.");
            setRecipientEmail("");
            setPassword("");
            loadSharing();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create share link.");
        } finally {
            setSaving(false);
        }
    };

    const handleRevoke = async (linkId) => {
        try {
            await revokeShareLink(documentItem.id, linkId);
            toast.success("Share link revoked.");
            loadSharing();
        } catch (err) {
            toast.error(err.response?.data?.message || "Revoke failed.");
        }
    };

    const targetList =
        targetType === "user"
            ? directory.users
            : targetType === "department"
            ? directory.departments
            : targetType === "team"
            ? directory.teams
            : directory.projects;

    return (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4" data-screen-id="DOC-11">
            <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
                <div className="px-6 py-4 border-b border-[#E2E8F0] bg-[#F6F8FB] flex items-center justify-between">
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#17365D] text-white">DOC-11</span>
                            <h2 className="text-base font-bold text-[#17212F]">Share Document</h2>
                        </div>
                        <p className="text-xs text-[#5B6573] mt-0.5 truncate max-w-md">{documentItem.title}</p>
                    </div>
                    <button type="button" onClick={onClose} className="p-2 rounded-xl text-[#5B6573] hover:bg-slate-200/60 cursor-pointer">
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="p-6 space-y-4 overflow-y-auto">
                    {/* Public link policy banner */}
                    <div className="px-3 py-2 rounded-xl bg-slate-50 border border-[#E2E8F0] flex items-center gap-2 text-[11px] text-[#5B6573]">
                        <Lock className="w-3.5 h-3.5 text-[#17365D] shrink-0" />
                        <span>
                            <strong>Public unauthenticated links are disabled by default.</strong> All share links enforce authentication, expiry, and optional MFA.
                        </span>
                    </div>

                    {/* Tabs */}
                    <div className="flex gap-2 border-b border-[#E2E8F0] pb-2">
                        <button
                            type="button"
                            onClick={() => setTab("internal")}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                                tab === "internal" ? "bg-[#17365D] text-white" : "text-[#5B6573] hover:bg-[#F6F8FB]"
                            }`}
                        >
                            <Users className="w-3.5 h-3.5" />
                            Internal Employees &amp; Groups
                        </button>
                        <button
                            type="button"
                            onClick={() => setTab("external")}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                                tab === "external" ? "bg-[#17365D] text-white" : "text-[#5B6573] hover:bg-[#F6F8FB]"
                            }`}
                        >
                            <Link2 className="w-3.5 h-3.5" />
                            Policy-Governed External Link
                        </button>
                    </div>

                    {tab === "internal" && (
                        <form onSubmit={handleInternalDirectShare} className="bg-[#F6F8FB] rounded-2xl border border-[#E2E8F0] p-4 space-y-3">
                            <h3 className="text-xs font-bold text-[#17212F]">Grant Direct Access</h3>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <select
                                    value={targetType}
                                    onChange={(e) => {
                                        setTargetType(e.target.value);
                                        setTargetId("");
                                    }}
                                    className="px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-white"
                                >
                                    <option value="user">Selected Employee</option>
                                    <option value="department">Department</option>
                                    <option value="team">Team</option>
                                    <option value="project">Project Members</option>
                                </select>
                                <select
                                    value={targetId}
                                    onChange={(e) => setTargetId(e.target.value)}
                                    className="px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-white"
                                >
                                    <option value="">Choose recipient...</option>
                                    {targetList.map((item) => (
                                        <option key={item.id} value={item.id}>
                                            {item.name} {item.email ? `(${item.email})` : ""}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#17212F] cursor-pointer">
                                    <input type="checkbox" checked={allowEdit} onChange={(e) => setAllowEdit(e.target.checked)} className="accent-[#2878C7]" />
                                    Allow editing &amp; new versions
                                </label>
                                <button
                                    type="submit"
                                    disabled={saving}
                                    className="px-4 py-2 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold cursor-pointer"
                                >
                                    Share Now
                                </button>
                            </div>
                        </form>
                    )}

                    {/* Create Link Form */}
                    <form onSubmit={handleCreateLink} className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-3">
                        <h3 className="text-xs font-bold text-[#17212F] flex items-center gap-1.5">
                            <Shield className="w-3.5 h-3.5 text-[#2878C7]" />
                            {tab === "external" ? "Create Authenticated External Link" : "Create Internal Tracked Share Link"}
                        </h3>

                        {tab === "external" && !policy?.allow_external_share && (
                            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2.5">
                                External sharing is disabled for <strong>{policy?.display_name || documentItem.classification_key}</strong> documents.
                            </p>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                                type="email"
                                value={recipientEmail}
                                onChange={(e) => setRecipientEmail(e.target.value)}
                                placeholder="Recipient email (optional restriction)"
                                className="px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                            />
                            <select
                                value={expiryPreset}
                                onChange={(e) => setExpiryPreset(e.target.value)}
                                className="px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-white"
                            >
                                <option value="24h">Expires in 24 hours</option>
                                <option value="7d">Expires in 7 days</option>
                                <option value="30d">Expires in 30 days</option>
                                <option value="custom">Custom expiry</option>
                            </select>
                            {expiryPreset === "custom" && (
                                <input
                                    type="datetime-local"
                                    required
                                    value={customExpiry}
                                    onChange={(e) => setCustomExpiry(e.target.value)}
                                    className="sm:col-span-2 px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                                />
                            )}
                            <input
                                type="password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="Link password (optional)"
                                className="px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                            />
                            <input
                                type="number"
                                min={1}
                                value={maxViews}
                                onChange={(e) => setMaxViews(e.target.value)}
                                placeholder="Max views (optional)"
                                className="px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                            />
                        </div>

                        <div className="flex flex-wrap items-center gap-4 text-xs">
                            <label className="inline-flex items-center gap-1.5 font-semibold text-[#17212F] cursor-pointer">
                                <input type="checkbox" checked={requireOtpMfa} onChange={(e) => setRequireOtpMfa(e.target.checked)} className="accent-[#2878C7]" />
                                Require MFA OTP
                            </label>
                            <label className="inline-flex items-center gap-1.5 font-semibold text-[#17212F] cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={allowDownload}
                                    disabled={!!policy?.force_rendered_preview_only}
                                    onChange={(e) => setAllowDownload(e.target.checked)}
                                    className="accent-[#2878C7]"
                                />
                                Allow download
                            </label>
                        </div>

                        <div className="flex justify-end">
                            <button
                                type="submit"
                                disabled={saving || (tab === "external" && !policy?.allow_external_share)}
                                className="px-4 py-2 rounded-xl bg-[#17365D] hover:bg-[#2878C7] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                            >
                                Generate Share Link
                            </button>
                        </div>
                    </form>

                    {createdSharePath && (
                        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2">
                            <span className="text-xs font-mono text-emerald-900 truncate">{createdSharePath}</span>
                            <button
                                type="button"
                                onClick={() => {
                                    navigator.clipboard?.writeText(createdSharePath);
                                    toast.success("Copied link.");
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-bold shrink-0 cursor-pointer"
                            >
                                <Copy className="w-3 h-3" /> Copy
                            </button>
                        </div>
                    )}

                    {/* Existing Share Links */}
                    <div className="space-y-2">
                        <h3 className="text-xs font-bold text-[#17212F]">Active &amp; Past Share Links</h3>
                        {links.length === 0 ? (
                            <p className="text-xs text-[#5B6573]">No share links generated for this document yet.</p>
                        ) : (
                            <div className="space-y-1.5">
                                {links.map((l) => (
                                    <div key={l.id} className="flex items-center justify-between px-3 py-2 rounded-xl border border-[#E2E8F0] text-xs">
                                        <div className="min-w-0">
                                            <span className="font-bold text-[#17212F] capitalize">{l.link_type.replace("_", " ")}</span>
                                            {l.recipient_email && <span className="text-[#5B6573]"> • {l.recipient_email}</span>}
                                            <div className="text-[11px] text-[#5B6573]">
                                                Views: {l.view_count}{l.max_views ? `/${l.max_views}` : ""} • Expires:{" "}
                                                {l.expires_at ? new Date(l.expires_at).toLocaleString() : "Never"}
                                                {l.revoked_at ? " • REVOKED" : ""}
                                            </div>
                                        </div>
                                        {!l.revoked_at && (
                                            <button
                                                type="button"
                                                onClick={() => handleRevoke(l.id)}
                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 font-bold cursor-pointer"
                                            >
                                                <Trash2 className="w-3 h-3" /> Revoke
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
