import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import DashboardWidgetShell from "../DashboardWidgetShell";
import { getActiveTimer, getTasks, startTimer, stopTimer, discardTimer } from "../../../api/taskApi";
import { getCurrentTimesheet } from "../../../api/timesheetApi";
import { getTodayAttendance, recordClockEvent } from "../../../api/attendanceApi";
import { formatDurationClock, parseDateSafe } from "../dashboardHelpers";

export default function TimeTrackerWidget({
    user,
    canTasks = false,
    canTimesheets = false,
    canAttendance = false,
    shellProps,
    refreshSignal = 0,
    onStatsChange
}) {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [activeTimer, setActiveTimer] = useState(null);
    const [elapsedSeconds, setElapsedSeconds] = useState(0);
    const [taskChoices, setTaskChoices] = useState([]);
    const [selectedTaskId, setSelectedTaskId] = useState("");
    const [timesheet, setTimesheet] = useState(null);
    const [attendance, setAttendance] = useState(null);
    const [busyAction, setBusyAction] = useState(false);

    const userId = user?.id;

    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            const [timerRes, tasksRes, tsRes, attRes] = await Promise.allSettled([
                canTasks ? getActiveTimer() : Promise.resolve(null),
                canTasks && userId ? getTasks({ assignee_id: userId }) : Promise.resolve(null),
                canTimesheets ? getCurrentTimesheet() : Promise.resolve(null),
                canAttendance ? getTodayAttendance() : Promise.resolve(null)
            ]);

            if (timerRes.status === "fulfilled" && timerRes.value?.data?.success) {
                setActiveTimer(timerRes.value.data.data || null);
            }
            if (tasksRes.status === "fulfilled" && tasksRes.value?.data?.success) {
                const raw = tasksRes.value.data.tasks || tasksRes.value.data.data || [];
                const open = raw.filter((t) => t.status !== "done" && t.status !== "cancelled");
                setTaskChoices(open);
                if (open.length > 0) {
                    setSelectedTaskId((prev) => prev || String(open[0].id));
                }
            }
            if (tsRes.status === "fulfilled" && tsRes.value?.data?.success) {
                setTimesheet(tsRes.value.data.data || null);
            }
            if (attRes.status === "fulfilled" && attRes.value?.data?.success) {
                setAttendance(attRes.value.data.data || null);
            }
        } finally {
            setLoading(false);
        }
    }, [canTasks, canTimesheets, canAttendance, userId]);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadData();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadData, refreshSignal]);

    // Tick active stopwatch every second
    useEffect(() => {
        if (!activeTimer?.start_time) return;
        const compute = () => {
            const start = parseDateSafe(activeTimer.start_time);
            if (!start) return 0;
            return Math.max(0, Math.floor((Date.now() - start.getTime()) / 1000));
        };
        const initTimer = setTimeout(() => setElapsedSeconds(compute()), 0);
        const id = setInterval(() => setElapsedSeconds(compute()), 1000);
        return () => {
            clearTimeout(initTimer);
            clearInterval(id);
        };
    }, [activeTimer]);

    const displayElapsedSeconds = activeTimer?.start_time ? elapsedSeconds : 0;

    const weeklyTotalHours = Number(timesheet?.timesheet?.total_hours || timesheet?.total_hours || 0);
    const weeklyBillableHours = Number(timesheet?.timesheet?.billable_hours || timesheet?.billable_hours || 0);

    useEffect(() => {
        onStatsChange?.({
            hasActiveTimer: Boolean(activeTimer),
            weeklyHours: weeklyTotalHours
        });
    }, [activeTimer, weeklyTotalHours, onStatsChange]);

    const handleStartTimer = async () => {
        if (!selectedTaskId || busyAction) return;
        setBusyAction(true);
        try {
            const res = await startTimer(selectedTaskId);
            if (res.data?.success) {
                toast.success("Timer started");
                await loadData();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to start timer");
        } finally {
            setBusyAction(false);
        }
    };

    const handleStopTimer = async () => {
        if (busyAction) return;
        setBusyAction(true);
        try {
            const res = await stopTimer({ elapsed_seconds: displayElapsedSeconds, is_billable: true });
            if (res.data?.success) {
                toast.success("Time logged to task");
                setActiveTimer(null);
                await loadData();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to stop timer");
        } finally {
            setBusyAction(false);
        }
    };

    const handleDiscardTimer = async () => {
        if (busyAction) return;
        setBusyAction(true);
        try {
            await discardTimer();
            toast.success("Timer discarded");
            setActiveTimer(null);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to discard timer");
        } finally {
            setBusyAction(false);
        }
    };

    const handleAttendanceClock = async (eventType) => {
        if (busyAction) return;
        setBusyAction(true);
        try {
            const res = await recordClockEvent({ event_type: eventType, location_type: "OFFICE" });
            if (res.data?.success) {
                setAttendance(res.data.data || null);
                toast.success(eventType === "CLOCK_IN" ? "Clocked in" : "Clocked out");
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Clock action failed");
        } finally {
            setBusyAction(false);
        }
    };

    const attStatus = attendance?.currentStatus || attendance?.status || "NOT_CLOCKED_IN";
    const isClockedIn = attStatus === "CLOCKED_IN" || attStatus === "ON_BREAK";
    const targetHours = 40;
    const weekPct = Math.min(100, Math.round((weeklyTotalHours / targetHours) * 100));

    return (
        <DashboardWidgetShell
            title="Time & Attendance"
            icon="fa-solid fa-stopwatch"
            accent="emerald"
            loading={loading}
            onRefresh={loadData}
            viewAllLabel={canTimesheets ? "Timesheets" : "Tasks"}
            onViewAll={() => navigate(canTimesheets ? "/timesheets" : "/tasks")}
            footer={
                <>
                    <span>
                        {canTimesheets ? `${weeklyBillableHours.toFixed(1)}h billable this week` : "Task Stopwatch"}
                    </span>
                    {canAttendance && (
                        <button
                            type="button"
                            onClick={() => navigate("/attendance")}
                            className="text-[#0056cf] font-semibold hover:underline cursor-pointer"
                        >
                            Attendance →
                        </button>
                    )}
                </>
            }
            {...shellProps}
        >
            <div className="p-4 sm:p-5 space-y-4">
                {/* Active Task Stopwatch */}
                {canTasks && (
                    <div className="p-3.5 rounded-lg border border-slate-200 bg-white space-y-2.5">
                        {activeTimer ? (
                            <>
                                <div className="flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                                            Running Timer
                                        </span>
                                        <div
                                            onClick={() => navigate(`/tasks?taskId=${activeTimer.task_id}`)}
                                            className="text-xs font-bold text-slate-800 truncate cursor-pointer hover:underline"
                                        >
                                            {activeTimer.task_code ? `${activeTimer.task_code} · ` : ""}
                                            {activeTimer.title}
                                        </div>
                                    </div>
                                    <span className="font-mono text-base font-bold text-slate-900 shrink-0">
                                        {formatDurationClock(displayElapsedSeconds)}
                                    </span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        disabled={busyAction}
                                        onClick={handleStopTimer}
                                        className="flex-1 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-50"
                                    >
                                        <i className="fa-solid fa-stop mr-1.5"></i>
                                        Stop &amp; Log
                                    </button>
                                    <button
                                        type="button"
                                        disabled={busyAction}
                                        onClick={handleDiscardTimer}
                                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-600 hover:text-rose-600 cursor-pointer disabled:opacity-50"
                                    >
                                        Discard
                                    </button>
                                </div>
                            </>
                        ) : (
                            <div className="space-y-2">
                                <div className="text-[11px] font-semibold text-slate-600">
                                    Start Task Timer
                                </div>
                                <div className="flex items-center gap-2">
                                    <select
                                        value={selectedTaskId}
                                        onChange={(e) => setSelectedTaskId(e.target.value)}
                                        className="flex-1 min-w-0 text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-emerald-500"
                                    >
                                        {taskChoices.length === 0 ? (
                                            <option value="">No active assigned tasks</option>
                                        ) : (
                                            taskChoices.map((t) => (
                                                <option key={t.id} value={t.id}>
                                                    {t.task_code ? `${t.task_code}: ` : ""}
                                                    {t.title}
                                                </option>
                                            ))
                                        )}
                                    </select>
                                    <button
                                        type="button"
                                        disabled={!selectedTaskId || busyAction}
                                        onClick={handleStartTimer}
                                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-40 shrink-0"
                                    >
                                        <i className="fa-solid fa-play mr-1"></i>
                                        Start
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* Weekly Timesheet Progress */}
                {canTimesheets && (
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-700">This Week&apos;s Timesheet</span>
                            <span className="font-bold text-slate-900">
                                {weeklyTotalHours.toFixed(1)}h{" "}
                                <span className="text-slate-400 font-normal">/ {targetHours}h</span>
                            </span>
                        </div>
                        <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                                className="h-full bg-gradient-to-r from-emerald-500 to-teal-500 rounded-full transition-all"
                                style={{ width: `${weekPct}%` }}
                            />
                        </div>
                    </div>
                )}

                {/* Attendance Quick Status */}
                {canAttendance && (
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                        <div className="text-xs">
                            <span className="text-slate-500">Attendance: </span>
                            <span className={`font-bold ${isClockedIn ? "text-emerald-700" : "text-slate-700"}`}>
                                {attStatus.replace(/_/g, " ")}
                            </span>
                        </div>
                        {attStatus === "NOT_CLOCKED_IN" && (
                            <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => handleAttendanceClock("CLOCK_IN")}
                                className="px-3 py-1 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50"
                            >
                                Clock In
                            </button>
                        )}
                        {attStatus === "CLOCKED_IN" && (
                            <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => handleAttendanceClock("CLOCK_OUT")}
                                className="px-3 py-1 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer disabled:opacity-50"
                            >
                                Clock Out
                            </button>
                        )}
                    </div>
                )}
            </div>
        </DashboardWidgetShell>
    );
}
