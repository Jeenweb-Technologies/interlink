import React, { useState, useMemo } from "react";
import toast from "react-hot-toast";
import { updateTask } from "../../api/taskApi";
import { getTaskStatusLabel } from "./TaskBadges";
import { ThemedButton } from "../ui/ThemedControls";

export default function TaskGanttView({
    tasks = [],
    onOpenDetail,
    onTaskUpdated,
    canUpdate = true
}) {
    const [zoom, setZoom] = useState("day"); // 'day' | 'week'
    const [autoCascade, setAutoCascade] = useState(true);
    const [showCriticalPath, setShowCriticalPath] = useState(false);

    const parseLocalDate = (dateValue) => {
        if (!dateValue) return null;
        const raw = String(dateValue);
        const ymdMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (ymdMatch) {
            const [, y, m, d] = ymdMatch.map(Number);
            return new Date(y, m - 1, d);
        }
        const parsed = new Date(dateValue);
        if (Number.isNaN(parsed.getTime())) return null;
        return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
    };

    const formatShortDate = (dateValue) => {
        const d = dateValue instanceof Date ? dateValue : parseLocalDate(dateValue);
        if (!d) return "—";
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    };

    // Compute timeline date bounds & month/year groups
    const { startDate, endDate, totalDays, datesList, monthGroups, todayLocal } = useMemo(() => {
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

        let minDate = new Date(today);
        let maxDate = new Date(today);

        if (tasks && tasks.length > 0) {
            tasks.forEach((t) => {
                const s = parseLocalDate(t.start_date) || parseLocalDate(t.created_at) || today;
                const e = parseLocalDate(t.due_date) || new Date(s.getFullYear(), s.getMonth(), s.getDate() + 2);

                if (s < minDate) minDate = s;
                if (e > maxDate) maxDate = e;
            });
        } else {
            minDate = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 2);
            maxDate = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 14);
        }

        // Add buffer on both sides
        const start = new Date(minDate.getFullYear(), minDate.getMonth(), minDate.getDate() - 2);
        let end = new Date(maxDate.getFullYear(), maxDate.getMonth(), maxDate.getDate() + 6);

        if (end.getTime() - start.getTime() < 13 * 86400000) {
            end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 13);
        }

        const days = Math.max(14, Math.round((end.getTime() - start.getTime()) / 86400000) + 1);
        const list = [];
        const groups = [];
        for (let i = 0; i < days; i++) {
            const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
            list.push(d);
            const monthKey = `${d.getFullYear()}-${d.getMonth()}`;
            const label = d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
            const lastGroup = groups[groups.length - 1];
            if (lastGroup && lastGroup.key === monthKey) {
                lastGroup.count += 1;
            } else {
                groups.push({ key: monthKey, label, count: 1 });
            }
        }

        return { startDate: start, endDate: end, totalDays: days, datesList: list, monthGroups: groups, todayLocal: today };
    }, [tasks]);

    const dayWidth = zoom === "day" ? 44 : 24;
    const rowHeight = 44;
    const headerHeight = 56;

    // Helper: calculate X offset for date
    const getXForDate = (date) => {
        const d = date instanceof Date ? new Date(date.getFullYear(), date.getMonth(), date.getDate()) : parseLocalDate(date);
        if (!d) return 0;
        const diffDays = Math.round((d.getTime() - startDate.getTime()) / 86400000);
        return Math.max(0, diffDays * dayWidth);
    };

    const showTodayMarker = todayLocal >= startDate && todayLocal <= endDate;
    const todayMarkerLeft = getXForDate(todayLocal) + dayWidth / 2;

    // Quick shift handler for Gantt bar reschedule
    const handleShiftTask = async (task, daysDelta) => {
        if (daysDelta === 0) return;

        const currentStart = task.start_date ? new Date(task.start_date) : new Date();
        const currentDue = task.due_date ? new Date(task.due_date) : new Date(currentStart.getTime() + 86400000 * 2);

        const newStart = new Date(currentStart);
        newStart.setDate(newStart.getDate() + daysDelta);

        const newDue = new Date(currentDue);
        newDue.setDate(newDue.getDate() + daysDelta);

        try {
            const res = await updateTask(task.id, {
                start_date: newStart.toISOString().slice(0, 19).replace('T', ' '),
                due_date: newDue.toISOString().slice(0, 19).replace('T', ' '),
                auto_cascade: autoCascade
            });

            if (res.data?.success) {
                toast.success(
                    autoCascade
                        ? `Shifted #${task.task_code} and cascaded dependent dates.`
                        : `Shifted #${task.task_code}`
                );
                if (onTaskUpdated) onTaskUpdated();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to reschedule task");
        }
    };

    // Calculate dependency links for SVG arrows
    const dependencyLinks = useMemo(() => {
        const links = [];
        const taskMap = {};
        tasks.forEach((t, index) => {
            taskMap[t.id] = { ...t, index };
        });

        tasks.forEach((succ, succIndex) => {
            if (succ.blockers && succ.blockers.length > 0) {
                succ.blockers.forEach((b) => {
                    const pred = taskMap[b.predecessor_id];
                    if (pred) {
                        const predStart = parseLocalDate(pred.start_date) || parseLocalDate(pred.created_at) || todayLocal;
                        const predDue = parseLocalDate(pred.due_date) || new Date(predStart.getFullYear(), predStart.getMonth(), predStart.getDate() + 2);
                        const succStart = parseLocalDate(succ.start_date) || parseLocalDate(succ.created_at) || todayLocal;

                        const predStartX = getXForDate(predStart);
                        const predRightX = getXForDate(predDue);
                        const startX = predStartX + Math.max(dayWidth, predRightX - predStartX);
                        const startY = headerHeight + pred.index * rowHeight + rowHeight / 2;

                        const endX = getXForDate(succStart);
                        const endY = headerHeight + succIndex * rowHeight + rowHeight / 2;

                        const isBlocked = pred.status !== "done" && pred.status !== "cancelled";

                        links.push({
                            id: `${pred.id}-${succ.id}`,
                            startX,
                            startY,
                            endX,
                            endY,
                            isBlocked,
                            predCode: pred.task_code,
                            succCode: succ.task_code
                        });
                    }
                });
            }
        });

        return links;
    }, [tasks, startDate, dayWidth]);

    return (
        <div className="flex flex-col h-full bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden select-none" data-testid="TASK-05-gantt">
            {/* Toolbar */}
            <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/80">
                <div className="flex items-center gap-3">
                    <span className="text-xs font-bold text-[#17212F] uppercase tracking-wider">
                        Timeline Zoom:
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                        {formatShortDate(startDate)} &ndash; {formatShortDate(endDate)}
                    </span>
                    <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-medium">
                        <ThemedButton
                            variant={zoom === "day" ? "primary" : "ghost"}
                            size="xs"
                            onClick={() => setZoom("day")}
                            className="px-3 rounded-md"
                        >
                            Days (44px)
                        </ThemedButton>
                        <ThemedButton
                            variant={zoom === "week" ? "primary" : "ghost"}
                            size="xs"
                            onClick={() => setZoom("week")}
                            className="px-3 rounded-md"
                        >
                            Compact (24px)
                        </ThemedButton>
                    </div>

                    <div className="h-4 w-px bg-slate-200 mx-1"></div>

                    {/* Auto-Cascade Toggle (Acceptance criteria) */}
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={autoCascade}
                            onChange={(e) => setAutoCascade(e.target.checked)}
                            className="rounded border-slate-300 text-[#2878C7] focus:ring-[#2878C7]"
                        />
                        <span>Auto-Cascade Dependencies (FS)</span>
                    </label>

                    {/* Critical Path Toggle */}
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={showCriticalPath}
                            onChange={(e) => setShowCriticalPath(e.target.checked)}
                            className="rounded border-slate-300 text-[#EF4444] focus:ring-red-400"
                        />
                        <span>Highlight Critical Path</span>
                    </label>
                </div>

                <div className="flex items-center gap-3 text-xs text-slate-500">
                    <div className="flex items-center gap-1.5">
                        <span
                            className="w-3 h-3 rounded-xs"
                            style={{ backgroundColor: "var(--org-rail-accent, #2878C7)" }}
                        ></span>
                        <span>Normal Task</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                        <span className="w-3 h-3 rounded-xs bg-rose-600"></span>
                        <span>Overdue</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                        <span className="w-3 h-3 rounded-xs bg-[#EF4444]"></span>
                        <span>Blocked / Critical</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                        <span className="w-3 h-3 rounded-xs bg-[#10B981]"></span>
                        <span>Completed</span>
                    </div>
                </div>
            </div>

            {/* Unified Split Gantt Container (keeps left rows & right bars vertically synchronized) */}
            <div className="flex-1 overflow-auto max-h-[calc(100vh-240px)] bg-[#F6F8FB] relative flex">
                {/* Sticky Left Task Hierarchy Column */}
                <div
                    className="w-52 sm:w-64 lg:w-72 border-r border-slate-200 bg-white flex flex-col shrink-0 sticky left-0 z-20 shadow-xs"
                >
                    {/* Header */}
                    <div
                        style={{ height: `${headerHeight}px` }}
                        className="sticky top-0 z-30 px-3 sm:px-4 border-b border-slate-200 flex items-center justify-between font-bold text-xs uppercase tracking-wider text-[#17212F] bg-slate-100"
                    >
                        <span>Tasks ({tasks.length})</span>
                        {canUpdate && <span className="text-[11px] text-slate-400">Reschedule</span>}
                    </div>

                    {/* Rows */}
                    <div className="divide-y divide-slate-100 bg-white">
                        {tasks.map((t) => {
                            const isOverdue = Boolean(t.due_date) && new Date(t.due_date) < new Date() && t.status !== "done" && t.status !== "cancelled";
                            return (
                                <div
                                    key={t.id}
                                    style={{ height: `${rowHeight}px` }}
                                    onClick={() => onOpenDetail(t.id)}
                                    className={`px-3 flex items-center justify-between hover:bg-blue-50/50 transition-colors cursor-pointer group ${
                                        t.is_blocked || isOverdue ? "bg-red-50/40" : ""
                                    }`}
                                >
                                    <div className="flex items-center gap-2 min-w-0">
                                        <span className={`font-mono text-xs font-bold shrink-0 ${isOverdue ? "text-red-700" : "text-[#17365D]"}`}>
                                            #{t.task_code}
                                        </span>
                                        <span className={`text-xs font-semibold truncate group-hover:text-[#2878C7] ${isOverdue ? "text-red-700" : "text-[#17212F]"}`}>
                                            {t.title}
                                        </span>
                                        {isOverdue && (
                                            <span className="hidden sm:inline-block px-1.5 py-0.2 rounded bg-red-100 text-red-700 border border-red-200 text-[9px] font-bold uppercase shrink-0">
                                                Overdue
                                            </span>
                                        )}
                                    </div>

                                    {/* Quick +/- Day Shift Controls */}
                                    {canUpdate && (
                                        <div
                                            className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shrink-0"
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            <button
                                                onClick={() => handleShiftTask(t, -1)}
                                                className="w-5 h-5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center text-[10px] cursor-pointer"
                                                title="Shift -1 day"
                                            >
                                                -1d
                                            </button>
                                            <button
                                                onClick={() => handleShiftTask(t, 1)}
                                                className="w-5 h-5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center text-[10px] cursor-pointer"
                                                title="Shift +1 day"
                                            >
                                                +1d
                                            </button>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* Right Interactive SVG Timeline Canvas */}
                <div className="flex-1 min-w-0 relative">
                    <div
                        className="relative"
                        style={{ width: `${datesList.length * dayWidth}px`, height: `${headerHeight + tasks.length * rowHeight}px` }}
                    >
                        {/* Two-tier Timeline Header (Month/Year + Weekday/Day) */}
                        <div
                            style={{ height: `${headerHeight}px` }}
                            className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 flex flex-col"
                        >
                            {/* Month + Year Row */}
                            <div className="h-6 flex border-b border-slate-200/80 bg-slate-200/50">
                                {monthGroups.map((grp) => (
                                    <div
                                        key={grp.key}
                                        style={{ width: `${grp.count * dayWidth}px` }}
                                        className="shrink-0 border-r border-slate-300/80 px-2 flex items-center text-[11px] font-bold text-[#17365D] tracking-wide truncate"
                                    >
                                        {grp.label}
                                    </div>
                                ))}
                            </div>
                            {/* Weekday + Day Row */}
                            <div className="h-8 flex">
                                {datesList.map((d, i) => {
                                    const isWeekend = d.getDay() === 0 || d.getDay() === 6;
                                    const isToday = d.getTime() === todayLocal.getTime();

                                    return (
                                        <div
                                            key={i}
                                            style={{ width: `${dayWidth}px` }}
                                            title={formatShortDate(d)}
                                            className={`shrink-0 border-r border-slate-200/80 flex flex-col items-center justify-center text-[10px] select-none relative ${
                                                isToday ? "bg-blue-100/80 font-bold text-[#2878C7]" : isWeekend ? "bg-slate-200/40 text-slate-400" : "text-slate-600"
                                            }`}
                                        >
                                            <span className="font-semibold uppercase leading-none">
                                                {d.toLocaleDateString([], { weekday: "narrow" })}
                                            </span>
                                            <span className="text-[11px] font-bold leading-none mt-0.5">
                                                {d.getDate()}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Today Vertical Guide */}
                        {showTodayMarker && (
                            <div
                                className="absolute bottom-0 w-px bg-blue-500/70 pointer-events-none z-10"
                                style={{ top: `${headerHeight}px`, left: `${todayMarkerLeft}px` }}
                            />
                        )}

                        {/* Grid Background Lines */}
                        <div
                            className="absolute bottom-0 left-0 right-0 pointer-events-none flex"
                            style={{ top: `${headerHeight}px` }}
                        >
                            {datesList.map((d, i) => {
                                const isWeekend = d.getDay() === 0 || d.getDay() === 6;
                                const isToday = d.getTime() === todayLocal.getTime();
                                return (
                                    <div
                                        key={i}
                                        style={{ width: `${dayWidth}px` }}
                                        className={`shrink-0 border-r border-slate-200/50 h-full ${
                                            isToday ? "bg-blue-50/40" : isWeekend ? "bg-slate-100/30" : ""
                                        }`}
                                    ></div>
                                );
                            })}
                        </div>

                        {/* SVG Dependency Arrows Canvas */}
                        <svg className="absolute top-0 left-0 w-full h-full pointer-events-none z-10">
                            <defs>
                                <marker
                                    id="arrowhead-normal"
                                    markerWidth="8"
                                    markerHeight="6"
                                    refX="7"
                                    refY="3"
                                    orient="auto"
                                >
                                    <polygon points="0 0, 8 3, 0 6" fill="#2878C7" />
                                </marker>
                                <marker
                                    id="arrowhead-blocked"
                                    markerWidth="8"
                                    markerHeight="6"
                                    refX="7"
                                    refY="3"
                                    orient="auto"
                                >
                                    <polygon points="0 0, 8 3, 0 6" fill="#EF4444" />
                                </marker>
                            </defs>

                            {dependencyLinks.map((link) => {
                                // Orthogonal stepped connector path
                                const midX = (link.startX + link.endX) / 2;
                                const pathD = `M ${link.startX} ${link.startY} L ${midX} ${link.startY} L ${midX} ${link.endY} L ${link.endX} ${link.endY}`;

                                return (
                                    <path
                                        key={link.id}
                                        d={pathD}
                                        fill="none"
                                        stroke={link.isBlocked ? "#EF4444" : "#2878C7"}
                                        strokeWidth={link.isBlocked ? "2" : "1.5"}
                                        strokeDasharray={link.isBlocked ? "3,2" : "none"}
                                        markerEnd={link.isBlocked ? "url(#arrowhead-blocked)" : "url(#arrowhead-normal)"}
                                    />
                                );
                            })}
                        </svg>

                        {/* Task Duration Bars */}
                        <div className="relative pt-[0px] z-10">
                            {tasks.map((t, index) => {
                                const s = parseLocalDate(t.start_date) || parseLocalDate(t.created_at) || todayLocal;
                                const e = parseLocalDate(t.due_date) || new Date(s.getFullYear(), s.getMonth(), s.getDate() + 2);

                                const left = getXForDate(s);
                                const right = getXForDate(e);
                                const width = Math.max(dayWidth, right - left);
                                const top = index * rowHeight;

                                const isBlocked = t.is_blocked;
                                const isDone = t.status === "done";
                                const isCancelled = t.status === "cancelled";
                                const isOverdue = Boolean(t.due_date) && new Date(t.due_date) < new Date() && !isDone && !isCancelled;
                                const isCritical = showCriticalPath && (isBlocked || t.priority === "urgent");

                                let barBg = "bg-[#2878C7]";
                                if (isDone) barBg = "bg-[#10B981]";
                                else if (isCancelled) barBg = "bg-slate-400";
                                else if (isBlocked || isCritical) barBg = "bg-[#EF4444]";
                                else if (isOverdue) barBg = "bg-rose-600";
                                else if (t.status === "in_progress") barBg = "bg-blue-600";

                                return (
                                    <div
                                        key={t.id}
                                        style={{
                                            position: "absolute",
                                            top: `${top + 8}px`,
                                            left: `${left}px`,
                                            width: `${width}px`,
                                            height: `${rowHeight - 16}px`
                                        }}
                                        onClick={() => onOpenDetail(t.id)}
                                        className={`rounded-lg ${barBg} text-white shadow-xs flex items-center px-2 text-[11px] font-semibold cursor-pointer hover:brightness-110 hover:shadow-md transition-all group overflow-hidden ${
                                            isBlocked ? "ring-2 ring-red-400" : isOverdue ? "ring-2 ring-rose-300" : ""
                                        }`}
                                        title={`${t.task_code}: ${t.title} (${getTaskStatusLabel(t.status)})${isOverdue ? ` • Overdue (${new Date(t.due_date).toLocaleDateString()})` : ""}`}
                                    >
                                        <span className="truncate whitespace-nowrap">
                                            {isBlocked ? `⛔ ${t.task_code}` : isOverdue ? `⚠ ${t.task_code}` : t.task_code}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
