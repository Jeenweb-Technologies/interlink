import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import DashboardWidgetShell from "../DashboardWidgetShell";
import { ThemedButton } from "../../ui/ThemedControls";
import { getReminders } from "../../../api/reminderApi";
import { formatDueBadge, TONE_BADGE_MAP } from "../dashboardHelpers";

export default function RemindersBookmarksWidget({
    canReminders = false,
    bookmarks = [],
    shellProps,
    refreshSignal = 0
}) {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(canReminders);
    const [error, setError] = useState("");
    const [reminders, setReminders] = useState([]);
    const [tab, setTab] = useState(canReminders ? "reminders" : "bookmarks");

    const loadReminders = useCallback(async () => {
        if (!canReminders) {
            setLoading(false);
            return;
        }
        setLoading(true);
        setError("");
        try {
            const res = await getReminders({ status: "pending", limit: 10 });
            if (res.data?.success) {
                setReminders(res.data.data || []);
            }
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load reminders.");
        } finally {
            setLoading(false);
        }
    }, [canReminders]);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadReminders();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadReminders, refreshSignal]);

    return (
        <DashboardWidgetShell
            title="Reminders & Bookmarks"
            icon="fa-solid fa-bookmark"
            accent="teal"
            count={tab === "reminders" ? reminders.length : bookmarks.length}
            loading={loading}
            error={error}
            onRetry={loadReminders}
            onRefresh={canReminders ? loadReminders : undefined}
            viewAllLabel={canReminders ? "Reminders" : undefined}
            onViewAll={canReminders ? () => navigate("/reminders") : undefined}
            headerExtra={
                canReminders && (
                    <div className="flex items-center bg-slate-100 rounded-lg p-0.5">
                        <button
                            type="button"
                            onClick={() => setTab("reminders")}
                            className={`px-2 py-0.5 rounded-md text-[11px] font-semibold cursor-pointer ${
                                tab === "reminders" ? "bg-white text-slate-800 shadow-2xs" : "text-slate-500"
                            }`}
                        >
                            Reminders
                        </button>
                        <button
                            type="button"
                            onClick={() => setTab("bookmarks")}
                            className={`px-2 py-0.5 rounded-md text-[11px] font-semibold cursor-pointer ${
                                tab === "bookmarks" ? "bg-white text-slate-800 shadow-2xs" : "text-slate-500"
                            }`}
                        >
                            Bookmarks
                        </button>
                    </div>
                )
            }
            footer={
                <>
                    <span>{tab === "reminders" ? "Upcoming alerts & due items" : "Quick workspace shortcuts"}</span>
                    {canReminders && (
                        <ThemedButton
                            variant="link"
                            onClick={() => navigate("/reminders")}
                            className="text-[11px]"
                        >
                            Open Reminders →
                        </ThemedButton>
                    )}
                </>
            }
            {...shellProps}
        >
            {tab === "reminders" && canReminders ? (
                <div className="divide-y divide-slate-100 max-h-[300px] overflow-y-auto">
                    {reminders.length === 0 ? (
                        <div className="p-8 text-center text-xs text-slate-400">
                            No pending due items or reminders.
                        </div>
                    ) : (
                        reminders.slice(0, 6).map((rem) => {
                            const dueAt = rem.status === "snoozed" && rem.snooze_until ? rem.snooze_until : rem.trigger_at;
                            const due = formatDueBadge(dueAt);
                            return (
                                <button
                                    key={rem.id}
                                    type="button"
                                    onClick={() =>
                                        navigate(
                                            rem.deep_link_url && rem.deep_link_url.startsWith("/")
                                                ? rem.deep_link_url
                                                : "/reminders"
                                        )
                                    }
                                    className="w-full text-left px-4 sm:px-5 py-2.5 hover:bg-slate-50/90 transition-colors cursor-pointer flex items-center justify-between gap-2"
                                >
                                    <div className="min-w-0">
                                        <div className="text-xs font-semibold text-slate-800 truncate">{rem.title}</div>
                                        <div className="text-[11px] text-slate-500 capitalize truncate">
                                            {rem.source_type ? rem.source_type.replace(/_/g, " ") : "Reminder"}
                                        </div>
                                    </div>
                                    <span className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-medium border ${TONE_BADGE_MAP[due.tone]}`}>
                                        {due.label}
                                    </span>
                                </button>
                            );
                        })
                    )}
                </div>
            ) : (
                <div className="p-4 grid grid-cols-2 gap-2.5 max-h-[300px] overflow-y-auto">
                    {bookmarks.map((bm) => (
                        <button
                            key={bm.path}
                            type="button"
                            onClick={() => navigate(bm.path)}
                            className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 bg-white org-accent-hover-card text-left transition-colors cursor-pointer group"
                        >
                            <span className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-xs text-slate-600 group-hover:text-[var(--org-rail-accent,#0056cf)] shrink-0">
                                <i className={bm.icon || "fa-solid fa-link"}></i>
                            </span>
                            <span className="text-xs font-semibold text-slate-700 group-hover:text-slate-900 truncate">
                                {bm.label}
                            </span>
                        </button>
                    ))}
                </div>
            )}
        </DashboardWidgetShell>
    );
}
