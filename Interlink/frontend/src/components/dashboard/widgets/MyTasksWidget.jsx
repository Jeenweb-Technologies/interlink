import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import DashboardWidgetShell from "../DashboardWidgetShell";
import { ThemedButton } from "../../ui/ThemedControls";
import { getTasks, updateTask, createTask } from "../../../api/taskApi";
import {
    parseDateSafe,
    formatDueBadge,
    PRIORITY_PILL_MAP,
    TONE_BADGE_MAP
} from "../dashboardHelpers";

const TABS = [
    { key: "active", label: "Active" },
    { key: "today", label: "Today" },
    { key: "overdue", label: "Overdue" },
    { key: "done", label: "Done" }
];

export default function MyTasksWidget({
    user,
    canWriteTask = false,
    shellProps,
    refreshSignal = 0,
    onStatsChange
}) {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [tasks, setTasks] = useState([]);
    const [activeTab, setActiveTab] = useState("active");
    const [quickTitle, setQuickTitle] = useState("");
    const [quickDue, setQuickDue] = useState("");
    const [creating, setCreating] = useState(false);

    const userId = user?.id;

    const loadTasks = useCallback(async () => {
        if (!userId) return;
        setLoading(true);
        setError("");
        try {
            const res = await getTasks({
                assignee_id: userId,
                sort_by: "due_date",
                sort_dir: "ASC"
            });
            if (res.data?.success) {
                const raw = res.data.tasks || res.data.data || [];
                setTasks(Array.isArray(raw) ? raw : []);
            } else {
                setError("Could not load tasks.");
            }
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load assigned tasks.");
        } finally {
            setLoading(false);
        }
    }, [userId]);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadTasks();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadTasks, refreshSignal]);

    const categorized = useMemo(() => {
        const active = [];
        const today = [];
        const overdue = [];
        const done = [];

        for (const t of tasks) {
            if (t.status === "cancelled") continue;
            if (t.status === "done") {
                done.push(t);
                continue;
            }
            active.push(t);
            const due = formatDueBadge(t.due_date);
            if (due.isOverdue) overdue.push(t);
            if (due.isToday) today.push(t);
        }

        const byDue = (a, b) => {
            const da = parseDateSafe(a.due_date)?.getTime() ?? Number.MAX_SAFE_INTEGER;
            const db = parseDateSafe(b.due_date)?.getTime() ?? Number.MAX_SAFE_INTEGER;
            return da - db;
        };

        active.sort(byDue);
        today.sort(byDue);
        overdue.sort(byDue);
        done.sort((a, b) => (parseDateSafe(b.updated_at)?.getTime() || 0) - (parseDateSafe(a.updated_at)?.getTime() || 0));

        return { active, today, overdue, done };
    }, [tasks]);

    useEffect(() => {
        onStatsChange?.({
            activeCount: categorized.active.length,
            todayCount: categorized.today.length,
            overdueCount: categorized.overdue.length,
            doneCount: categorized.done.length
        });
    }, [categorized, onStatsChange]);

    const visibleList = categorized[activeTab] || categorized.active;

    const handleToggleDone = async (e, task) => {
        e.stopPropagation();
        const nextStatus = task.status === "done" ? "todo" : "done";
        const prevTasks = tasks;
        setTasks((curr) =>
            curr.map((item) => (item.id === task.id ? { ...item, status: nextStatus } : item))
        );
        try {
            await updateTask(task.id, { status: nextStatus });
            toast.success(nextStatus === "done" ? "Task marked complete" : "Task reopened");
        } catch (err) {
            setTasks(prevTasks);
            toast.error(err.response?.data?.message || "Could not update task");
        }
    };

    const handleQuickAdd = async (e) => {
        e.preventDefault();
        const title = quickTitle.trim();
        if (!title || creating) return;
        setCreating(true);
        try {
            const payload = {
                title,
                status: "todo",
                priority: "medium",
                assignees: user?.id ? [user.id] : []
            };
            if (quickDue) payload.due_date = quickDue;
            const res = await createTask(payload);
            if (res.data?.success) {
                toast.success("Task added");
                setQuickTitle("");
                setQuickDue("");
                await loadTasks();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to add task");
        } finally {
            setCreating(false);
        }
    };

    return (
        <DashboardWidgetShell
            title="My Tasks"
            icon="fa-solid fa-check-double"
            accent="blue"
            count={categorized.active.length}
            loading={loading}
            error={error}
            onRetry={loadTasks}
            onRefresh={loadTasks}
            viewAllLabel="Open Tasks"
            onViewAll={() => navigate("/tasks")}
            headerExtra={
                <div className="flex items-center bg-slate-100 rounded-lg p-0.5">
                    {TABS.map((tab) => {
                        const tabCount = categorized[tab.key]?.length || 0;
                        const active = activeTab === tab.key;
                        return (
                            <button
                                key={tab.key}
                                type="button"
                                onClick={() => setActiveTab(tab.key)}
                                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                                    active
                                        ? "bg-white text-slate-800 shadow-2xs"
                                        : "text-slate-500 hover:text-slate-800"
                                }`}
                            >
                                {tab.label}
                                {tab.key === "overdue" && tabCount > 0 && (
                                    <span className="ml-1 text-rose-600 font-bold">({tabCount})</span>
                                )}
                            </button>
                        );
                    })}
                </div>
            }
            footer={
                <>
                    <span>
                        {categorized.overdue.length > 0
                            ? `${categorized.overdue.length} overdue · ${categorized.today.length} due today`
                            : `${categorized.today.length} due today · ${categorized.done.length} completed`}
                    </span>
                    <ThemedButton
                        variant="link"
                        onClick={() => navigate("/tasks")}
                        className="text-[11px]"
                    >
                        Go to Task Board →
                    </ThemedButton>
                </>
            }
            {...shellProps}
        >
            {/* Quick-add bar */}
            {canWriteTask && (
                <form
                    onSubmit={handleQuickAdd}
                    className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/40 flex flex-wrap sm:flex-nowrap items-center gap-2"
                >
                    <input
                        type="text"
                        value={quickTitle}
                        onChange={(e) => setQuickTitle(e.target.value)}
                        placeholder="+ Quick add a task assigned to me..."
                        className="flex-1 min-w-[160px] text-xs px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500"
                    />
                    <input
                        type="date"
                        value={quickDue}
                        onChange={(e) => setQuickDue(e.target.value)}
                        aria-label="Due date"
                        className="text-[11px] px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 focus:outline-none focus:border-blue-500"
                    />
                    <ThemedButton
                        type="submit"
                        variant="primary"
                        size="sm"
                        disabled={!quickTitle.trim()}
                        loading={creating}
                        className="rounded-lg shrink-0"
                    >
                        {creating ? "Adding..." : "Add"}
                    </ThemedButton>
                </form>
            )}

            {/* Task rows */}
            <div className="divide-y divide-slate-100 max-h-[310px] overflow-y-auto">
                {loading && tasks.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">Loading your tasks...</div>
                ) : visibleList.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-400">
                        {activeTab === "overdue"
                            ? "No overdue tasks. Great job staying on track!"
                            : activeTab === "today"
                              ? "No tasks due today."
                              : activeTab === "done"
                                ? "No completed tasks yet."
                                : "No active tasks assigned to you right now."}
                    </div>
                ) : (
                    visibleList.slice(0, 10).map((task) => {
                        const due = formatDueBadge(task.due_date);
                        const priorityCls = PRIORITY_PILL_MAP[task.priority] || PRIORITY_PILL_MAP.medium;
                        const isDone = task.status === "done";

                        return (
                            <div
                                key={task.id}
                                onClick={() => navigate(`/tasks?taskId=${task.id}`)}
                                className="px-4 sm:px-5 py-2.5 hover:bg-slate-50/90 transition-colors cursor-pointer flex items-center justify-between gap-3"
                            >
                                <div className="flex items-start gap-2.5 min-w-0">
                                    <button
                                        type="button"
                                        onClick={(e) => handleToggleDone(e, task)}
                                        title={isDone ? "Reopen task" : "Mark complete"}
                                        className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                                            isDone
                                                ? "bg-emerald-500 border-emerald-500 text-white"
                                                : "border-slate-300 hover:border-blue-500 bg-white"
                                        }`}
                                    >
                                        {isDone && <i className="fa-solid fa-check text-[9px]"></i>}
                                    </button>

                                    <div className="min-w-0">
                                        <div
                                            className={`text-xs font-semibold truncate ${
                                                isDone ? "line-through text-slate-400" : "text-slate-800"
                                            }`}
                                        >
                                            {task.title}
                                        </div>
                                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                                            {task.task_code ? `${task.task_code} · ` : ""}
                                            {task.project_name || "General Task"}
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border ${priorityCls}`}>
                                        {task.priority || "medium"}
                                    </span>
                                    {!isDone && (
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${TONE_BADGE_MAP[due.tone]}`}>
                                            {due.label}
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
