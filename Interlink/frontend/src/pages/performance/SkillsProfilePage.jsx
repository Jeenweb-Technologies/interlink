import { useEffect, useState, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
    getUserSkills,
    upsertUserSkills,
    getPerformanceMeta,
    createCompetency
} from "../../api/performanceApi";
import PerformanceSubNav from "../../components/performance/PerformanceSubNav";
import StateContainer from "../../components/performance/StateContainer";
import { Award, Plus, Save, ArrowUpRight } from "lucide-react";

export default function SkillsProfilePage() {
    const { userId } = useParams();
    const navigate = useNavigate();

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [meta, setMeta] = useState(null);
    const [targetUserId, setTargetUserId] = useState(userId || "");
    const [skills, setSkills] = useState([]);
    const [saving, setSaving] = useState(false);

    const [showCompModal, setShowCompModal] = useState(false);
    const [newComp, setNewComp] = useState({ name: "", category: "TECHNICAL", description: "" });

    const loadAll = useCallback(async () => {
        setLoading(true);
        setError(null);
        setPermissionDenied(false);
        try {
            const metaRes = await getPerformanceMeta();
            const m = metaRes.data?.data;
            setMeta(m);
            const uid = userId || String(m?.currentUserId || "");
            setTargetUserId(uid);

            const skRes = await getUserSkills(uid);
            setSkills(skRes.data?.data || []);
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load skills profile.");
        } finally {
            setLoading(false);
        }
    }, [userId]);

    useEffect(() => {
        const timer = setTimeout(() => { loadAll(); }, 0);
        return () => clearTimeout(timer);
    }, [loadAll]);

    const isSelf = !targetUserId || Number(targetUserId) === Number(meta?.currentUserId);
    const canVerify =
        !isSelf ||
        meta?.permissions?.isAdmin ||
        meta?.permissions?.performance_reviews?.update;
    const isAdmin = meta?.permissions?.isAdmin || meta?.permissions?.performance_admin?.write;

    const handleFieldChange = (compId, field, value) => {
        setSkills((prev) =>
            prev.map((s) => (Number(s.competency_id) === Number(compId) ? { ...s, [field]: value } : s))
        );
    };

    const handleSaveSkills = async () => {
        setSaving(true);
        try {
            await upsertUserSkills(
                targetUserId,
                skills.map((s) => ({
                    competency_id: s.competency_id,
                    self_level: Number(s.self_level || 1),
                    manager_level: s.manager_level ? Number(s.manager_level) : null,
                    target_level: Number(s.target_level || 3),
                    evidence_notes: s.evidence_notes || ""
                }))
            );
            toast.success("Skills profile saved.");
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save skills.");
        } finally {
            setSaving(false);
        }
    };

    const handleCreateCompetency = async (e) => {
        e.preventDefault();
        try {
            await createCompetency(newComp);
            toast.success("Competency added.");
            setShowCompModal(false);
            setNewComp({ name: "", category: "TECHNICAL", description: "" });
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create competency.");
        }
    };

    const selectableUsers = (meta?.users || []).filter(
        (u) =>
            meta?.permissions?.isAdmin ||
            meta?.permissions?.performance_admin?.read ||
            Number(u.id) === Number(meta?.currentUserId) ||
            (meta?.managedUserIds || []).includes(Number(u.id))
    );

    return (
        <div className="min-h-screen bg-[#F6F8FB] p-4 md:p-6">
            <div className="max-w-7xl mx-auto">
                <PerformanceSubNav screenId="PERF-09" />

                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <div>
                        <h1 className="text-xl font-bold text-[#17212F]">Skills & Competency Profile</h1>
                        <p className="text-xs text-[#5B6573] mt-0.5">
                            Compare self-assessed proficiency, manager verification, and target competency levels (1–5 scale).
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {selectableUsers.length > 1 && (
                            <select
                                value={targetUserId}
                                onChange={(e) => navigate(`/performance/skills/${e.target.value}`)}
                                className="px-3 py-2 border border-[#E2E8F0] rounded-lg text-xs font-semibold bg-white"
                            >
                                {selectableUsers.map((u) => (
                                    <option key={u.id} value={u.id}>{u.name}</option>
                                ))}
                            </select>
                        )}
                        {isAdmin && (
                            <button
                                onClick={() => setShowCompModal(true)}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-[#17212F] cursor-pointer"
                            >
                                <Plus className="w-3.5 h-3.5" /> Add Competency
                            </button>
                        )}
                        <button
                            disabled={saving}
                            onClick={handleSaveSkills}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                        >
                            <Save className="w-3.5 h-3.5" /> Save Profile
                        </button>
                    </div>
                </div>

                <StateContainer
                    loading={loading}
                    error={error}
                    permissionDenied={permissionDenied}
                    isEmpty={skills.length === 0}
                    onRetry={loadAll}
                    emptyTitle="No Competencies Configured"
                    emptyDescription="Competencies added by HR will appear here for self and manager assessment."
                >
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {skills.map((s) => {
                            const effective = Number(s.manager_level || s.self_level || 0);
                            const gap = Math.max(0, Number(s.target_level || 3) - effective);
                            return (
                                <div key={s.competency_id} className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-3">
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            <span className="px-2 py-0.5 rounded bg-[#F6F8FB] text-[#2878C7] text-[10px] font-bold">
                                                {s.category}
                                            </span>
                                            <h3 className="text-sm font-bold text-[#17212F] mt-1 flex items-center gap-1.5">
                                                <Award className="w-4 h-4 text-[#2878C7]" />
                                                {s.name}
                                            </h3>
                                            <p className="text-xs text-[#5B6573] mt-0.5">{s.description}</p>
                                        </div>
                                        {gap > 0 ? (
                                            <span className="px-2 py-1 rounded bg-amber-50 text-amber-700 text-[11px] font-bold shrink-0">
                                                Gap: -{gap}
                                            </span>
                                        ) : (
                                            <span className="px-2 py-1 rounded bg-emerald-50 text-emerald-700 text-[11px] font-bold shrink-0">
                                                On Target
                                            </span>
                                        )}
                                    </div>

                                    <div className="grid grid-cols-3 gap-2.5 pt-1">
                                        <div>
                                            <label className="block text-[11px] font-semibold text-[#5B6573] mb-1">Self (1–5)</label>
                                            <input
                                                type="number"
                                                min="1"
                                                max="5"
                                                disabled={!isSelf}
                                                value={s.self_level || 1}
                                                onChange={(e) => handleFieldChange(s.competency_id, "self_level", e.target.value)}
                                                className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg text-xs"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-semibold text-[#5B6573] mb-1">Manager (1–5)</label>
                                            <input
                                                type="number"
                                                min="1"
                                                max="5"
                                                disabled={!canVerify}
                                                value={s.manager_level ?? ""}
                                                placeholder="—"
                                                onChange={(e) => handleFieldChange(s.competency_id, "manager_level", e.target.value)}
                                                className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg text-xs"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-semibold text-[#5B6573] mb-1">Target (1–5)</label>
                                            <input
                                                type="number"
                                                min="1"
                                                max="5"
                                                value={s.target_level || 3}
                                                onChange={(e) => handleFieldChange(s.competency_id, "target_level", e.target.value)}
                                                className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg text-xs"
                                            />
                                        </div>
                                    </div>

                                    <input
                                        value={s.evidence_notes || ""}
                                        onChange={(e) => handleFieldChange(s.competency_id, "evidence_notes", e.target.value)}
                                        placeholder="Evidence or project examples..."
                                        className="w-full px-3 py-1.5 border border-[#E2E8F0] rounded-lg text-xs"
                                    />

                                    <div className="flex items-center justify-between text-[11px] text-[#5B6573]">
                                        <span>
                                            {s.verified_by_name ? `Verified by ${s.verified_by_name}` : "Not yet manager-verified"}
                                        </span>
                                        {gap > 0 && (
                                            <button
                                                onClick={() => navigate(`/performance/development-plan/${targetUserId}`)}
                                                className="inline-flex items-center gap-1 font-semibold text-[#2878C7] hover:underline cursor-pointer"
                                            >
                                                Add Learning Goal <ArrowUpRight className="w-3 h-3" />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </StateContainer>
            </div>

            {showCompModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleCreateCompetency} className="bg-white rounded-xl border border-[#E2E8F0] w-full max-w-md p-5 space-y-3">
                        <h3 className="text-base font-bold text-[#17212F]">Add Organizational Competency</h3>
                        <div>
                            <label className="block text-xs font-semibold mb-1">Competency Name *</label>
                            <input
                                required
                                value={newComp.name}
                                onChange={(e) => setNewComp({ ...newComp, name: e.target.value })}
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold mb-1">Category</label>
                            <select
                                value={newComp.category}
                                onChange={(e) => setNewComp({ ...newComp, category: e.target.value })}
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                            >
                                <option value="CORE">Core</option>
                                <option value="TECHNICAL">Technical</option>
                                <option value="LEADERSHIP">Leadership</option>
                                <option value="FUNCTIONAL">Functional</option>
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-semibold mb-1">Description</label>
                            <textarea
                                rows={2}
                                value={newComp.description}
                                onChange={(e) => setNewComp({ ...newComp, description: e.target.value })}
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                            />
                        </div>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setShowCompModal(false)}
                                className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#5B6573] cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer">
                                Create Competency
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
