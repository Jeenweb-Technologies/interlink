import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import DashboardWidgetShell from "../DashboardWidgetShell";
import { ThemedButton } from "../../ui/ThemedControls";
import { getCalendarFeed } from "../../../api/calendarApi";
import { parseDateSafe } from "../dashboardHelpers";

const toYMD = (d) => {
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const SOURCE_META = {
    meeting: { icon: "fa-solid fa-video", badge: "Meeting", cls: "bg-cyan-50 text-cyan-700 border-cyan-200" },
    event: { icon: "fa-solid fa-calendar-day", badge: "Event", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" },
    task: { icon: "fa-solid fa-list-check", badge: "Task Due", cls: "org-accent-badge" },
    project: { icon: "fa-solid fa-flag-checkered", badge: "Milestone", cls: "bg-violet-50 text-violet-700 border-violet-200" },
    reminder: { icon: "fa-solid fa-bell", badge: "Reminder", cls: "bg-amber-50 text-amber-700 border-amber-200" }
};

export default function AgendaEventsWidget({
    shellProps,
    refreshSignal = 0,
    onStatsChange
}) {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [items, setItems] = useState([]);
    const [filterType, setFilterType] = useState("all"); // 'all' | 'events_meetings'

    const loadAgenda = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const start = new Date();
            const end = new Date();
            end.setDate(end.getDate() + 7);
            const res = await getCalendarFeed({
                startDate: toYMD(start),
                endDate: toYMD(end)
            });
            if (res.data?.success) {
                const raw = Array.isArray(res.data.data) ? res.data.data : [];
                raw.sort((a, b) => (parseDateSafe(a.startTime)?.getTime() || 0) - (parseDateSafe(b.startTime)?.getTime() || 0));
                setItems(raw);
            } else {
                setError("Could not load agenda.");
            }
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load upcoming schedule.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadAgenda();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadAgenda, refreshSignal]);

    const todayStr = toYMD(new Date());
    const tomorrowDate = new Date();
    tomorrowDate.setDate(tomorrowDate.getDate() + 1);
    const tomorrowStr = toYMD(tomorrowDate);

    const filteredItems = useMemo(() => {
        if (filterType === "events_meetings") {
            return items.filter((i) => i.sourceType === "event" || i.sourceType === "meeting");
        }
        return items;
    }, [items, filterType]);

    const todayCount = useMemo(
        () => items.filter((i) => i.startDateStr === todayStr).length,
        [items, todayStr]
    );

    useEffect(() => {
        onStatsChange?.({ todayCount, weekCount: items.length });
    }, [todayCount, items.length, onStatsChange]);

    const formatDayLabel = (dateStr) => {
        if (dateStr === todayStr) return "Today";
        if (dateStr === tomorrowStr) return "Tomorrow";
        const d = parseDateSafe(dateStr);
        return d ? d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }) : dateStr;
    };

    const formatTimeRange = (item) => {
        if (item.isAllDay) return "All day";
        const d = parseDateSafe(item.startTime);
        if (!d) return "";
        return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    };

    return (
        <DashboardWidgetShell
            title="My Agenda & Events"
            icon="fa-solid fa-calendar-days"
            accent="sky"
            count={filteredItems.length}
            loading={loading}
            error={error}
            onRetry={loadAgenda}
            onRefresh={loadAgenda}
            viewAllLabel="Calendar"
            onViewAll={() => navigate("/calendar")}
            headerExtra={
                <div className="flex items-center bg-slate-100 rounded-lg p-0.5">
                    <button
                        type="button"
                        onClick={() => setFilterType("all")}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold cursor-pointer ${
                            filterType === "all" ? "bg-white text-slate-800 shadow-2xs" : "text-slate-500"
                        }`}
                    >
                        All (7d)
                    </button>
                    <button
                        type="button"
                        onClick={() => setFilterType("events_meetings")}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold cursor-pointer ${
                            filterType === "events_meetings" ? "bg-white text-slate-800 shadow-2xs" : "text-slate-500"
                        }`}
                    >
                        Meetings
                    </button>
                </div>
            }
            footer={
                <>
                    <span>{todayCount} scheduled for today</span>
                    <ThemedButton
                        variant="link"
                        onClick={() => navigate("/calendar")}
                        className="text-[11px]"
                    >
                        Open Calendar →
                    </ThemedButton>
                </>
            }
            {...shellProps}
        >
            <div className="divide-y divide-slate-100 max-h-[320px] overflow-y-auto">
                {filteredItems.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-400">
                        Nothing scheduled over the next 7 days.
                    </div>
                ) : (
                    filteredItems.slice(0, 10).map((item) => {
                        const meta = SOURCE_META[item.sourceType] || SOURCE_META.event;
                        const canJoin = item.sourceType === "meeting" && item.meetingUrl && !item.metadata?.isEnded;

                        return (
                            <div
                                key={item.id}
                                onClick={() => navigate(item.deepLink || "/calendar")}
                                className="px-4 sm:px-5 py-2.5 hover:bg-slate-50/90 transition-colors cursor-pointer flex items-center justify-between gap-2.5"
                            >
                                <div className="flex items-start gap-2.5 min-w-0">
                                    <span
                                        className="w-1.5 h-8 rounded-full shrink-0 mt-0.5"
                                        style={{ backgroundColor: item.color || "#0284c7" }}
                                    />
                                    <div className="min-w-0">
                                        <div className="text-xs font-semibold text-slate-800 truncate">
                                            {item.title}
                                        </div>
                                        <div className="text-[11px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                                            <span className="font-medium text-slate-600">
                                                {formatDayLabel(item.startDateStr)}
                                            </span>
                                            <span>· {formatTimeRange(item)}</span>
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                    {canJoin ? (
                                        <ThemedButton
                                            variant="semantic"
                                            tone="emerald"
                                            size="xs"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                navigate(item.meetingUrl);
                                            }}
                                            className="text-[10px] font-bold"
                                        >
                                            Join
                                        </ThemedButton>
                                    ) : (
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${meta.cls}`}>
                                            {meta.badge}
                                        </span>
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
