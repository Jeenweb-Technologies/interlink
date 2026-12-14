import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import DashboardWidgetShell from "../DashboardWidgetShell";
import { getProjects, getPortfolioMetrics } from "../../../api/projectApi";
import { parseDateSafe } from "../dashboardHelpers";

const HEALTH_STYLE = {
    on_track: { label: "On Track", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    at_risk: { label: "At Risk", cls: "bg-amber-50 text-amber-700 border-amber-200" },
    delayed: { label: "Delayed", cls: "bg-rose-50 text-rose-700 border-rose-200" },
    completed: { label: "Completed", cls: "bg-blue-50 text-blue-700 border-blue-200" }
};

function computeProjectHealth(project) {
    if (project.status === "completed") return "completed";
    const progress = Number(project.progress_percentage || 0);
    const end = parseDateSafe(project.end_date);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (end && end < today && progress < 100) return "delayed";
    if (Number(project.approved_budget) > 0 && Number(project.actual_cost) > Number(project.approved_budget)) {
        return "delayed";
    }
    if (end && (end - today) / 86400000 < 7 && progress < 75) return "at_risk";
    return "on_track";
}

export default function ProjectsOverviewWidget({
    shellProps,
    refreshSignal = 0
}) {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [projects, setProjects] = useState([]);
    const [portfolio, setPortfolio] = useState(null);
    const [tab, setTab] = useState("projects"); // 'projects' | 'milestones'

    const loadData = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const [projRes, metricsRes] = await Promise.allSettled([
                getProjects(),
                getPortfolioMetrics()
            ]);

            if (projRes.status === "fulfilled" && projRes.value?.data?.success) {
                setProjects(projRes.value.data.data || projRes.value.data.projects || []);
            }
            if (metricsRes.status === "fulfilled" && metricsRes.value?.data?.success) {
                setPortfolio(metricsRes.value.data.data || null);
            }
            if (projRes.status === "rejected" && metricsRes.status === "rejected") {
                setError("Failed to load projects overview.");
            }
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load projects.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadData();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadData, refreshSignal]);

    const activeProjects = useMemo(
        () =>
            projects
                .filter((p) => p.status === "active" || p.status === "planning" || p.status === "on_hold")
                .slice(0, 8),
        [projects]
    );

    const milestones = useMemo(() => {
        const overdue = (portfolio?.overdueMilestones || []).map((m) => ({ ...m, _overdue: true }));
        const upcoming = (portfolio?.upcomingMilestones || []).map((m) => ({ ...m, _overdue: false }));
        return [...overdue, ...upcoming].slice(0, 8);
    }, [portfolio]);

    const health = portfolio?.health || {};

    return (
        <DashboardWidgetShell
            title="Projects & Milestones"
            icon="fa-solid fa-diagram-project"
            accent="indigo"
            count={activeProjects.length}
            loading={loading}
            error={error}
            onRetry={loadData}
            onRefresh={loadData}
            viewAllLabel="Portfolio"
            onViewAll={() => navigate("/projects")}
            headerExtra={
                <div className="flex items-center bg-slate-100 rounded-lg p-0.5">
                    <button
                        type="button"
                        onClick={() => setTab("projects")}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold cursor-pointer ${
                            tab === "projects" ? "bg-white text-slate-800 shadow-2xs" : "text-slate-500"
                        }`}
                    >
                        Projects
                    </button>
                    <button
                        type="button"
                        onClick={() => setTab("milestones")}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold cursor-pointer ${
                            tab === "milestones" ? "bg-white text-slate-800 shadow-2xs" : "text-slate-500"
                        }`}
                    >
                        Milestones ({milestones.length})
                    </button>
                </div>
            }
            footer={
                <>
                    <div className="flex items-center gap-3">
                        <span className="inline-flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                            {health.onTrack ?? 0} On Track
                        </span>
                        <span className="inline-flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                            {health.atRisk ?? 0} At Risk
                        </span>
                        <span className="inline-flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                            {health.delayed ?? 0} Delayed
                        </span>
                    </div>
                    <button
                        type="button"
                        onClick={() => navigate("/projects")}
                        className="text-[#0056cf] font-semibold hover:underline cursor-pointer"
                    >
                        All Projects →
                    </button>
                </>
            }
            {...shellProps}
        >
            <div className="divide-y divide-slate-100 max-h-[320px] overflow-y-auto">
                {tab === "projects" ? (
                    activeProjects.length === 0 ? (
                        <div className="p-8 text-center text-xs text-slate-400">
                            No active projects found in this workspace.
                        </div>
                    ) : (
                        activeProjects.map((proj) => {
                            const pct = Math.min(100, Math.max(0, Math.round(Number(proj.progress_percentage || 0))));
                            const healthKey = computeProjectHealth(proj);
                            const badge = HEALTH_STYLE[healthKey] || HEALTH_STYLE.on_track;
                            return (
                                <div
                                    key={proj.id}
                                    onClick={() => navigate(`/projects/${proj.id}`)}
                                    className="px-4 sm:px-5 py-3 hover:bg-slate-50/90 transition-colors cursor-pointer space-y-1.5"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="min-w-0">
                                            <span className="text-xs font-bold text-slate-800 truncate block">
                                                {proj.name}
                                            </span>
                                            <span className="text-[11px] text-slate-500">
                                                {proj.code}
                                                {proj.end_date
                                                    ? ` · Due ${new Date(proj.end_date).toLocaleDateString([], { month: "short", day: "numeric" })}`
                                                    : ""}
                                            </span>
                                        </div>
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${badge.cls}`}>
                                            {badge.label}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2.5">
                                        <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                            <div
                                                className={`h-full rounded-full transition-all ${
                                                    healthKey === "delayed"
                                                        ? "bg-rose-500"
                                                        : healthKey === "at_risk"
                                                          ? "bg-amber-500"
                                                          : "bg-indigo-600"
                                                }`}
                                                style={{ width: `${pct}%` }}
                                            />
                                        </div>
                                        <span className="text-[11px] font-semibold text-slate-600 w-8 text-right">
                                            {pct}%
                                        </span>
                                    </div>
                                </div>
                            );
                        })
                    )
                ) : milestones.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-400">
                        No upcoming or overdue milestones.
                    </div>
                ) : (
                    milestones.map((ms) => (
                        <div
                            key={ms.id}
                            onClick={() => navigate(`/projects/${ms.project_id}`)}
                            className="px-4 sm:px-5 py-3 hover:bg-slate-50/90 transition-colors cursor-pointer flex items-center justify-between gap-3"
                        >
                            <div className="min-w-0">
                                <div className="text-xs font-semibold text-slate-800 truncate">{ms.title}</div>
                                <div className="text-[11px] text-slate-500 truncate">
                                    {ms.project_code ? `${ms.project_code} · ` : ""}
                                    {ms.project_name}
                                    {ms.phase_name ? ` · ${ms.phase_name}` : ""}
                                </div>
                            </div>
                            <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${
                                    ms._overdue
                                        ? "bg-rose-50 text-rose-700 border-rose-200"
                                        : "bg-sky-50 text-sky-700 border-sky-200"
                                }`}
                            >
                                {ms._overdue
                                    ? `${ms.days_overdue}d overdue`
                                    : ms.days_remaining === 0
                                      ? "Due Today"
                                      : `In ${ms.days_remaining}d`}
                            </span>
                        </div>
                    ))
                )}
            </div>
        </DashboardWidgetShell>
    );
}
