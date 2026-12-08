import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
    getPerformanceDashboard,
    getPerformanceMeta,
    createOneOnOneCheckin,
    updateOneOnOneCheckin
} from "../../api/performanceApi";
import PerformanceSubNav from "../../components/performance/PerformanceSubNav";
import StateContainer from "../../components/performance/StateContainer";
import GoalProgressSlider from "../../components/performance/GoalProgressSlider";
import AnonymityBadge from "../../components/performance/AnonymityBadge";
import { GOAL_TYPE_LABELS, GOAL_STATUS_LABELS, REVIEW_STATUS_LABELS, formatLabel } from "../../components/performance/perfLabels";
import { Calendar, CheckCircle2, Clock, Plus, Target, MessageSquare, ArrowRight, Users, ListChecks, Sparkles } from "lucide-react";

export default function PerformanceDashboardPage() {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [permissionDenied, setPermissionDenied] = useState(false);
    const [dashboard, setDashboard] = useState(null);
    const [meta, setMeta] = useState(null);

    // 1:1 Check-in Modal
    const [showCheckinModal, setShowCheckinModal] = useState(false);
    const [checkinForm, setCheckinForm] = useState({
        employee_id: "",
        scheduled_at: "",
        talking_point: ""
    });

    const loadAll = useCallback(async () => {
        setLoading(true);
        setError(null);
        setPermissionDenied(false);
        try {
            const [dashRes, metaRes] = await Promise.all([
                getPerformanceDashboard(),
                getPerformanceMeta()
            ]);
            if (dashRes.data?.success) setDashboard(dashRes.data.data);
            if (metaRes.data?.success) setMeta(metaRes.data.data);
        } catch (err) {
            if (err.response?.status === 403) {
                setPermissionDenied(true);
            } else {
                setError(err.response?.data?.message || "Failed to load performance dashboard.");
            }
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => { loadAll(); }, 0);
        return () => clearTimeout(timer);
    }, [loadAll]);

    const handleCreateCheckin = async (e) => {
        e.preventDefault();
        if (!checkinForm.scheduled_at) {
            toast.error("Please select a date and time.");
            return;
        }
        try {
            await createOneOnOneCheckin({
                employee_id: checkinForm.employee_id ? Number(checkinForm.employee_id) : meta?.currentUserId,
                scheduled_at: checkinForm.scheduled_at,
                employee_talking_points_json: checkinForm.talking_point ? [checkinForm.talking_point] : []
            });
            toast.success("1:1 check-in scheduled.");
            setShowCheckinModal(false);
            setCheckinForm({ employee_id: "", scheduled_at: "", talking_point: "" });
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to schedule 1:1 check-in.");
        }
    };

    const handleCompleteCheckin = async (ci) => {
        try {
            await updateOneOnOneCheckin(ci.id, { status: "COMPLETED" });
            toast.success("1:1 check-in marked completed.");
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update check-in.");
        }
    };

    const activeCycle = dashboard?.activeCycles?.[0] || null;
    const latestMyReview = dashboard?.myReviews?.[0] || null;

    const actionItems = [];
    if (latestMyReview && ["NOT_STARTED", "SELF_IN_PROGRESS"].includes(latestMyReview.status)) {
        actionItems.push({
            id: "self-review",
            title: `Complete your self-assessment for ${latestMyReview.cycle_name}`,
            subtitle: latestMyReview.self_review_deadline
                ? `Due by ${String(latestMyReview.self_review_deadline).slice(0, 10)}`
                : "Pending your reflection and submission",
            cta: latestMyReview.status === "SELF_IN_PROGRESS" ? "Resume Review" : "Start Review",
            onClick: () => navigate(`/performance/self-assessment/${latestMyReview.id}`),
            tone: "bg-blue-50 border-blue-200 text-[#17365D]"
        });
    }
    if ((dashboard?.pendingPeerRequests?.length || 0) > 0) {
        actionItems.push({
            id: "peer-requests",
            title: `Reply to ${dashboard.pendingPeerRequests.length} peer feedback request${dashboard.pendingPeerRequests.length > 1 ? "s" : ""}`,
            subtitle: "Share constructive 360° feedback with your colleagues",
            cta: "Give Feedback",
            onClick: () => navigate("/performance/feedback"),
            tone: "bg-sky-50 border-sky-200 text-[#17365D]"
        });
    }
    if ((dashboard?.teamReviewQueue?.length || 0) > 0 && (meta?.permissions?.isAdmin || meta?.permissions?.performance_reviews?.read)) {
        actionItems.push({
            id: "team-reviews",
            title: `Evaluate ${dashboard.teamReviewQueue.length} direct report${dashboard.teamReviewQueue.length > 1 ? "s" : ""}`,
            subtitle: "Team appraisals are waiting for your manager review",
            cta: "Review Team",
            onClick: () => navigate("/performance/manager-review"),
            tone: "bg-indigo-50 border-indigo-200 text-[#17365D]"
        });
    }
    const goalsNeedingUpdate = (dashboard?.myGoals || []).filter((g) => g.status === "AT_RISK" || g.status === "BEHIND" || Number(g.progress_pct || 0) < 100);
    if (goalsNeedingUpdate.length > 0) {
        actionItems.push({
            id: "goals-update",
            title: `Update progress on ${goalsNeedingUpdate.length} active goal${goalsNeedingUpdate.length > 1 ? "s" : ""}`,
            subtitle: (dashboard?.goalsSummary?.atRisk || 0) > 0
                ? `${dashboard.goalsSummary.atRisk} goal(s) marked Needs Attention`
                : "Keep your progress sliders up to date",
            cta: "Update Goals",
            onClick: () => navigate("/performance/goals"),
            tone: "bg-amber-50 border-amber-200 text-amber-900"
        });
    }
    const nextCheckin = (dashboard?.checkins || []).find((c) => c.status === "SCHEDULED");
    if (nextCheckin) {
        actionItems.push({
            id: "next-checkin",
            title: `Upcoming 1:1 with ${Number(nextCheckin.employee_id) === Number(meta?.currentUserId) ? nextCheckin.manager_name : nextCheckin.employee_name}`,
            subtitle: `Scheduled for ${String(nextCheckin.scheduled_at).slice(0, 16).replace("T", " ")}`,
            cta: "Mark Done",
            onClick: () => handleCompleteCheckin(nextCheckin),
            tone: "bg-slate-50 border-[#E2E8F0] text-[#17212F]"
        });
    }

    return (
        <div className="min-h-screen bg-[#F6F8FB] p-4 md:p-6">
            <div className="max-w-7xl mx-auto">
                <PerformanceSubNav screenId="PERF-01" />

                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <div>
                        <h1 className="text-xl font-bold text-[#17212F]">Performance Dashboard</h1>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            onClick={() => setShowCheckinModal(true)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#2878C7] text-white text-xs font-semibold hover:bg-[#2268ae] cursor-pointer"
                        >
                            <Plus className="w-3.5 h-3.5" />
                            Schedule 1:1 Check-in
                        </button>
                        <button
                            onClick={() => navigate("/performance/goals")}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold hover:bg-[#1e4678] cursor-pointer"
                        >
                            <Target className="w-3.5 h-3.5" />
                            Manage OKRs
                        </button>
                    </div>
                </div>

                <StateContainer
                    loading={loading}
                    error={error}
                    permissionDenied={permissionDenied}
                    onRetry={loadAll}
                >
                    {/* Action-First Checklist */}
                    <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 mb-5">
                        <div className="flex items-center justify-between gap-2 mb-3">
                            <div className="flex items-center gap-2">
                                <ListChecks className="w-4 h-4 text-[#2878C7]" />
                                <h2 className="text-sm font-bold text-[#17212F]">
                                    What’s Waiting for You ({actionItems.length})
                                </h2>
                            </div>
                        </div>
                        {actionItems.length === 0 ? (
                            <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
                                <Sparkles className="w-4 h-4 text-emerald-600" />
                                You’re all caught up! No pending reviews, feedback requests, or overdue check-ins right now.
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                                {actionItems.map((item) => (
                                    <div key={item.id} className={`p-3 rounded-lg border flex items-center justify-between gap-3 ${item.tone}`}>
                                        <div className="min-w-0">
                                            <div className="text-xs font-bold truncate">{item.title}</div>
                                            <div className="text-[11px] opacity-80 truncate">{item.subtitle}</div>
                                        </div>
                                        <button
                                            onClick={item.onClick}
                                            className="px-3 py-1.5 rounded-lg bg-[#17365D] text-white text-[11px] font-semibold whitespace-nowrap hover:bg-[#1e4678] cursor-pointer shrink-0"
                                        >
                                            {item.cta}
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Summary KPI Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                        <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
                            <div className="flex items-center justify-between text-xs font-semibold text-[#5B6573]">
                                <span>Goal Attainment</span>
                                <Target className="w-4 h-4 text-[#2878C7]" />
                            </div>
                            <div className="mt-2 flex items-baseline gap-2">
                                <span className="text-2xl font-bold text-[#17212F]">
                                    {dashboard?.overallGoalProgress ?? 0}%
                                </span>
                                <span className="text-xs text-[#5B6573]">
                                    across {dashboard?.goalsSummary?.total ?? 0} active goals
                                </span>
                            </div>
                            <div className="mt-2 flex gap-3 text-[11px] font-semibold">
                                <span className="text-emerald-600">{dashboard?.goalsSummary?.onTrack ?? 0} On Track</span>
                                <span className="text-amber-600">{dashboard?.goalsSummary?.atRisk ?? 0} At Risk</span>
                            </div>
                        </div>

                        <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
                            <div className="flex items-center justify-between text-xs font-semibold text-[#5B6573]">
                                <span>Active Review Cycle</span>
                                <Calendar className="w-4 h-4 text-[#2878C7]" />
                            </div>
                            <div className="mt-2">
                                <div className="text-sm font-bold text-[#17212F] truncate">
                                    {activeCycle ? activeCycle.name : "No Active Cycle"}
                                </div>
                                <div className="text-xs text-[#5B6573] mt-1">
                                    {latestMyReview
                                        ? `Your Status: ${formatLabel(REVIEW_STATUS_LABELS, latestMyReview.status)}`
                                        : activeCycle
                                            ? `Ends ${String(activeCycle.end_date).slice(0, 10)}`
                                            : "Awaiting HR cycle launch"}
                                </div>
                            </div>
                            {latestMyReview && (
                                <button
                                    onClick={() => navigate(`/performance/self-assessment/${latestMyReview.id}`)}
                                    className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#2878C7] hover:underline cursor-pointer"
                                >
                                    Open Self-Assessment <ArrowRight className="w-3 h-3" />
                                </button>
                            )}
                        </div>

                        <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
                            <div className="flex items-center justify-between text-xs font-semibold text-[#5B6573]">
                                <span>Pending Peer Requests</span>
                                <MessageSquare className="w-4 h-4 text-[#2878C7]" />
                            </div>
                            <div className="mt-2 flex items-baseline gap-2">
                                <span className="text-2xl font-bold text-[#17212F]">
                                    {dashboard?.pendingPeerRequests?.length ?? 0}
                                </span>
                                <span className="text-xs text-[#5B6573]">360° reviews awaiting input</span>
                            </div>
                            <button
                                onClick={() => navigate("/performance/feedback")}
                                className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#2878C7] hover:underline cursor-pointer"
                            >
                                Go to Peer Feedback <ArrowRight className="w-3 h-3" />
                            </button>
                        </div>

                        <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
                            <div className="flex items-center justify-between text-xs font-semibold text-[#5B6573]">
                                <span>Manager Review Queue</span>
                                <Users className="w-4 h-4 text-[#2878C7]" />
                            </div>
                            <div className="mt-2 flex items-baseline gap-2">
                                <span className="text-2xl font-bold text-[#17212F]">
                                    {dashboard?.teamReviewQueue?.length ?? 0}
                                </span>
                                <span className="text-xs text-[#5B6573]">direct reports pending</span>
                            </div>
                            {(meta?.permissions?.isAdmin || meta?.permissions?.performance_reviews?.read) && (
                                <button
                                    onClick={() => navigate("/performance/manager-review")}
                                    className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#2878C7] hover:underline cursor-pointer"
                                >
                                    Review Team <ArrowRight className="w-3 h-3" />
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Main Split Grid */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        {/* My Active OKRs */}
                        <div className="lg:col-span-2 bg-white border border-[#E2E8F0] rounded-xl p-5">
                            <div className="flex items-center justify-between mb-4">
                                <h2 className="text-sm font-bold text-[#17212F]">My Active Goals & OKRs</h2>
                                <button
                                    onClick={() => navigate("/performance/goals")}
                                    className="text-xs font-semibold text-[#2878C7] hover:underline cursor-pointer"
                                >
                                    View Full Tree →
                                </button>
                            </div>
                            {(!dashboard?.myGoals || dashboard.myGoals.length === 0) ? (
                                <div className="py-8 text-center text-xs text-[#5B6573]">
                                    No goals assigned yet. Create your first OKR or adopt a KPI from the library.
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    {dashboard.myGoals.map((g) => (
                                        <div key={g.id} className="p-3.5 rounded-lg border border-[#E2E8F0] bg-[#F6F8FB]/50">
                                            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                                                <div className="flex items-center gap-2">
                                                    <span className="px-2 py-0.5 rounded bg-slate-100 text-[#17365D] text-[10px] font-bold">
                                                        {formatLabel(GOAL_TYPE_LABELS, g.goal_type)}
                                                    </span>
                                                    <span className="text-sm font-semibold text-[#17212F]">{g.title}</span>
                                                </div>
                                                <span className="text-[11px] font-semibold text-[#5B6573]">
                                                    {g.period_label} · {g.current_value}/{g.target_value} {g.metric_unit}
                                                </span>
                                            </div>
                                            <GoalProgressSlider value={g.progress_pct} label={`Status: ${formatLabel(GOAL_STATUS_LABELS, g.status)}`} />
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* 1:1 Check-ins & Recent Feedback */}
                        <div className="space-y-6">
                            <div className="bg-white border border-[#E2E8F0] rounded-xl p-5">
                                <div className="flex items-center justify-between mb-3">
                                    <h2 className="text-sm font-bold text-[#17212F]">1:1 Check-ins</h2>
                                    <button
                                        onClick={() => setShowCheckinModal(true)}
                                        className="text-xs font-semibold text-[#2878C7] hover:underline cursor-pointer"
                                    >
                                        + New
                                    </button>
                                </div>
                                {(!dashboard?.checkins || dashboard.checkins.length === 0) ? (
                                    <p className="text-xs text-[#5B6573] py-4 text-center">No 1:1 check-ins scheduled yet.</p>
                                ) : (
                                    <div className="space-y-2.5">
                                        {dashboard.checkins.map((ci) => (
                                            <div key={ci.id} className="p-3 rounded-lg border border-[#E2E8F0] flex items-start justify-between gap-2">
                                                <div>
                                                    <div className="text-xs font-semibold text-[#17212F]">
                                                        {ci.employee_name} ↔ {ci.manager_name}
                                                    </div>
                                                    <div className="text-[11px] text-[#5B6573] flex items-center gap-1 mt-0.5">
                                                        <Clock className="w-3 h-3" />
                                                        {String(ci.scheduled_at).slice(0, 16).replace("T", " ")}
                                                    </div>
                                                    {Array.isArray(ci.employee_talking_points_json) && ci.employee_talking_points_json[0] && (
                                                        <p className="text-[11px] text-[#5B6573] mt-1 italic">
                                                            “{ci.employee_talking_points_json[0]}”
                                                        </p>
                                                    )}
                                                </div>
                                                {ci.status === "SCHEDULED" ? (
                                                    <button
                                                        onClick={() => handleCompleteCheckin(ci)}
                                                        className="px-2 py-1 rounded bg-emerald-50 text-emerald-700 text-[10px] font-semibold hover:bg-emerald-100 cursor-pointer"
                                                    >
                                                        Complete
                                                    </button>
                                                ) : (
                                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            <div className="bg-white border border-[#E2E8F0] rounded-xl p-5">
                                <div className="flex items-center justify-between mb-3">
                                    <h2 className="text-sm font-bold text-[#17212F]">Recent Feedback</h2>
                                    <button
                                        onClick={() => navigate("/performance/feedback")}
                                        className="text-xs font-semibold text-[#2878C7] hover:underline cursor-pointer"
                                    >
                                        History →
                                    </button>
                                </div>
                                {dashboard?.withheldFeedbackCount > 0 && (
                                    <div className="mb-3 p-2.5 rounded-lg bg-sky-50 border border-sky-200 text-[11px] text-[#17365D]">
                                        {dashboard.withheldFeedbackCount} peer response(s) are held until cycle disclosure / minimum anonymity threshold is reached.
                                    </div>
                                )}
                                {(!dashboard?.recentFeedback || dashboard.recentFeedback.length === 0) ? (
                                    <p className="text-xs text-[#5B6573] py-4 text-center">No disclosed feedback yet.</p>
                                ) : (
                                    <div className="space-y-3">
                                        {dashboard.recentFeedback.map((fb) => (
                                            <div key={fb.id} className="p-3 rounded-lg border border-[#E2E8F0] space-y-1.5">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-xs font-bold text-[#17212F]">{fb.author_name}</span>
                                                    <AnonymityBadge mode={fb.anonymity_mode} />
                                                </div>
                                                {fb.strengths && <p className="text-xs text-[#17212F]">{fb.strengths}</p>}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </StateContainer>
            </div>

            {showCheckinModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleCreateCheckin} className="bg-white rounded-xl border border-[#E2E8F0] w-full max-w-md p-5 space-y-4">
                        <h3 className="text-base font-bold text-[#17212F]">Schedule 1:1 Performance Check-in</h3>
                        {(meta?.permissions?.isAdmin || (meta?.managedUserIds?.length > 0)) && (
                            <div>
                                <label className="block text-xs font-semibold text-[#17212F] mb-1">Employee</label>
                                <select
                                    value={checkinForm.employee_id}
                                    onChange={(e) => setCheckinForm({ ...checkinForm, employee_id: e.target.value })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                >
                                    <option value="">Myself</option>
                                    {(meta?.users || []).map((u) => (
                                        <option key={u.id} value={u.id}>{u.name}</option>
                                    ))}
                                </select>
                            </div>
                        )}
                        <div>
                            <label className="block text-xs font-semibold text-[#17212F] mb-1">Date & Time *</label>
                            <input
                                type="datetime-local"
                                required
                                value={checkinForm.scheduled_at}
                                onChange={(e) => setCheckinForm({ ...checkinForm, scheduled_at: e.target.value })}
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-[#17212F] mb-1">Talking Point / Agenda</label>
                            <textarea
                                rows={3}
                                value={checkinForm.talking_point}
                                onChange={(e) => setCheckinForm({ ...checkinForm, talking_point: e.target.value })}
                                placeholder="Key blockers, OKR wins, or coaching topic..."
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                            />
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button
                                type="button"
                                onClick={() => setShowCheckinModal(false)}
                                className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#5B6573] cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                className="px-4 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                            >
                                Save Check-in
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
