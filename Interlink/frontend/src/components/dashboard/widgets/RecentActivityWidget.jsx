import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import DashboardWidgetShell from "../DashboardWidgetShell";
import { getDashboardActivity } from "../../../api/dashboardApi";
import { formatRelativeTime } from "../dashboardHelpers";

const SOURCE_ICON = {
    task: { icon: "fa-solid fa-list-check", cls: "bg-blue-50 text-blue-600" },
    meeting_invite: { icon: "fa-solid fa-video", cls: "bg-emerald-50 text-emerald-600" },
    calendar: { icon: "fa-solid fa-calendar-days", cls: "bg-sky-50 text-sky-600" },
    reminder: { icon: "fa-solid fa-bell", cls: "bg-amber-50 text-amber-600" },
    approval: { icon: "fa-solid fa-stamp", cls: "bg-indigo-50 text-indigo-600" },
    notification: { icon: "fa-solid fa-circle-info", cls: "bg-violet-50 text-violet-600" }
};

export default function RecentActivityWidget({
    shellProps,
    refreshSignal = 0
}) {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [activities, setActivities] = useState([]);

    const loadActivity = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const res = await getDashboardActivity({ limit: 15 });
            if (res.data?.success) {
                setActivities(Array.isArray(res.data.data) ? res.data.data : []);
            } else {
                setError("Could not load activity feed.");
            }
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load activity feed.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadActivity();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadActivity, refreshSignal]);

    return (
        <DashboardWidgetShell
            title="Recent Activity"
            icon="fa-solid fa-bolt"
            accent="violet"
            count={activities.length}
            loading={loading}
            error={error}
            onRetry={loadActivity}
            onRefresh={loadActivity}
            footer={
                <span>Live updates across tasks &amp; notifications</span>
            }
            {...shellProps}
        >
            <div className="divide-y divide-slate-100 max-h-[320px] overflow-y-auto">
                {activities.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-400">
                        No recent activity recorded yet.
                    </div>
                ) : (
                    activities.map((act) => {
                        const style = SOURCE_ICON[act.source] || SOURCE_ICON[act.action] || SOURCE_ICON.notification;
                        return (
                            <div
                                key={act.id}
                                onClick={() => act.deep_link && navigate(act.deep_link)}
                                className={`px-4 sm:px-5 py-2.5 flex items-start gap-2.5 transition-colors ${
                                    act.deep_link ? "hover:bg-slate-50/90 cursor-pointer" : ""
                                }`}
                            >
                                <span className={`w-7 h-7 rounded-lg flex items-center justify-center text-[11px] shrink-0 mt-0.5 ${style.cls}`}>
                                    <i className={style.icon}></i>
                                </span>
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-semibold text-slate-800 truncate">
                                            {act.title}
                                        </span>
                                        <span className="text-[10px] text-slate-400 shrink-0">
                                            {formatRelativeTime(act.created_at)}
                                        </span>
                                    </div>
                                    {act.description && (
                                        <p className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                                            {act.actor_name ? `${act.actor_name}: ` : ""}
                                            {act.description}
                                        </p>
                                    )}
                                </div>
                            </div>
                        );
                    })
                )}
            </div>
        </DashboardWidgetShell>
    );
}
