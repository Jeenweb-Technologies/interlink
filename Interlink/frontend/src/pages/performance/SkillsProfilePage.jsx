import { useEffect, useState, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
    getUserSkills,
    upsertUserSkills,
    getPerformanceMeta,
    createCompetency,
    listDevelopmentPlans,
    createDevelopmentPlan,
    addLearningGoal
} from "../../api/performanceApi";
import PerformanceSubNav from "../../components/performance/PerformanceSubNav";
import HubSubTabs from "../../components/performance/HubSubTabs";
import StateContainer from "../../components/performance/StateContainer";
import SkillLevelPills from "../../components/performance/SkillLevelPills";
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

    // Inline Learning Goal from Skill Gap modal
    const [improveSkill, setImproveSkill] = useState(null);
    const [learnForm, setLearnForm] = useState({
        title: "",
        activity_type: "COURSE",
        target_date: "",
        description: ""
    });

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

    const openImproveModal = (skill) => {
        setImproveSkill(skill);
        setLearnForm({
            title: `Build ${skill.name}`,
            activity_type: "COURSE",
            target_date: "",
            description: ""
        });
    };

    const handleAddLearningFromGap = async (e) => {
        e.preventDefault();
        try {
            const uid = Number(targetUserId || meta?.currentUserId);
            const pRes = await listDevelopmentPlans(uid);
            let plans = pRes.data?.data || [];
            let activePlan = plans.find((p) => p.status === "ACTIVE") || plans[0];

            if (!activePlan) {
                const created = await createDevelopmentPlan({
                    user_id: uid,
                    title: "Growth & Learning Plan",
                    period_label: String(new Date().getFullYear()),
                    career_aspiration: ""
                });
                activePlan = { id: created.data?.id };
            }

            await addLearningGoal(activePlan.id, {
                ...learnForm,
                competency_id: improveSkill.competency_id
            });
            toast.success("Learning goal added to Growth Plan.");
            setImproveSkill(null);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to add learning goal.");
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
                <HubSubTabs
                    items={[
                        { label: "Skills Profile", path: userId ? `/performance/skills/${userId}` : "/performance/skills", matchPrefix: "/performance/skills" },
                        { label: "Growth & Learning Plan", path: userId ? `/performance/development-plan/${userId}` : "/performance/development-plan", matchPrefix: "/performance/development-plan" }
                    ]}
                />

                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <div>
                        <h1 className="text-xl font-bold text-[#17212F]">Skills Profile</h1>
                        <p className="text-xs text-[#5B6573] mt-0.5">
                            Rate your skills from Beginner (1) to Expert (5), compare with your manager’s feedback, and spot areas to grow.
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
                                <Plus className="w-3.5 h-3.5" /> Add Skill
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
                                                {gap} level{gap > 1 ? "s" : ""} to target
                                            </span>
                                        ) : (
                                            <span className="px-2 py-1 rounded bg-emerald-50 text-emerald-700 text-[11px] font-bold shrink-0">
                                                Target Met
                                            </span>
                                        )}
                                    </div>

                                    <div className="space-y-2.5 pt-1">
                                        <SkillLevelPills
                                            label="My Rating"
                                            value={s.self_level || 1}
                                            disabled={!isSelf}
                                            onChange={(val) => handleFieldChange(s.competency_id, "self_level", val)}
                                        />
                                        <SkillLevelPills
                                            label="Manager Rating"
                                            value={s.manager_level || 0}
                                            disabled={!canVerify}
                                            allowUnset
                                            onChange={(val) => handleFieldChange(s.competency_id, "manager_level", val)}
                                        />
                                        <SkillLevelPills
                                            label="Goal Level"
                                            value={s.target_level || 3}
                                            onChange={(val) => handleFieldChange(s.competency_id, "target_level", val)}
                                        />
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
                                                onClick={() => openImproveModal(s)}
                                                className="inline-flex items-center gap-1 font-semibold text-[#2878C7] hover:underline cursor-pointer"
                                            >
                                                Improve This Skill <ArrowUpRight className="w-3 h-3" />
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
                        <h3 className="text-base font-bold text-[#17212F]">Add Skill / Competency</h3>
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

            {improveSkill && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleAddLearningFromGap} className="bg-white rounded-xl border border-[#E2E8F0] w-full max-w-md p-5 space-y-3">
                        <h3 className="text-base font-bold text-[#17212F]">
                            Add Learning Goal for {improveSkill.name}
                        </h3>
                        <p className="text-xs text-[#5B6573]">
                            This adds a step straight into the Growth & Learning Plan without leaving this page.
                        </p>
                        <div>
                            <label className="block text-xs font-semibold mb-1">Learning Goal Title *</label>
                            <input
                                required
                                value={learnForm.title}
                                onChange={(e) => setLearnForm({ ...learnForm, title: e.target.value })}
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-semibold mb-1">Activity Type</label>
                                <select
                                    value={learnForm.activity_type}
                                    onChange={(e) => setLearnForm({ ...learnForm, activity_type: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                >
                                    <option value="COURSE">Course</option>
                                    <option value="MENTORSHIP">Mentorship</option>
                                    <option value="PROJECT">Stretch Project</option>
                                    <option value="CERTIFICATION">Certification</option>
                                    <option value="READING">Reading</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-semibold mb-1">Target Date</label>
                                <input
                                    type="date"
                                    value={learnForm.target_date}
                                    onChange={(e) => setLearnForm({ ...learnForm, target_date: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                />
                            </div>
                        </div>
                        <div>
                            <label className="block text-xs font-semibold mb-1">Notes</label>
                            <textarea
                                rows={2}
                                value={learnForm.description}
                                onChange={(e) => setLearnForm({ ...learnForm, description: e.target.value })}
                                placeholder="Resource link, mentor name, or milestone..."
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                            />
                        </div>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setImproveSkill(null)}
                                className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#5B6573] cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-2 rounded-lg bg-[#2878C7] text-white text-xs font-semibold cursor-pointer">
                                Save to Growth Plan
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
