import { useState, useEffect, useCallback } from "react";
import toast from "react-hot-toast";
import { Shield, Plus, Trash2, Check, Loader2 } from "lucide-react";
import {
    getDocumentPermissions,
    getPrincipalDirectory,
    upsertDocumentPermission,
    revokeDocumentPermission
} from "../../api/documentApi";

const PERMISSION_DEFS = [
    { key: "view", label: "View" },
    { key: "download_original", label: "Download" },
    { key: "print", label: "Print" },
    { key: "copy_text", label: "Copy Text" },
    { key: "edit", label: "Edit" },
    { key: "comment", label: "Comment" },
    { key: "share_internal", label: "Int Share" },
    { key: "share_external", label: "Ext Share" },
    { key: "upload_version", label: "New Ver" },
    { key: "delete", label: "Delete" },
    { key: "restore", label: "Restore" },
    { key: "manage_permissions", label: "Manage ACL" },
    { key: "approve", label: "Approve" }
];

const formatLocalMysqlDateTime = (dateInput) => {
    const d = new Date(dateInput);
    if (Number.isNaN(d.getTime())) return null;
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

const emptyPerms = () =>
    PERMISSION_DEFS.reduce((acc, p) => {
        acc[p.key] = p.key === "view";
        return acc;
    }, {});

export default function DocumentPermissionsMatrix({ documentId, canManage }) {
    const [loading, setLoading] = useState(true);
    const [grants, setGrants] = useState([]);
    const [policy, setPolicy] = useState(null);
    const [directory, setDirectory] = useState({
        users: [],
        departments: [],
        teams: [],
        projects: [],
        userTypes: []
    });

    const [principalType, setPrincipalType] = useState("user");
    const [principalId, setPrincipalId] = useState("");
    const [expiresAt, setExpiresAt] = useState("");
    const [perms, setPerms] = useState(emptyPerms);
    const [saving, setSaving] = useState(false);

    const loadData = useCallback(async () => {
        try {
            setLoading(true);
            const [permRes, dirRes] = await Promise.all([
                getDocumentPermissions(documentId),
                getPrincipalDirectory()
            ]);
            setGrants(permRes.data?.grants || []);
            setPolicy(permRes.data?.policy || null);
            setDirectory(dirRes.data?.directory || { users: [], departments: [], teams: [], projects: [], userTypes: [] });
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to load permissions matrix.");
        } finally {
            setLoading(false);
        }
    }, [documentId]);

    useEffect(() => {
        const t = setTimeout(() => {
            loadData();
        }, 0);
        return () => clearTimeout(t);
    }, [loadData]);

    const principalOptions =
        principalType === "user"
            ? directory.users
            : principalType === "department"
            ? directory.departments
            : principalType === "team"
            ? directory.teams
            : principalType === "project"
            ? directory.projects
            : directory.userTypes;

    const applyPreset = (preset) => {
        const next = emptyPerms();
        if (preset === "viewer") {
            next.view = true;
            next.comment = true;
        } else if (preset === "editor") {
            next.view = true;
            next.comment = true;
            next.edit = true;
            next.upload_version = true;
            next.share_internal = true;
            next.download_original = !!policy?.allow_download_default;
            next.print = !!policy?.allow_print_default;
            next.copy_text = !!policy?.allow_copy_default;
        } else if (preset === "manager") {
            for (const p of PERMISSION_DEFS) next[p.key] = true;
            if (!policy?.allow_external_share) next.share_external = false;
        }
        setPerms(next);
    };

    const handleGrant = async (e) => {
        e.preventDefault();
        if (!principalId) {
            toast.error("Please select a target employee, department, team, project, or role.");
            return;
        }
        try {
            setSaving(true);
            await upsertDocumentPermission(documentId, {
                principalType,
                principalId: Number(principalId),
                permissions: perms,
                expiresAt: expiresAt ? formatLocalMysqlDateTime(expiresAt) : null
            });
            toast.success("Granular permission saved.");
            setPrincipalId("");
            setExpiresAt("");
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save permission.");
        } finally {
            setSaving(false);
        }
    };

    const handleRevoke = async (permId) => {
        try {
            await revokeDocumentPermission(documentId, permId);
            toast.success("Permission revoked immediately & active sessions invalidated.");
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to revoke permission.");
        }
    };

    const resolvePrincipalLabel = (g) => {
        if (g.principal_type === "user") return `${g.user_name || "User"} (${g.user_email || ""})`;
        if (g.principal_type === "department") return `Dept: ${g.department_name || g.principal_id}`;
        if (g.principal_type === "team") return `Team: ${g.team_name || g.principal_id}`;
        if (g.principal_type === "project") return `Project: ${g.project_name || g.principal_id}`;
        return `Role: ${g.user_type_name || g.principal_id}`;
    };

    if (loading) {
        return (
            <div className="p-8 flex items-center justify-center gap-2 text-xs text-[#5B6573]">
                <Loader2 className="w-4 h-4 animate-spin text-[#2878C7]" />
                Loading granular permissions matrix...
            </div>
        );
    }

    return (
        <div className="space-y-4" data-screen-id="DOC-06">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#17365D] text-white">DOC-06</span>
                    <h3 className="text-sm font-bold text-[#17212F]">Granular Permissions Matrix</h3>
                </div>
                {policy && (
                    <span className="text-[11px] text-[#5B6573]">
                        Policy ceiling: <strong>{policy.display_name}</strong>
                        {policy.force_rendered_preview_only ? " (Download/Print/Copy locked by tier)" : ""}
                    </span>
                )}
            </div>

            {canManage && (
                <form onSubmit={handleGrant} className="bg-[#F6F8FB] rounded-2xl border border-[#E2E8F0] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#17212F] flex items-center gap-1.5">
                            <Shield className="w-3.5 h-3.5 text-[#2878C7]" />
                            Grant / Update Principal Permissions
                        </span>
                        <div className="flex items-center gap-1.5 text-[11px]">
                            <button type="button" onClick={() => applyPreset("viewer")} className="px-2 py-1 rounded-lg bg-white border border-[#E2E8F0] font-semibold cursor-pointer">
                                Preset: Viewer
                            </button>
                            <button type="button" onClick={() => applyPreset("editor")} className="px-2 py-1 rounded-lg bg-white border border-[#E2E8F0] font-semibold cursor-pointer">
                                Preset: Editor
                            </button>
                            <button type="button" onClick={() => applyPreset("manager")} className="px-2 py-1 rounded-lg bg-white border border-[#E2E8F0] font-semibold cursor-pointer">
                                Preset: Full Control
                            </button>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <select
                            value={principalType}
                            onChange={(e) => {
                                setPrincipalType(e.target.value);
                                setPrincipalId("");
                            }}
                            className="px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-white"
                        >
                            <option value="user">Employee</option>
                            <option value="department">Department</option>
                            <option value="team">Team</option>
                            <option value="project">Project Members</option>
                            <option value="user_type">User Type / Role</option>
                        </select>

                        <select
                            value={principalId}
                            onChange={(e) => setPrincipalId(e.target.value)}
                            className="px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-white"
                        >
                            <option value="">Select {principalType}...</option>
                            {principalOptions.map((o) => (
                                <option key={o.id} value={o.id}>
                                    {o.name} {o.email ? `(${o.email})` : ""}
                                </option>
                            ))}
                        </select>

                        <input
                            type="datetime-local"
                            value={expiresAt}
                            onChange={(e) => setExpiresAt(e.target.value)}
                            title="Optional access expiry"
                            className="px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-white"
                        />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
                        {PERMISSION_DEFS.map((p) => (
                            <label
                                key={p.key}
                                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold cursor-pointer ${
                                    perms[p.key]
                                        ? "bg-blue-50 border-[#2878C7] text-[#17365D]"
                                        : "bg-white border-[#E2E8F0] text-[#5B6573]"
                                }`}
                            >
                                <input
                                    type="checkbox"
                                    checked={!!perms[p.key]}
                                    onChange={(e) => setPerms((prev) => ({ ...prev, [p.key]: e.target.checked }))}
                                    className="accent-[#2878C7]"
                                />
                                {p.label}
                            </label>
                        ))}
                    </div>

                    <div className="flex justify-end">
                        <button
                            type="submit"
                            disabled={saving}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold cursor-pointer"
                        >
                            <Plus className="w-3.5 h-3.5" />
                            {saving ? "Saving..." : "Save Permission Grant"}
                        </button>
                    </div>
                </form>
            )}

            {/* Active Grants Table */}
            <div className="bg-white rounded-2xl border border-[#E2E8F0] overflow-x-auto">
                {grants.length === 0 ? (
                    <div className="p-6 text-center text-xs text-[#5B6573]">
                        No explicit ACL overrides configured yet. Space defaults &amp; owner access apply.
                    </div>
                ) : (
                    <table className="w-full text-left border-collapse text-[11px]">
                        <thead>
                            <tr className="bg-[#F6F8FB] border-b border-[#E2E8F0] text-[#5B6573] font-bold">
                                <th className="py-2.5 px-3">Principal</th>
                                {PERMISSION_DEFS.map((p) => (
                                    <th key={p.key} className="py-2.5 px-1.5 text-center whitespace-nowrap">
                                        {p.label}
                                    </th>
                                ))}
                                <th className="py-2.5 px-3">Expiry</th>
                                {canManage && <th className="py-2.5 px-3 text-right">Revoke</th>}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E8F0]">
                            {grants.map((g) => (
                                <tr key={g.id} className="hover:bg-[#F6F8FB]">
                                    <td className="py-2.5 px-3 font-semibold text-[#17212F] whitespace-nowrap">
                                        {resolvePrincipalLabel(g)}
                                    </td>
                                    {PERMISSION_DEFS.map((p) => (
                                        <td key={p.key} className="py-2.5 px-1.5 text-center">
                                            {g[`can_${p.key}`] === 1 ? (
                                                <Check className="w-3.5 h-3.5 text-emerald-600 mx-auto" />
                                            ) : (
                                                <span className="text-slate-300">-</span>
                                            )}
                                        </td>
                                    ))}
                                    <td className="py-2.5 px-3 text-[#5B6573] whitespace-nowrap">
                                        {g.expires_at ? new Date(g.expires_at).toLocaleDateString() : "Never"}
                                    </td>
                                    {canManage && (
                                        <td className="py-2.5 px-3 text-right">
                                            <button
                                                type="button"
                                                onClick={() => handleRevoke(g.id)}
                                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold cursor-pointer"
                                            >
                                                <Trash2 className="w-3 h-3" />
                                                Revoke
                                            </button>
                                        </td>
                                    )}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
        </div>
    );
}
