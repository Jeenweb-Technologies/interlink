import React from "react";
import { useNavigate } from "react-router-dom";
import { formatCurrency } from "../../utils/currency";
import { ThemedButton, ThemedBadge } from "../ui/ThemedControls";

export default function ProjectHeader({
    project,
    onOpenCreateTask,
    onOpenCreateMilestone,
    onOpenBaselineModal,
    onStartMeeting,
    startingMeeting = false,
    onOpenEmailTeamModal,
    onOpenEditModal,
    onDeleteProject
}) {
    const navigate = useNavigate();

    const progress = Math.min(Math.max(Number(project.calculatedProgress ?? project.progress_percentage) || 0, 0), 100);
    const approvedBudget = Number(project.approved_budget) || 0;
    const actualCost = Number(project.actual_cost) || 0;
    const currency = project.currency || "INR";
    const isOverBudget = approvedBudget > 0 && actualCost > approvedBudget;

    const startDate = project.start_date ? new Date(project.start_date).toLocaleDateString() : "—";
    const endDate = project.end_date ? new Date(project.end_date).toLocaleDateString() : "—";

    return (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-2xs space-y-5">
            {/* Top Back Action & Controls */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                    <button
                        onClick={() => navigate("/projects")}
                        className="hover:text-[#17365D] transition-colors cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200/80"
                    >
                        <i className="fa-solid fa-arrow-left text-[11px]"></i>
                        <span>All Projects</span>
                    </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {onOpenEmailTeamModal && (
                        <button
                            onClick={onOpenEmailTeamModal}
                            className="px-3 py-1.5 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5"
                            title="Send email notification to all enrolled team members"
                        >
                            <i className="fa-solid fa-envelope text-sky-600"></i>
                            <span>Email Team</span>
                        </button>
                    )}
                    {onStartMeeting && (
                        <button
                            onClick={onStartMeeting}
                            disabled={startingMeeting}
                            className="px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-60 disabled:cursor-not-allowed border border-emerald-200 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5"
                            title="Start private meeting for this project's team members"
                        >
                            <i className={`fa-solid ${startingMeeting ? "fa-circle-notch fa-spin" : "fa-video"} text-emerald-600`}></i>
                            <span>{startingMeeting ? "Starting..." : "Start Meeting"}</span>
                        </button>
                    )}
                    {onOpenBaselineModal && (
                        <button
                            onClick={onOpenBaselineModal}
                            className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5"
                            title="Snapshot approved schedule baseline"
                        >
                            <i className="fa-solid fa-camera text-slate-500"></i>
                            <span>Freeze Baseline</span>
                        </button>
                    )}
                    {onOpenCreateMilestone && (
                        <ThemedButton
                            variant="soft"
                            tone="accent"
                            size="sm"
                            onClick={onOpenCreateMilestone}
                            className="rounded-lg"
                        >
                            <i className="fa-solid fa-flag-checkered"></i>
                            <span>+ Milestone</span>
                        </ThemedButton>
                    )}
                    {onOpenCreateTask && (
                        <ThemedButton
                            variant="primary"
                            size="sm"
                            onClick={onOpenCreateTask}
                            className="px-3.5 rounded-lg font-bold shadow-sm"
                        >
                            <span>+ Add Task</span>
                        </ThemedButton>
                    )}
                    {onOpenEditModal && (
                        <button
                            onClick={onOpenEditModal}
                            className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5"
                            title="Edit Project Specifications"
                        >
                            <i className="fa-regular fa-pen-to-square text-slate-600"></i>
                            <span>Edit</span>
                        </button>
                    )}
                    {onDeleteProject && (
                        <button
                            onClick={onDeleteProject}
                            className="px-2.5 py-1.5 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                            title="Delete this project"
                        >
                            <i className="fa-regular fa-trash-can text-red-500"></i>
                        </button>
                    )}
                </div>
            </div>

            {/* Main Title Banner & Attributes */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-1">
                <div>
                    <div className="flex flex-wrap items-center gap-2.5 mb-1.5">
                        <span className="text-xs font-bold font-mono text-[#17365D] bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                            {project.code}
                        </span>
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full border bg-emerald-50 text-emerald-700 border-emerald-200 capitalize">
                            {project.status?.replace("_", " ")}
                        </span>
                        <ThemedBadge tone="accent" size="sm" className="text-xs capitalize">
                            {project.priority} priority
                        </ThemedBadge>
                        <span className="text-xs text-slate-500 flex items-center gap-1">
                            <i className={`fa-solid ${project.visibility === "private" ? "fa-lock text-slate-400" : "fa-globe text-slate-400"}`}></i>
                            <span className="capitalize">{project.visibility}</span>
                        </span>
                    </div>

                    <h1 className="text-2xl font-black text-[#17212F] tracking-tight">
                        {project.name}
                    </h1>
                    {project.description && (
                        <p className="text-xs text-[#5B6573] max-w-2xl mt-1 leading-relaxed">
                            {project.description}
                        </p>
                    )}
                </div>

                {/* Stakeholders & Key People */}
                <div className="flex items-center gap-5 bg-slate-50/80 border border-slate-200/80 p-3 rounded-xl">
                    {/* Owner / Project Manager */}
                    <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-[#17365D] to-[#2878C7] text-white flex items-center justify-center font-bold text-xs shadow-sm">
                            {project.owner_name ? project.owner_name[0].toUpperCase() : "P"}
                        </div>
                        <div>
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Project Lead</p>
                            <p className="text-xs font-bold text-[#17212F] truncate max-w-[110px]" title={project.owner_name}>
                                {project.owner_name || "Unassigned"}
                            </p>
                        </div>
                    </div>

                    <div className="h-7 w-px bg-slate-200"></div>

                    {/* Executive Sponsor */}
                    <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-purple-700 to-indigo-500 text-white flex items-center justify-center font-bold text-xs shadow-sm">
                            {project.sponsor_name ? project.sponsor_name[0].toUpperCase() : "S"}
                        </div>
                        <div>
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Executive Sponsor</p>
                            <p className="text-xs font-bold text-[#17212F] truncate max-w-[110px]" title={project.sponsor_name}>
                                {project.sponsor_name || "None Designated"}
                            </p>
                        </div>
                    </div>
                </div>
            </div>

            {/* Quick Scorecard Metric Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100 text-xs">
                {/* Progress bar */}
                <div className="p-3 bg-[#F8FAFC] border border-[#EDF2F7] rounded-xl space-y-1.5">
                    <div className="flex justify-between items-center text-[#5B6573] font-semibold text-xs">
                        <span>Overall Progress</span>
                        <span className="font-bold text-[#17212F]">{progress}%</span>
                    </div>
                    <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                        <div
                            className={`h-full rounded-full transition-all duration-300 ${
                                progress >= 80 ? "bg-[#10B981]" : progress >= 40 ? "" : "bg-[#F59E0B]"
                            }`}
                            style={{
                                width: `${progress}%`,
                                ...(progress >= 40 && progress < 80
                                    ? { backgroundColor: "var(--org-rail-accent, #2878C7)" }
                                    : undefined)
                            }}
                        />
                    </div>
                    {Number(project.metrics?.total_tasks || 0) > 0 && (
                        <p className="text-[10px] text-slate-400">
                            {project.metrics.completed_tasks || 0} of {project.metrics.total_tasks} task{Number(project.metrics.total_tasks) === 1 ? "" : "s"} done
                        </p>
                    )}
                </div>

                {/* Budget */}
                <div className="p-3 bg-[#F8FAFC] border border-[#EDF2F7] rounded-xl">
                    <p className="text-[10px] font-bold text-[#5B6573] uppercase tracking-wider">Approved Budget</p>
                    <p className="text-sm font-black text-[#17212F] mt-0.5">
                        {formatCurrency(approvedBudget, currency)}
                    </p>
                    <p className={`text-[11px] font-semibold ${isOverBudget ? "text-red-600" : "text-slate-500"}`}>
                        Spent: {formatCurrency(actualCost, currency)}
                    </p>
                </div>

                {/* Timeline */}
                <div className="p-3 bg-[#F8FAFC] border border-[#EDF2F7] rounded-xl">
                    <p className="text-[10px] font-bold text-[#5B6573] uppercase tracking-wider">Project Timeline</p>
                    <p className="text-xs font-bold text-[#17212F] mt-0.5 truncate">
                        {startDate} → {endDate}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                        Target completion schedule
                    </p>
                </div>

                {/* Workstream summary */}
                <div className="p-3 bg-[#F8FAFC] border border-[#EDF2F7] rounded-xl flex items-center justify-between">
                    <div>
                        <p className="text-[10px] font-bold text-[#5B6573] uppercase tracking-wider">Workstream Gates</p>
                        <p className="text-xs font-bold text-[#17212F] mt-0.5">
                            {project.phases?.length || 0} Phase{(project.phases?.length || 0) === 1 ? "" : "s"} &bull; {project.milestones?.length || 0} Milestone{(project.milestones?.length || 0) === 1 ? "" : "s"}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                            {project.metrics?.open_risks || 0} monitored risk{Number(project.metrics?.open_risks || 0) === 1 ? "" : "s"}
                        </p>
                    </div>
                </div>
            </div>
        </div>
    );
}
