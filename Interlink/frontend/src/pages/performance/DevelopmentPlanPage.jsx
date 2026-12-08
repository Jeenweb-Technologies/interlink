import { useEffect, useState, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
    listDevelopmentPlans,
    createDevelopmentPlan,
    addLearningGoal,
    updateLearningGoal,
    deleteLearningGoal,
    listCompetencies,
    getPerformanceMeta
} from "../../api/performanceApi";
import PerformanceSubNav from "../../components/performance/PerformanceSubNav";
import HubSubTabs from "../../components/performance/HubSubTabs";
import StateContainer from "../../components/performance/StateContainer";
import GoalProgressSlider from "../../components/performance/GoalProgressSlider";
import { GraduationCap, Plus, Trash2 } from "lucide-react";

export default function DevelopmentPlanPage() {
    const { userId } = useParams();
    const navigate = useNavigate();

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [meta, setMeta] = useState(null);
    const [targetUserId, setTargetUserId] = useState(userId || "");
    const [plans, setPlans] = useState([]);
    const [competencies, setCompetencies] = useState([]);

    const [showPlanModal, setShowPlanModal] = useState(false);
    const [planForm, setPlanForm] = useState({ title: "", period_label: "2026", career_aspiration: "" });

    const [goalPlanId, setGoalPlanId] = useState(null);
    const [lgForm, setLgForm] = useState({
        title: "",
        description: "",
        competency_id: "",
        activity_type: "COURSE",
        resource_url: "",
        target_date: ""
    });

    const loadAll = useCallback(async () => {
        setLoading(true);
        setError(null);
        setPermissionDenied(false);
        try {
            const [metaRes, compRes] = await Promise.all([getPerformanceMeta(), listCompetencies()]);
            const m = metaRes.data?.data;
            setMeta(m);
            setCompetencies(compRes.data?.data || []);

            const uid = userId || String(m?.currentUserId || "");
            setTargetUserId(uid);

            const pRes = await listDevelopmentPlans(uid);
            setPlans(pRes.data?.data || []);
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load development plans.");
        } finally {
            setLoading(false);
        }
    }, [userId]);

    useEffect(() => {
        const timer = setTimeout(() => { loadAll(); }, 0);
        return () => clearTimeout(timer);
    }, [loadAll]);

    const handleCreatePlan = async (e) => {
        e.preventDefault();
        try {
            await createDevelopmentPlan({ ...planForm, user_id: Number(targetUserId) });
            toast.success("Development plan created.");
            setShowPlanModal(false);
            setPlanForm({ title: "", period_label: "2026", career_aspiration: "" });
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create plan.");
        }
    };

    const handleAddLearningGoal = async (e) => {
        e.preventDefault();
        try {
            await addLearningGoal(goalPlanId, lgForm);
            toast.success("Learning goal added.");
            setGoalPlanId(null);
            setLgForm({ title: "", description: "", competency_id: "", activity_type: "COURSE", resource_url: "", target_date: "" });
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to add learning goal.");
        }
    };

    const handleUpdateLearningProgress = async (lg, pct) => {
        try {
            await updateLearningGoal(lg.id, { progress_pct: pct });
            toast.success("Learning progress updated.");
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update learning goal.");
        }
    };

    const handleDeleteLearningGoal = async (id) => {
        try {
            await deleteLearningGoal(id);
            toast.success("Learning goal removed.");
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to delete learning goal.");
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
                <PerformanceSubNav screenId="PERF-10" />
                <HubSubTabs
                    items={[
                        { label: "Skills Profile", path: userId ? `/performance/skills/${userId}` : "/performance/skills", matchPrefix: "/performance/skills" },
                        { label: "Growth & Learning Plan", path: userId ? `/performance/development-plan/${userId}` : "/performance/development-plan", matchPrefix: "/performance/development-plan" }
                    ]}
                />

                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <div>
                        <h1 className="text-xl font-bold text-[#17212F]">Growth & Learning Plan</h1>
                        <p className="text-xs text-[#5B6573] mt-0.5">
                            Create personal learning goals, courses, and mentorship steps to build new skills.
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        {selectableUsers.length > 1 && (
                            <select
                                value={targetUserId}
                                onChange={(e) => navigate(`/performance/development-plan/${e.target.value}`)}
                                className="px-3 py-2 border border-[#E2E8F0] rounded-lg text-xs font-semibold bg-white"
                            >
                                {selectableUsers.map((u) => (
                                    <option key={u.id} value={u.id}>{u.name}</option>
                                ))}
                            </select>
                        )}
                        <button
                            onClick={() => setShowPlanModal(true)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                        >
                            <Plus className="w-3.5 h-3.5" /> New Development Plan
                        </button>
                    </div>
                </div>

                <StateContainer
                    loading={loading}
                    error={error}
                    permissionDenied={permissionDenied}
                    isEmpty={plans.length === 0}
                    onRetry={loadAll}
                    emptyTitle="No Development Plans Yet"
                    emptyDescription="Create an individual development plan to track learning goals, certifications, and career milestones."
                    emptyAction={
                        <button
                            onClick={() => setShowPlanModal(true)}
                            className="px-4 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                        >
                            + Create Development Plan
                        </button>
                    }
                >
                    <div className="space-y-6">
                        {plans.map((p) => (
                            <div key={p.id} className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
                                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <GraduationCap className="w-4 h-4 text-[#2878C7]" />
                                            <h2 className="text-base font-bold text-[#17212F]">{p.title}</h2>
                                            <span className="px-2 py-0.5 rounded bg-sky-50 text-[#2878C7] text-[10px] font-bold">
                                                {p.period_label} · {p.status}
                                            </span>
                                        </div>
                                        {p.career_aspiration && (
                                            <p className="text-xs text-[#5B6573] mt-1">
                                                <strong>Career Aspiration:</strong> {p.career_aspiration}
                                            </p>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <div className="w-40">
                                            <GoalProgressSlider value={p.overall_progress_pct} label="Plan Completion" />
                                        </div>
                                        <button
                                            onClick={() => setGoalPlanId(p.id)}
                                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2878C7] text-white text-xs font-semibold cursor-pointer"
                                        >
                                            <Plus className="w-3.5 h-3.5" /> Learning Goal
                                        </button>
                                    </div>
                                </div>

                                {(p.learning_goals || []).length === 0 ? (
                                    <p className="text-xs text-[#5B6573] py-4 text-center">
                                        No learning activities added to this plan yet.
                                    </p>
                                ) : (
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        {p.learning_goals.map((lg) => (
                                            <div key={lg.id} className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]/60 space-y-2.5">
                                                <div className="flex items-start justify-between gap-2">
                                                    <div>
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <span className="px-2 py-0.5 rounded bg-[#17365D] text-white text-[10px] font-bold">
                                                                {lg.activity_type}
                                                            </span>
                                                            {lg.competency_name && (
                                                                <span className="px-2 py-0.5 rounded bg-white border border-[#E2E8F0] text-[10px] font-semibold text-[#5B6573]">
                                                                    {lg.competency_name}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <h4 className="text-sm font-bold text-[#17212F] mt-1">{lg.title}</h4>
                                                        {lg.description && <p className="text-xs text-[#5B6573] mt-0.5">{lg.description}</p>}
                                                    </div>
                                                    <button
                                                        onClick={() => handleDeleteLearningGoal(lg.id)}
                                                        className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>

                                                <GoalProgressSlider
                                                    value={lg.progress_pct}
                                                    label={lg.target_date ? `Target: ${String(lg.target_date).slice(0, 10)}` : lg.status}
                                                    onChange={(pct) => handleUpdateLearningProgress(lg, pct)}
                                                />
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                </StateContainer>
            </div>

            {showPlanModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleCreatePlan} className="bg-white rounded-xl border border-[#E2E8F0] w-full max-w-md p-5 space-y-3">
                        <h3 className="text-base font-bold text-[#17212F]">Create Development Plan</h3>
                        <div>
                            <label className="block text-xs font-semibold mb-1">Plan Title *</label>
                            <input
                                required
                                value={planForm.title}
                                onChange={(e) => setPlanForm({ ...planForm, title: e.target.value })}
                                placeholder="2026 Engineering Growth Roadmap"
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold mb-1">Period</label>
                            <input
                                value={planForm.period_label}
                                onChange={(e) => setPlanForm({ ...planForm, period_label: e.target.value })}
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold mb-1">What role or skill are you aiming for?</label>
                            <textarea
                                rows={3}
                                value={planForm.career_aspiration}
                                onChange={(e) => setPlanForm({ ...planForm, career_aspiration: e.target.value })}
                                placeholder="e.g. Grow into a Senior Lead role or master cloud architecture..."
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                            />
                        </div>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setShowPlanModal(false)}
                                className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#5B6573] cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer">
                                Create Plan
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {goalPlanId && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleAddLearningGoal} className="bg-white rounded-xl border border-[#E2E8F0] w-full max-w-md p-5 space-y-3">
                        <h3 className="text-base font-bold text-[#17212F]">Add Learning Goal</h3>
                        <div>
                            <label className="block text-xs font-semibold mb-1">Title *</label>
                            <input
                                required
                                value={lgForm.title}
                                onChange={(e) => setLgForm({ ...lgForm, title: e.target.value })}
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-semibold mb-1">Activity Type</label>
                                <select
                                    value={lgForm.activity_type}
                                    onChange={(e) => setLgForm({ ...lgForm, activity_type: e.target.value })}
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
                                    value={lgForm.target_date}
                                    onChange={(e) => setLgForm({ ...lgForm, target_date: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                />
                            </div>
                        </div>
                        <div>
                            <label className="block text-xs font-semibold mb-1">Linked Competency (Optional)</label>
                            <select
                                value={lgForm.competency_id}
                                onChange={(e) => setLgForm({ ...lgForm, competency_id: e.target.value })}
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                            >
                                <option value="">None</option>
                                {competencies.map((c) => (
                                    <option key={c.id} value={c.id}>{c.name}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-semibold mb-1">Description</label>
                            <textarea
                                rows={2}
                                value={lgForm.description}
                                onChange={(e) => setLgForm({ ...lgForm, description: e.target.value })}
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                            />
                        </div>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setGoalPlanId(null)}
                                className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#5B6573] cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-2 rounded-lg bg-[#2878C7] text-white text-xs font-semibold cursor-pointer">
                                Add Goal
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
