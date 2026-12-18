import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { usePermission } from "../../context/PermissionContext";
import {
    getTasks,
    getDashboardMetrics,
    getTaskMetadata,
    updateTask,
    bulkUpdateTasks
} from "../../api/taskApi";
import { createInstantMeeting } from "../../api/meetingApi";
import TaskStateWrapper from "../../components/tasks/TaskStateWrapper";
import TaskDashboardView from "../../components/tasks/TaskDashboardView";
import TaskListView from "../../components/tasks/TaskListView";
import TaskKanbanView from "../../components/tasks/TaskKanbanView";
import TaskCalendarView from "../../components/tasks/TaskCalendarView";
import TaskGanttView from "../../components/tasks/TaskGanttView";
import TaskCreateDrawer from "../../components/tasks/TaskCreateDrawer";
import TaskDetailDrawer from "../../components/tasks/TaskDetailDrawer";
import { TASK_STATUS_OPTIONS, getTaskStatusLabel } from "../../components/tasks/TaskBadges";

export default function TasksPage() {
    const { hasModule, hasPermission } = usePermission();
    const projectsEnabled = hasModule("projects");
    const meetingsEnabled = hasModule("meetings") && hasPermission("meetings", "write");
    const canCreateTask = hasPermission("tasks", "write");
    const canUpdateTask = hasPermission("tasks", "update");
    const canDeleteTask = hasPermission("tasks", "delete");

    // Current Active View ('dashboard' | 'list' | 'kanban' | 'calendar' | 'gantt')
    const [activeView, setActiveView] = useState("list");

    // Data States
    const [tasks, setTasks] = useState([]);
    const [dashboardData, setDashboardData] = useState(null);
    const [metadata, setMetadata] = useState({ projects: [], users: [], labels: [], statuses: [], priorities: [] });
    
    // UI / Fetch States
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [permissionDenied, setPermissionDenied] = useState(false);

    // Filters & Search
    const [search, setSearch] = useState("");
    const [selectedProject, setSelectedProject] = useState("");
    const [selectedStatus, setSelectedStatus] = useState("");
    const [selectedPriority, setSelectedPriority] = useState("");
    const [selectedAssignee, setSelectedAssignee] = useState("");
    const [dueFilter, setDueFilter] = useState("");
    const [filterDropdownOpen, setFilterDropdownOpen] = useState(false);
    const filterDropdownRef = useRef(null);

    // Filter available assignees dropdown when a specific project is selected
    const filteredAssigneesForFilter = useMemo(() => {
        if (!metadata.users) return [];
        if (!selectedProject) {
            return metadata.users;
        }
        const memberSet = new Set(
            (metadata.project_members || [])
                .filter((pm) => Number(pm.project_id) === Number(selectedProject))
                .map((pm) => Number(pm.user_id))
        );
        return metadata.users.filter((u) => memberSet.has(Number(u.id)));
    }, [selectedProject, metadata.users, metadata.project_members]);

    useEffect(() => {
        if (selectedProject) {
            setSelectedAssignee((prev) => {
                if (!prev) return "";
                const isValid = filteredAssigneesForFilter.some((u) => Number(u.id) === Number(prev));
                return isValid ? prev : "";
            });
        }
    }, [selectedProject, filteredAssigneesForFilter]);

    // Close filters dropdown on click outside
    useEffect(() => {
        const handleClickOutside = (event) => {
            if (filterDropdownRef.current && !filterDropdownRef.current.contains(event.target)) {
                setFilterDropdownOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    // Selection for Bulk Actions
    const [selectedTaskIds, setSelectedTaskIds] = useState([]);
    const [startingMeeting, setStartingMeeting] = useState(false);
    const startingMeetingRef = useRef(false);

    // URL Search params for deep link opening of task detail drawer
    const [searchParams, setSearchParams] = useSearchParams();
    const navigate = useNavigate();

    const handleStartTaskMeeting = async () => {
        if (!meetingsEnabled || startingMeetingRef.current) return;
        startingMeetingRef.current = true;
        setStartingMeeting(true);
        let didNavigate = false;
        try {
            const projId = projectsEnabled && selectedProject ? parseInt(selectedProject, 10) : null;
            const projObj = projId ? metadata.projects?.find((p) => Number(p.id) === projId) : null;
            const res = await createInstantMeeting({
                title: projObj
                    ? `Task Review - ${projObj.code || projObj.name}`
                    : "Task Standup & Review Meeting",
                project_id: projId,
                ...(projId ? { is_private: true, invite_project_members: true } : {})
            });
            if (res.data?.success && res.data.meeting) {
                didNavigate = true;
                toast.success(projId ? "Private project task meeting started!" : "Task meeting started!");
                navigate(`/meetings/join/${res.data.meeting.room_code}`);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to start meeting");
        } finally {
            if (!didNavigate) {
                startingMeetingRef.current = false;
                setStartingMeeting(false);
            }
        }
    };

    // Drawers
    const [createDrawerOpen, setCreateDrawerOpen] = useState(false);
    const [selectedTaskIdForDetail, setSelectedTaskIdForDetail] = useState(null);

    // Sync URL ?taskId=..., ?view=..., ?projectId=..., ?due=..., and ?openCreate=true with states
    useEffect(() => {
        const qTaskId = searchParams.get("taskId");
        if (qTaskId) {
            setSelectedTaskIdForDetail(Number(qTaskId));
        }
        const qView = searchParams.get("view");
        if (qView && ["dashboard", "list", "kanban", "calendar", "gantt"].includes(qView)) {
            setActiveView(qView);
        }
        const qProj = searchParams.get("projectId");
        if (qProj) {
            setSelectedProject(qProj);
        }
        const qDue = searchParams.get("due");
        if (qDue && ["overdue", "today", "upcoming", "no_date"].includes(qDue)) {
            setDueFilter(qDue);
        }
        const openCreate = searchParams.get("openCreate");
        if (openCreate === "true" && canCreateTask) {
            setCreateDrawerOpen(true);
            const next = new URLSearchParams(searchParams);
            next.delete("openCreate");
            setSearchParams(next, { replace: true });
        }
    }, [searchParams, setSearchParams, canCreateTask]);

    // Handle closing detail drawer cleanly
    const handleCloseDetail = () => {
        setSelectedTaskIdForDetail(null);
        if (searchParams.has("taskId")) {
            searchParams.delete("taskId");
            setSearchParams(searchParams, { replace: true });
        }
    };

    // Fetch Metadata
    const loadMetadata = async () => {
        try {
            const res = await getTaskMetadata();
            if (res.data?.success) {
                setMetadata(res.data.data);
            }
        } catch (err) {
            console.error("Metadata load error:", err);
        }
    };

    // Fetch Tasks & Dashboard Data
    const loadData = useCallback(async () => {
        try {
            setLoading(true);
            setError(null);
            setPermissionDenied(false);

            const params = {};
            if (search.trim()) params.search = search.trim();
            if (selectedProject) params.project_id = selectedProject;
            if (selectedStatus) params.status = selectedStatus;
            if (selectedPriority) params.priority = selectedPriority;
            if (selectedAssignee) params.assignee_id = selectedAssignee;
            if (dueFilter) params.due_filter = dueFilter;

            const [tasksRes, dashRes] = await Promise.all([
                getTasks(params),
                getDashboardMetrics()
            ]);

            if (tasksRes.data?.success) {
                setTasks(tasksRes.data.data || []);
            }
            if (dashRes.data?.success) {
                setDashboardData(dashRes.data.data || null);
            }
        } catch (err) {
            console.error("Task page load error:", err);
            if (err.response?.status === 403) {
                setPermissionDenied(true);
            } else {
                setError(err.response?.data?.message || err.message || "Failed to load tasks");
            }
        } finally {
            setLoading(false);
        }
    }, [search, selectedProject, selectedStatus, selectedPriority, selectedAssignee, dueFilter]);

    useEffect(() => {
        loadMetadata();
    }, []);

    useEffect(() => {
        loadData();
    }, [loadData]);

    // Listen to global timer stop/save events to refresh task list and metrics
    useEffect(() => {
        const handleGlobalTaskUpdate = () => {
            loadData();
        };
        window.addEventListener("task-updated", handleGlobalTaskUpdate);
        return () => window.removeEventListener("task-updated", handleGlobalTaskUpdate);
    }, [loadData]);

    // Bulk selection handlers
    const handleToggleSelectTask = (id) => {
        if (selectedTaskIds.includes(id)) {
            setSelectedTaskIds(selectedTaskIds.filter((tId) => tId !== id));
        } else {
            setSelectedTaskIds([...selectedTaskIds, id]);
        }
    };

    const handleSelectAll = () => {
        if (selectedTaskIds.length === tasks.length) {
            setSelectedTaskIds([]);
        } else {
            setSelectedTaskIds(tasks.map((t) => t.id));
        }
    };

    const handleBulkAction = async (action, value) => {
        try {
            const res = await bulkUpdateTasks({
                task_ids: selectedTaskIds,
                action,
                value
            });
            if (res.data?.success) {
                toast.success(res.data.message || "Bulk update applied");
                setSelectedTaskIds([]);
                loadData();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed bulk update");
        }
    };

    // Quick status change from Kanban
    const handleStatusChange = async (taskId, newStatus) => {
        try {
            const res = await updateTask(taskId, { status: newStatus });
            if (res.data?.success) {
                toast.success(`Task moved to ${getTaskStatusLabel(newStatus)}`);
                loadData();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update status");
        }
    };

    // Filter reset
    const handleClearFilters = () => {
        setSearch("");
        setSelectedProject("");
        setSelectedStatus("");
        setSelectedPriority("");
        setSelectedAssignee("");
        setDueFilter("");
    };

    const hasActiveFilters = Boolean(
        search.trim() || selectedProject || selectedStatus || selectedPriority || selectedAssignee || dueFilter
    );

    const activeFilterCount = [
        projectsEnabled ? selectedProject : "",
        selectedAssignee,
        selectedPriority,
        selectedStatus,
        dueFilter
    ].filter(Boolean).length;

    const isFilterEmpty = hasActiveFilters && tasks.length === 0;
    const isZeroDataEmpty = !hasActiveFilters && tasks.length === 0;

    return (
        <div className="flex flex-col min-h-full bg-[#F6F8FB] font-sans">
            {/* View Tabs + Actions & Consolidated Filters Popover */}
            <div className="px-4 sm:px-6 py-3.5 bg-[#F6F8FB] border-b border-slate-200/80 shrink-0 select-none relative z-20">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    {/* View Paradigm Switcher */}
                    <div className="w-full md:w-auto md:flex-1 min-w-0 overflow-x-auto thin-scrollbar">
                        <div className="grid grid-cols-5 min-w-[460px] rounded-xl border border-slate-200/90 bg-white p-1 text-xs font-bold gap-1 shadow-2xs">
                            <button
                                type="button"
                                onClick={() => setActiveView("dashboard")}
                                className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-md transition-all cursor-pointer whitespace-nowrap ${
                                    activeView === "dashboard"
                                        ? "bg-[#17365D] text-white shadow-xs"
                                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100/70"
                                }`}
                            >
                                <i className="fa-solid fa-chart-pie text-xs shrink-0"></i>
                                <span className="truncate">Dashboard</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setActiveView("list")}
                                className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-md transition-all cursor-pointer whitespace-nowrap ${
                                    activeView === "list"
                                        ? "bg-[#17365D] text-white shadow-xs"
                                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100/70"
                                }`}
                            >
                                <i className="fa-solid fa-table-list text-xs shrink-0"></i>
                                <span className="truncate">List View</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setActiveView("kanban")}
                                className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-md transition-all cursor-pointer whitespace-nowrap ${
                                    activeView === "kanban"
                                        ? "bg-[#17365D] text-white shadow-xs"
                                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100/70"
                                }`}
                            >
                                <i className="fa-solid fa-table-columns text-xs shrink-0"></i>
                                <span className="truncate">Kanban</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setActiveView("calendar")}
                                className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-md transition-all cursor-pointer whitespace-nowrap ${
                                    activeView === "calendar"
                                        ? "bg-[#17365D] text-white shadow-xs"
                                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100/70"
                                }`}
                            >
                                <i className="fa-regular fa-calendar-days text-xs shrink-0"></i>
                                <span className="truncate">Calendar</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setActiveView("gantt")}
                                className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-md transition-all cursor-pointer whitespace-nowrap ${
                                    activeView === "gantt"
                                        ? "bg-[#17365D] text-white shadow-xs"
                                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100/70"
                                }`}
                            >
                                <i className="fa-solid fa-timeline text-xs shrink-0"></i>
                                <span className="truncate">Gantt</span>
                            </button>
                        </div>
                    </div>

                    {/* Right Action Controls + Filters Dropdown */}
                    <div className="shrink-0 flex items-center gap-2 ml-auto">
                        {canCreateTask && (
                            <button
                                type="button"
                                onClick={() => setCreateDrawerOpen(true)}
                                className="h-9 px-3 bg-[#17365D] hover:bg-[#102642] text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
                                title="Create New Task"
                            >
                                <i className="fa-solid fa-plus text-xs"></i>
                                <span>New Task</span>
                            </button>
                        )}

                        {meetingsEnabled && (
                            <button
                                type="button"
                                onClick={handleStartTaskMeeting}
                                disabled={startingMeeting}
                                className="h-9 px-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
                                title="Start instant video meeting for task review"
                            >
                                <i className={`fa-solid ${startingMeeting ? "fa-circle-notch fa-spin" : "fa-video"} text-xs`}></i>
                                <span>{startingMeeting ? "Starting..." : "Start Meeting"}</span>
                            </button>
                        )}

                        <div className="relative flex items-center gap-1.5" ref={filterDropdownRef}>
                            <button
                                type="button"
                                onClick={() => setFilterDropdownOpen(!filterDropdownOpen)}
                                className={`h-9 px-3.5 border rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer transition-all shadow-2xs whitespace-nowrap ${
                                    activeFilterCount > 0 || filterDropdownOpen
                                        ? "border-[#2878C7] bg-blue-50 text-[#2878C7]"
                                        : "border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50"
                                }`}
                                title="Filter Tasks"
                            >
                                <i className="fa-solid fa-sliders text-xs"></i>
                                <span>Filters</span>
                                {activeFilterCount > 0 && (
                                    <span className="min-w-4 h-4 px-1 rounded-full bg-[#2878C7] text-white flex items-center justify-center text-[10px] font-bold">
                                        {activeFilterCount}
                                    </span>
                                )}
                                <i className="fa-solid fa-chevron-down text-[10px] opacity-70"></i>
                            </button>

                            {activeFilterCount > 0 && (
                                <button
                                    type="button"
                                    onClick={handleClearFilters}
                                    className="h-9 px-2 text-xs text-slate-400 hover:text-red-500 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                                    title="Reset all filters"
                                >
                                    <i className="fa-solid fa-xmark"></i>
                                </button>
                            )}

                            {/* Filters Popover Menu (anchored below button via top-full) */}
                            {filterDropdownOpen && (
                                <div className="absolute right-0 top-full mt-2 w-72 max-h-[calc(100vh-11rem)] overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-2xl z-20 p-4 space-y-3.5 animate-in fade-in duration-150">
                                    <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                                        <div className="flex items-center gap-1.5 font-bold text-xs text-[#17212F] uppercase tracking-wider">
                                            <i className="fa-solid fa-sliders text-[#2878C7]"></i>
                                            <span>Task Filters</span>
                                        </div>
                                        {activeFilterCount > 0 && (
                                            <button
                                                type="button"
                                                onClick={handleClearFilters}
                                                className="text-[11px] text-red-600 hover:underline font-semibold cursor-pointer"
                                            >
                                                Reset All
                                            </button>
                                        )}
                                    </div>

                                    {/* Project Filter (only when projects module is enabled) */}
                                    {projectsEnabled && (
                                        <div className="space-y-1">
                                            <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                                                Project
                                            </label>
                                            <select
                                                value={selectedProject}
                                                onChange={(e) => setSelectedProject(e.target.value)}
                                                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-800 focus:outline-hidden focus:border-[#2878C7] cursor-pointer"
                                            >
                                                <option value="">All Projects</option>
                                                {metadata.projects?.map((p) => (
                                                    <option key={p.id} value={p.id}>{p.code}: {p.name}</option>
                                                ))}
                                            </select>
                                        </div>
                                    )}

                                {/* Assignee Filter with Company & Department details */}
                                <div className="space-y-1">
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                                        Assignee
                                    </label>
                                    <select
                                        value={selectedAssignee}
                                        onChange={(e) => setSelectedAssignee(e.target.value)}
                                        className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-800 focus:outline-hidden focus:border-[#2878C7] cursor-pointer"
                                    >
                                        <option value="">All Assignees</option>
                                        {filteredAssigneesForFilter.map((u) => (
                                            <option key={u.id} value={u.id}>
                                                {u.name} {u.company_name ? `(${u.company_name}${u.department_name ? ` - ${u.department_name}` : ''})` : ''}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                {/* Priority Filter */}
                                <div className="space-y-1">
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                                        Priority
                                    </label>
                                    <select
                                        value={selectedPriority}
                                        onChange={(e) => setSelectedPriority(e.target.value)}
                                        className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-800 focus:outline-hidden focus:border-[#2878C7] cursor-pointer"
                                    >
                                        <option value="">All Priorities</option>
                                        <option value="urgent">Urgent</option>
                                        <option value="high">High</option>
                                        <option value="medium">Medium</option>
                                        <option value="low">Low</option>
                                    </select>
                                </div>

                                {/* Status Filter */}
                                <div className="space-y-1">
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                                        Status
                                    </label>
                                    <select
                                        value={selectedStatus}
                                        onChange={(e) => setSelectedStatus(e.target.value)}
                                        className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-800 focus:outline-hidden focus:border-[#2878C7] cursor-pointer"
                                    >
                                        <option value="">All Statuses</option>
                                        {TASK_STATUS_OPTIONS.map((opt) => (
                                            <option key={opt.value} value={opt.value}>
                                                {opt.label}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                    {/* Deadline Filter */}
                                    <div className="space-y-1">
                                        <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                                            Deadline
                                        </label>
                                        <select
                                            value={dueFilter}
                                            onChange={(e) => setDueFilter(e.target.value)}
                                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-800 focus:outline-hidden focus:border-[#2878C7] cursor-pointer"
                                        >
                                            <option value="">All Deadlines</option>
                                            <option value="overdue">Overdue</option>
                                            <option value="today">Due Today</option>
                                            <option value="this_week">Due This Week</option>
                                        </select>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* Main Interactive Content Canvas with 6 Mandatory UI States */}
            <div className="flex-1 p-4 sm:p-6">
                <TaskStateWrapper
                    loading={loading}
                    error={error}
                    onRetry={loadData}
                    permissionDenied={permissionDenied}
                    isEmpty={isZeroDataEmpty}
                    isFilterEmpty={isFilterEmpty}
                    onClearFilters={handleClearFilters}
                    onAction={canCreateTask ? () => setCreateDrawerOpen(true) : null}
                    actionLabel="Create First Task"
                    emptyTitle="No tasks created yet"
                    emptyDescription="Your task workspace is ready. Create a task with assignees, dependencies, and deadlines to begin collaborating."
                >
                    {activeView === "dashboard" && (
                        <TaskDashboardView
                            dashboardData={dashboardData}
                            onOpenDetail={(id) => setSelectedTaskIdForDetail(id)}
                            onOpenCreate={canCreateTask ? () => setCreateDrawerOpen(true) : null}
                            projectsEnabled={projectsEnabled}
                        />
                    )}

                    {activeView === "list" && (
                        <TaskListView
                            tasks={tasks}
                            selectedTaskIds={selectedTaskIds}
                            onToggleSelectTask={handleToggleSelectTask}
                            onSelectAll={handleSelectAll}
                            onOpenDetail={(id) => setSelectedTaskIdForDetail(id)}
                            onBulkAction={handleBulkAction}
                            metadata={metadata}
                            search={search}
                            onSearchChange={setSearch}
                            onOpenCreate={canCreateTask ? () => setCreateDrawerOpen(true) : null}
                            projectsEnabled={projectsEnabled}
                            canUpdate={canUpdateTask}
                            canDelete={canDeleteTask}
                        />
                    )}

                    {activeView === "kanban" && (
                        <TaskKanbanView
                            tasks={tasks}
                            onOpenDetail={(id) => setSelectedTaskIdForDetail(id)}
                            onStatusChange={handleStatusChange}
                            onOpenCreate={canCreateTask ? () => setCreateDrawerOpen(true) : null}
                            canUpdate={canUpdateTask}
                            projectsEnabled={projectsEnabled}
                        />
                    )}

                    {activeView === "calendar" && (
                        <TaskCalendarView
                            tasks={tasks}
                            onOpenDetail={(id) => setSelectedTaskIdForDetail(id)}
                        />
                    )}

                    {activeView === "gantt" && (
                        <TaskGanttView
                            tasks={tasks}
                            onOpenDetail={(id) => setSelectedTaskIdForDetail(id)}
                            onTaskUpdated={loadData}
                            canUpdate={canUpdateTask}
                        />
                    )}
                </TaskStateWrapper>
            </div>

            {/* Slide-over Drawers */}
            <TaskCreateDrawer
                isOpen={createDrawerOpen}
                onClose={() => setCreateDrawerOpen(false)}
                onCreated={loadData}
                metadata={metadata}
                existingTasks={tasks}
            />

            <TaskDetailDrawer
                taskId={selectedTaskIdForDetail}
                isOpen={Boolean(selectedTaskIdForDetail)}
                onClose={handleCloseDetail}
                onSelectTask={(id) => setSelectedTaskIdForDetail(id)}
                onUpdated={loadData}
                allTasks={tasks}
            />
        </div>
    );
}
