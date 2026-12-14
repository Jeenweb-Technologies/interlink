import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import DashboardWidgetShell from "../DashboardWidgetShell";
import { getDashboardMetrics } from "../../../api/taskApi";

const STATUS_META = {
    backlog: { label: "Backlog", color: "bg-slate-400" },
    todo: { label: "To Do", color: "bg-blue-500" },
    in_progress: { label: "In Progress", color: "bg-indigo-500" },
    in_review: { label: "In Review", color: "bg-amber-500" },
    blocked: { label: "Blocked", color: "bg-rose-500" },
    done: { label: "Done", color: "bg-emerald-500" }
};

export default function TaskAnalyticsWidget({
    shellProps,
    refreshSignal = 0
}) {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [data, setData] = useState(null);

    const loadMetrics = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const res = await getDashboardMetrics();
            if (res.data?.success) {
                setData(res.data.data || null);
            }
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load task analytics.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadMetrics();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadMetrics, refreshSignal]);

    const metrics = data?.metrics || {};
    const statuses = (data?.statuses || []).filter((s) => s.status !== "cancelled");
    const totalCount = statuses.reduce((acc, s) => acc + Number(s.count || 0), 0) || 1;
    const workload = (data?.workload || []).slice(0, 4);

    return (
        <DashboardWidgetShell
            title="Task Status & Workload"
            icon="fa-solid fa-chart-pie"
            accent="blue"
            count={Number(metrics.total || 0)}
            loading={loading}
            error={error}
            onRetry={loadMetrics}
            onRefresh={loadMetrics}
            viewAllLabel="Tasks"
            onViewAll={() => navigate("/tasks")}
            footer={
                <>
                    <span>{Number(metrics.completed_this_week || 0)} completed this week</span>
                    <span>{Number(metrics.overdue_count || 0)} overdue</span>
                </>
            }
            {...shellProps}
        >
            <div className="p-4 sm:p-5 space-y-4">
                {/* Stacked status bar */}
                <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                        <span>Status Distribution</span>
                        <span className="text-slate-500">{Number(metrics.total || 0)} tasks</span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
                        {statuses.map((s) => {
                            const meta = STATUS_META[s.status] || { label: s.status, color: "bg-slate-400" };
                            const pct = (Number(s.count || 0) / totalCount) * 100;
                            if (pct <= 0) return null;
                            return (
                                <div
                                    key={s.status}
                                    className={`${meta.color} h-full`}
                                    style={{ width: `${pct}%` }}
                                    title={`${meta.label}: ${s.count}`}
                                />
                            );
                        })}
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                        {statuses.map((s) => {
                            const meta = STATUS_META[s.status] || { label: s.status, color: "bg-slate-400" };
                            return (
                                <span key={s.status} className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                                    <span className={`w-2 h-2 rounded-full ${meta.color}`}></span>
                                    {meta.label}: <strong>{s.count}</strong>
                                </span>
                            );
                        })}
                    </div>
                </div>

                {/* Workload */}
                {workload.length > 0 && (
                    <div className="pt-3 border-t border-slate-100 space-y-2">
                        <div className="text-xs font-semibold text-slate-700">Active Workload</div>
                        {workload.map((w) => (
                            <div key={w.user_id} className="flex items-center justify-between text-[11px]">
                                <span className="text-slate-700 font-medium truncate max-w-[140px]">{w.name}</span>
                                <span className="text-slate-500">
                                    {w.active_tasks} tasks · {Number(w.total_estimated_hours || 0).toFixed(1)}h est
                                </span>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </DashboardWidgetShell>
    );
}
