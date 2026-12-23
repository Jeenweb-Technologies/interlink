import React, { useState, useEffect, useMemo } from "react";
import toast from "react-hot-toast";
import { ThemedButton } from "../ui/ThemedControls";
import { getProjectGantt, createProjectBaseline } from "../../api/projectApi";

export default function ProjectGanttView({ projectId, refreshKey = 0, canFreezeBaseline = true }) {
    const [ganttData, setGanttData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [zoom, setZoom] = useState("day"); // 'day' | 'week'
    const [showBaseline, setShowBaseline] = useState(true);
    const [freezingBaseline, setFreezingBaseline] = useState(false);

    const loadGantt = async () => {
        try {
            setLoading(true);
            const res = await getProjectGantt(projectId);
            if (res.data?.success) {
                setGanttData(res.data.data);
            }
        } catch (err) {
            console.error("Load Gantt error:", err);
            toast.error("Failed to load Gantt schedule");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (projectId) loadGantt();
    }, [projectId, refreshKey]);

    const handleFreezeBaseline = async () => {
        try {
            setFreezingBaseline(true);
            const res = await createProjectBaseline(projectId, {
                name: `Baseline Plan (${new Date().toLocaleDateString()})`
            });
            if (res.data?.success) {
                toast.success(res.data.message || "Baseline frozen!");
                loadGantt();
            }
        } catch (err) {
            toast.error("Failed to freeze baseline");
        } finally {
            setFreezingBaseline(false);
        }
    };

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

    // Calculate dynamic timeline bounds covering project, phases, tasks, baselines & milestones
    const { startDate, endDate, totalDays, datesList, monthGroups } = useMemo(() => {
        const now = new Date();
        const todayLocal = new Date(now.getFullYear(), now.getMonth(), now.getDate());

        const proj = ganttData?.project || {};
        const phs = ganttData?.phases || [];
        const ms = ganttData?.milestones || [];
        const tks = ganttData?.tasks || [];

        const candidates = [
            proj.start_date,
            proj.end_date,
            proj.baseline_start_date,
            proj.baseline_end_date
        ];
        phs.forEach((p) => {
            candidates.push(p.start_date, p.end_date);
        });
        ms.forEach((m) => {
            candidates.push(m.due_date, m.achieved_date);
        });
        tks.forEach((t) => {
            candidates.push(t.start_date, t.due_date, t.baseline_start_date, t.baseline_due_date);
        });

        const validDates = candidates.map(parseLocalDate).filter(Boolean);

        let minD = validDates.length > 0
            ? new Date(Math.min(...validDates.map((d) => d.getTime())))
            : new Date(todayLocal.getFullYear(), todayLocal.getMonth(), todayLocal.getDate() - 7);
        let maxD = validDates.length > 0
            ? new Date(Math.max(...validDates.map((d) => d.getTime())))
            : new Date(todayLocal.getFullYear(), todayLocal.getMonth(), todayLocal.getDate() + 30);

        // Add breathing room before earliest item and after latest item so nothing clips at edges
        const start = new Date(minD.getFullYear(), minD.getMonth(), minD.getDate() - 3);
        let end = new Date(maxD.getFullYear(), maxD.getMonth(), maxD.getDate() + 5);

        const minSpanMs = 29 * 86400000;
        if (end.getTime() - start.getTime() < minSpanMs) {
            end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 30);
        }

        const days = Math.max(30, Math.round((end.getTime() - start.getTime()) / 86400000) + 1);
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

        return { startDate: start, endDate: end, totalDays: days, datesList: list, monthGroups: groups };
    }, [ganttData]);

    const dayWidth = zoom === "day" ? 42 : 24;

    const getXForDate = (dateStr) => {
        const d = parseLocalDate(dateStr);
        if (!d) return 0;
        const diffDays = Math.round((d.getTime() - startDate.getTime()) / 86400000);
        return Math.max(0, diffDays * dayWidth);
    };

    const getWidthForDates = (startStr, endStr) => {
        const s = parseLocalDate(startStr);
        if (!s) return dayWidth * 3;
        const e = parseLocalDate(endStr) || new Date(s.getFullYear(), s.getMonth(), s.getDate() + 3);
        const diffDays = Math.max(1, Math.round((e.getTime() - s.getTime()) / 86400000));
        return diffDays * dayWidth;
    };

    if (loading) {
        return (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 animate-pulse space-y-4">
                <div className="h-8 w-64 bg-slate-200 rounded"></div>
                <div className="h-64 bg-slate-100 rounded-xl"></div>
            </div>
        );
    }

    const phases = ganttData?.phases || [];
    const milestones = ganttData?.milestones || [];
    const tasks = ganttData?.tasks || [];
    const project = ganttData?.project || {};
    const latestBaseline = ganttData?.latestBaseline || null;
    const phaseIdSet = new Set(phases.map((ph) => ph.id));
    const unphasedTasks = tasks.filter((t) => !t.phase_id || !phaseIdSet.has(t.phase_id));

    const now = new Date();
    const todayLocal = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const localTodayYmd = `${todayLocal.getFullYear()}-${String(todayLocal.getMonth() + 1).padStart(2, "0")}-${String(todayLocal.getDate()).padStart(2, "0")}`;
    const showTodayMarker = todayLocal >= startDate && todayLocal <= endDate;
    const todayMarkerLeft = getXForDate(localTodayYmd) + dayWidth / 2;

    return (
        <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden flex flex-col">
            {/* Control Bar */}
            <div className="p-4 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-4 bg-[#F8FAFC]">
                <div>
                    <h3 className="text-sm font-bold text-[#17212F] flex items-center gap-2">
                        <i className="fa-solid fa-chart-gantt org-accent-text"></i>
                        <span>Project Gantt &amp; Baseline Drift</span>
                        <span className="text-[11px] font-semibold text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                            {formatShortDate(startDate)} &ndash; {formatShortDate(endDate)} ({totalDays}d)
                        </span>
                        {(latestBaseline || project.baseline_start_date) && (
                            <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                                Baseline Frozen{latestBaseline?.created_at ? `: ${formatShortDate(latestBaseline.created_at)}` : ""}
                            </span>
                        )}
                    </h3>
                </div>

                <div className="flex items-center gap-3">
                    {/* Baseline toggle */}
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={showBaseline}
                            onChange={(e) => setShowBaseline(e.target.checked)}
                            className="w-3.5 h-3.5 text-[#2878C7] rounded focus:ring-0"
                        />
                        <span>Show Baseline</span>
                    </label>

                    {/* Freeze Baseline Button */}
                    {canFreezeBaseline && (
                        <button
                            onClick={handleFreezeBaseline}
                            disabled={freezingBaseline}
                            className="px-3 py-1.5 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg shadow-xs cursor-pointer flex items-center gap-1.5"
                        >
                            <i className="fa-solid fa-camera text-slate-500"></i>
                            <span>{freezingBaseline ? "Saving..." : "Freeze Baseline"}</span>
                        </button>
                    )}

                    {/* Zoom Toggle */}
                    <div className="flex items-center border border-slate-200 rounded-lg bg-white p-0.5 text-xs">
                        <ThemedButton
                            variant={zoom === "day" ? "primary" : "ghost"}
                            size="xs"
                            onClick={() => setZoom("day")}
                            className="rounded"
                        >
                            Day
                        </ThemedButton>
                        <ThemedButton
                            variant={zoom === "week" ? "primary" : "ghost"}
                            size="xs"
                            onClick={() => setZoom("week")}
                            className="rounded"
                        >
                            Week
                        </ThemedButton>
                    </div>
                </div>
            </div>

            {/* Gantt Visual Grid */}
            <div className="overflow-x-auto overflow-y-auto max-h-[600px] flex">
                {/* Left Fixed Tree / Item Names */}
                <div className="w-44 sm:w-56 xl:w-64 shrink-0 border-r border-[#E2E8F0] bg-white sticky left-0 z-20 shadow-[2px_0_5px_rgba(0,0,0,0.03)]">
                    <div className="h-14 border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 flex items-center font-bold text-xs text-[#5B6573] uppercase tracking-wider sticky top-0 z-20">
                        Phases &amp; Workstreams
                    </div>

                    <div className="divide-y divide-slate-100 text-xs">
                        {/* Project Overall */}
                        <div className="h-11 px-4 flex items-center font-bold text-[#17365D] bg-slate-50/80 truncate">
                            <i className="fa-solid fa-folder mr-2 org-accent-text"></i>
                            <span>{project.name}</span>
                        </div>

                        {/* Phases & Child Tasks */}
                        {phases.map((ph) => (
                            <React.Fragment key={ph.id}>
                                <div className="h-10 px-6 flex items-center font-bold text-slate-800 bg-[#F8FAFC] truncate">
                                    <i className="fa-solid fa-layer-group mr-2 text-slate-400"></i>
                                    <span>{ph.name}</span>
                                </div>
                                {tasks
                                    .filter((t) => t.phase_id === ph.id)
                                    .map((t) => (
                                        <div key={t.id} className="h-9 px-8 flex items-center text-slate-700 truncate hover:bg-slate-50">
                                            <span className="font-mono text-[10px] text-slate-400 mr-2">#{t.task_code}</span>
                                            <span className="truncate">{t.title}</span>
                                        </div>
                                    ))}
                            </React.Fragment>
                        ))}

                        {/* Unphased Tasks */}
                        {unphasedTasks.length > 0 && (
                            <>
                                <div className="h-10 px-6 flex items-center font-bold text-slate-700 bg-[#F8FAFC] truncate">
                                    <i className="fa-solid fa-list-check mr-2 text-slate-400"></i>
                                    <span>Project Tasks ({unphasedTasks.length})</span>
                                </div>
                                {unphasedTasks.map((t) => (
                                    <div key={t.id} className="h-9 px-8 flex items-center text-slate-700 truncate hover:bg-slate-50">
                                        <span className="font-mono text-[10px] text-slate-400 mr-2">#{t.task_code}</span>
                                        <span className="truncate">{t.title}</span>
                                    </div>
                                ))}
                            </>
                        )}

                        {/* Milestones list */}
                        {milestones.length > 0 && (
                            <div className="h-10 px-6 flex items-center font-bold text-amber-900 bg-amber-50/50 truncate">
                                <i className="fa-solid fa-flag-checkered mr-2 text-amber-600"></i>
                                <span>Milestones ({milestones.length})</span>
                            </div>
                        )}
                        {milestones.map((m) => {
                            const dueYmd = m.due_date ? String(m.due_date).slice(0, 10) : "";
                            const isOverdue = m.status !== "achieved" && Boolean(dueYmd) && dueYmd < localTodayYmd;
                            return (
                                <div key={m.id} className="h-9 px-8 flex items-center justify-between gap-2 text-slate-700 truncate hover:bg-slate-50">
                                    <div className="flex items-center min-w-0">
                                        <i className={`fa-solid fa-diamond text-[9px] mr-2 ${isOverdue ? "text-rose-500" : "text-amber-500"}`}></i>
                                        <span className={`truncate ${isOverdue ? "text-rose-700 font-semibold" : ""}`}>{m.title}</span>
                                    </div>
                                    {isOverdue && (
                                        <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 shrink-0">
                                            Overdue
                                        </span>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* Right Scrolling Timeline Grid */}
                <div className="shrink-0 relative" style={{ width: `${datesList.length * dayWidth}px` }}>
                    {/* Two-tier Timeline Date Header (Month/Year + Day/Weekday) */}
                    <div className="h-14 border-b border-[#E2E8F0] bg-[#F8FAFC] sticky top-0 z-10 flex flex-col">
                        {/* Month + Year Row */}
                        <div className="h-6 flex border-b border-slate-200/80 bg-slate-100/70">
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
                        {/* Day + Weekday Row */}
                        <div className="h-8 flex">
                            {datesList.map((d, idx) => {
                                const isWeekend = d.getDay() === 0 || d.getDay() === 6;
                                const isToday = d.getTime() === todayLocal.getTime();
                                return (
                                    <div
                                        key={idx}
                                        style={{ width: `${dayWidth}px` }}
                                        className={`shrink-0 border-r border-slate-200/60 flex flex-col items-center justify-center text-[10px] font-semibold ${
                                            isToday
                                                ? "org-accent-badge font-bold"
                                                : isWeekend
                                                ? "bg-slate-100/50 text-slate-400"
                                                : "text-slate-600"
                                        }`}
                                        title={formatShortDate(d)}
                                    >
                                        <span className="leading-none">{d.getDate()}</span>
                                        <span className="text-[9px] opacity-70 leading-none mt-0.5">
                                            {d.toLocaleDateString("en-US", { weekday: "narrow" })}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Bars Rows */}
                    <div className="divide-y divide-slate-100 text-xs relative">
                        {/* Today Vertical Guide */}
                        {showTodayMarker && (
                            <div
                                className="absolute top-0 bottom-0 w-px bg-blue-400/70 pointer-events-none z-10"
                                style={{ left: `${todayMarkerLeft}px` }}
                            />
                        )}

                        {/* Project Overall Bar */}
                        <div className="h-11 relative flex items-center bg-slate-50/40">
                            {showBaseline && project.baseline_start_date && (
                                <div
                                    className="absolute h-1.5 rounded-full bg-slate-400/70 top-1.5"
                                    style={{
                                        left: `${getXForDate(project.baseline_start_date)}px`,
                                        width: `${getWidthForDates(project.baseline_start_date, project.baseline_end_date || project.end_date)}px`
                                    }}
                                    title={`Project Baseline: ${formatShortDate(project.baseline_start_date)} – ${formatShortDate(project.baseline_end_date)}`}
                                />
                            )}
                            {(project.start_date || project.end_date) && (
                                <div
                                    className="absolute h-4 rounded-md bg-[#17365D] text-white text-[10px] font-bold px-2 flex items-center truncate shadow-xs"
                                    style={{
                                        left: `${getXForDate(project.start_date || startDate)}px`,
                                        width: `${getWidthForDates(project.start_date || startDate, project.end_date || endDate)}px`
                                    }}
                                    title={`${project.name}: ${formatShortDate(project.start_date)} – ${formatShortDate(project.end_date)}`}
                                >
                                    {project.name}
                                </div>
                            )}
                        </div>

                        {/* Phases & Tasks Bars */}
                        {phases.map((ph) => (
                            <React.Fragment key={ph.id}>
                                {/* Phase Summary Bar */}
                                <div className="h-10 relative flex items-center bg-[#F8FAFC]/50">
                                    <div
                                        className="absolute h-3.5 rounded bg-slate-700/80 text-white text-[9px] font-bold px-2 flex items-center truncate"
                                        style={{
                                            left: `${getXForDate(ph.start_date || project.start_date || startDate)}px`,
                                            width: `${getWidthForDates(ph.start_date || project.start_date || startDate, ph.end_date || project.end_date)}px`
                                        }}
                                        title={`${ph.name}: ${formatShortDate(ph.start_date || project.start_date)} – ${formatShortDate(ph.end_date || project.end_date)}`}
                                    >
                                        {ph.name}
                                    </div>
                                </div>

                                {/* Phase Tasks */}
                                {tasks
                                    .filter((t) => t.phase_id === ph.id)
                                    .map((t) => {
                                        const taskStart = t.start_date || ph.start_date || project.start_date || startDate;
                                        const left = getXForDate(taskStart);
                                        const width = getWidthForDates(taskStart, t.due_date || ph.end_date || project.end_date);
                                        const isDone = t.status === "done";
                                        return (
                                            <div key={t.id} className="h-9 relative flex items-center hover:bg-slate-50/80">
                                                {/* Ghosted Baseline Bar */}
                                                {showBaseline && t.baseline_start_date && (
                                                    <div
                                                        className="absolute h-1.5 rounded-full bg-slate-300 opacity-60 top-1.5"
                                                        style={{
                                                            left: `${getXForDate(t.baseline_start_date)}px`,
                                                            width: `${getWidthForDates(t.baseline_start_date, t.baseline_due_date)}px`
                                                        }}
                                                        title="Approved Baseline"
                                                    />
                                                )}

                                                {/* Active Task Bar */}
                                                <div
                                                    className={`absolute h-5 rounded-md px-2 flex items-center text-[10px] font-bold text-white shadow-xs truncate ${
                                                        isDone ? "bg-[#10B981]" : ""
                                                    }`}
                                                    style={{
                                                        left: `${left}px`,
                                                        width: `${width}px`,
                                                        ...(!isDone
                                                            ? {
                                                                  backgroundColor: "var(--org-rail-accent, #2878C7)",
                                                                  color: "var(--org-rail-accent-text, #FFFFFF)",
                                                              }
                                                            : undefined)
                                                    }}
                                                    title={`${t.title}: ${formatShortDate(taskStart)} – ${formatShortDate(t.due_date)}`}
                                                >
                                                    <span className="truncate">{t.title}</span>
                                                </div>
                                            </div>
                                        );
                                    })}
                            </React.Fragment>
                        ))}

                        {/* Unphased Tasks Bars */}
                        {unphasedTasks.length > 0 && (
                            <>
                                <div className="h-10 bg-[#F8FAFC]/50"></div>
                                {unphasedTasks.map((t) => {
                                    const taskStart = t.start_date || project.start_date || startDate;
                                    const left = getXForDate(taskStart);
                                    const width = getWidthForDates(taskStart, t.due_date || project.end_date);
                                    const isDone = t.status === "done";
                                    return (
                                        <div key={t.id} className="h-9 relative flex items-center hover:bg-slate-50/80">
                                            {showBaseline && t.baseline_start_date && (
                                                <div
                                                    className="absolute h-1.5 rounded-full bg-slate-300 opacity-60 top-1.5"
                                                    style={{
                                                        left: `${getXForDate(t.baseline_start_date)}px`,
                                                        width: `${getWidthForDates(t.baseline_start_date, t.baseline_due_date)}px`
                                                    }}
                                                    title="Approved Baseline"
                                                />
                                            )}
                                            <div
                                                className={`absolute h-5 rounded-md px-2 flex items-center text-[10px] font-bold text-white shadow-xs truncate ${
                                                    isDone ? "bg-[#10B981]" : ""
                                                }`}
                                                style={{
                                                    left: `${left}px`,
                                                    width: `${width}px`,
                                                    ...(!isDone
                                                        ? {
                                                              backgroundColor: "var(--org-rail-accent, #2878C7)",
                                                              color: "var(--org-rail-accent-text, #FFFFFF)",
                                                          }
                                                        : undefined)
                                                }}
                                                title={`${t.title}: ${formatShortDate(taskStart)} – ${formatShortDate(t.due_date)}`}
                                            >
                                                <span className="truncate">{t.title}</span>
                                            </div>
                                        </div>
                                    );
                                })}
                            </>
                        )}

                        {/* Milestones Row */}
                        {milestones.length > 0 && <div className="h-10 bg-amber-50/20"></div>}
                        {milestones.map((m) => {
                            const left = getXForDate(m.due_date) + dayWidth / 2;
                            const isAchieved = m.status === "achieved";
                            const dueYmd = m.due_date ? String(m.due_date).slice(0, 10) : "";
                            const isOverdue = !isAchieved && Boolean(dueYmd) && dueYmd < localTodayYmd;
                            return (
                                <div key={m.id} className="h-9 relative flex items-center hover:bg-slate-50">
                                    <div
                                        className={`absolute w-4 h-4 rotate-45 border -ml-2 flex items-center justify-center text-[8px] shadow-xs cursor-pointer ${
                                            isAchieved
                                                ? "bg-emerald-500 border-emerald-600 text-white"
                                                : isOverdue
                                                ? "bg-rose-500 border-rose-600 text-white"
                                                : "bg-amber-400 border-amber-500 text-amber-950"
                                        }`}
                                        style={{ left: `${left}px` }}
                                        title={`${m.title} (${formatShortDate(m.due_date)})`}
                                    >
                                        <i className="fa-solid fa-flag text-[7px] -rotate-45"></i>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>
        </div>
    );
}
