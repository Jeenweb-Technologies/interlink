import React, { useState, useEffect, useCallback, useRef } from "react";
import { useParams, useSearchParams, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { getProjectById, getProjectMetadata, createProjectBaseline } from "../../api/projectApi";
import { getTasks, getTaskMetadata, updateTask, bulkUpdateTasks } from "../../api/taskApi";
import { createInstantMeeting, getMeetings } from "../../api/meetingApi";
import { usePermission } from "../../context/PermissionContext";
import { ThemedButton, ThemedBadge } from "../../components/ui/ThemedControls";
import ProjectStateWrapper from "../../components/projects/ProjectStateWrapper";
import ProjectHeader from "../../components/projects/ProjectHeader";
import ProjectEmailTeamModal from "../../components/projects/ProjectEmailTeamModal";
import ProjectEditModal from "../../components/projects/ProjectEditModal";
import ProjectDeleteConfirmModal from "../../components/projects/ProjectDeleteConfirmModal";
import TaskListView from "../../components/tasks/TaskListView";
import TaskCreateDrawer from "../../components/tasks/TaskCreateDrawer";
import TaskDetailDrawer from "../../components/tasks/TaskDetailDrawer";
import ProjectSubprojectsView from "../../components/projects/ProjectSubprojectsView";
import ProjectGanttView from "../../components/projects/ProjectGanttView";
import ProjectMilestonesAndRisksView from "../../components/projects/ProjectMilestonesAndRisksView";
import ProjectWorkloadView from "../../components/projects/ProjectWorkloadView";
import ProjectDocumentsView from "../../components/projects/ProjectDocumentsView";
import ProjectReportView from "../../components/projects/ProjectReportView";
import { useActiveMeeting } from "../../context/ActiveMeetingContext";
import { getMeetingScheduleInfo } from "../../utils/meetingStatus";

const VALID_WORKSPACE_TABS = ["overview", "tasks", "subprojects", "gantt", "milestones_risks", "workload", "documents", "meetings", "report"];

export default function ProjectWorkspacePage() {
    const { id } = useParams();
    const [searchParams, setSearchParams] = useSearchParams();
    const navigate = useNavigate();
    const { activeRoomCode, maximizeMeeting } = useActiveMeeting();
    const { hasModule, hasPermission } = usePermission();
    const canTasksModule = hasModule("tasks") && hasPermission("tasks", "read");
    const canCreateTask = hasModule("tasks") && hasPermission("tasks", "write");
    const canMeetingsModule = hasModule("meetings") && hasPermission("meetings", "read");
    const canStartMeeting = hasModule("meetings") && hasPermission("meetings", "write");
    const canUpdateProject = hasPermission("projects", "update");
    const canWriteProject = hasPermission("projects", "write");

    const [startingMeeting, setStartingMeeting] = useState(false);
    const startingMeetingRef = useRef(false);

    const handleStartProjectMeeting = async () => {
        if (!project || startingMeetingRef.current) return;
        startingMeetingRef.current = true;
        setStartingMeeting(true);
        let didNavigate = false;
        try {
            const res = await createInstantMeeting({
                title: `${project.name} - Project Sync`,
                project_id: project.id,
                is_private: true,
                invite_project_members: true
            });
            if (res.data?.success && res.data.meeting) {
                didNavigate = true;
                const count = Number(res.data.invitedCount || 0);
                toast.success(
                    count > 0
                        ? `Private project meeting started! Invited ${count} project member${count === 1 ? "" : "s"}.`
                        : "Private project meeting started!"
                );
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

    // Active workspace tab
    const initialTabParam = searchParams.get("tab");
    const [activeTab, setActiveTab] = useState(VALID_WORKSPACE_TABS.includes(initialTabParam) ? initialTabParam : "overview");

    // Data states
    const [project, setProject] = useState(null);
    const [tasks, setTasks] = useState([]);
    const [projectMeetings, setProjectMeetings] = useState([]);
    const [metadata, setMetadata] = useState({ projects: [], users: [], labels: [], statuses: [], priorities: [] });

    // UI states
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [permissionDenied, setPermissionDenied] = useState(false);
    const [notFound, setNotFound] = useState(false);

    // Drawers & Modals
    const [createTaskDrawerOpen, setCreateTaskDrawerOpen] = useState(false);
    const [selectedTaskIdForDetail, setSelectedTaskIdForDetail] = useState(null);
    const [emailTeamModalOpen, setEmailTeamModalOpen] = useState(false);
    const [editModalOpen, setEditModalOpen] = useState(false);
    const [deleteModalOpen, setDeleteModalOpen] = useState(false);
    const [ganttRefreshKey, setGanttRefreshKey] = useState(0);
    const [openMilestoneModalSignal, setOpenMilestoneModalSignal] = useState(0);

    // Current user & admin / owner permission check for deletion
    const currentUser = React.useMemo(() => {
        try {
            return JSON.parse(localStorage.getItem("user") || "{}");
        } catch {
            return {};
        }
    }, []);

    const role = (currentUser.role || "").toLowerCase();
    const isAdmin = role === "admin" || role === "super admin" || role === "super_admin" || role === "developer";

    const canDeleteProject = React.useCallback((proj) => {
        if (!proj) return false;
        if (isAdmin) return true;
        return Number(proj.owner_id) === Number(currentUser.id) || Number(proj.sponsor_id) === Number(currentUser.id);
    }, [isAdmin, currentUser.id]);

    // Selection for Bulk Actions
    const [selectedTaskIds, setSelectedTaskIds] = useState([]);

    const handleToggleSelectTask = (taskId) => {
        if (selectedTaskIds.includes(taskId)) {
            setSelectedTaskIds(selectedTaskIds.filter((tId) => tId !== taskId));
        } else {
            setSelectedTaskIds([...selectedTaskIds, taskId]);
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
                loadProject();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed bulk update");
        }
    };

    const loadProject = useCallback(async () => {
        try {
            setLoading(true);
            setError(null);
            setPermissionDenied(false);
            setNotFound(false);

            const pRes = await getProjectById(id);
            if (pRes.data?.success) {
                setProject(pRes.data.data);
            }

            const [tRes, mRes, mtgRes] = await Promise.all([
                canTasksModule
                    ? getTasks({ project_id: id }).catch(() => ({ data: { data: [] } }))
                    : Promise.resolve({ data: { data: [] } }),
                canTasksModule
                    ? getTaskMetadata({ project_id: id }).catch(() => null)
                    : getProjectMetadata().catch(() => null),
                canMeetingsModule
                    ? getMeetings({ project_id: id }).catch(() => ({ data: { meetings: [] } }))
                    : Promise.resolve({ data: { meetings: [] } })
            ]);

            if (tRes?.data?.success) {
                setTasks(tRes.data.data || []);
            } else {
                setTasks([]);
            }
            if (mRes?.data?.success) {
                setMetadata(mRes.data.data || {});
            }
            if (mtgRes?.data?.success) {
                setProjectMeetings(mtgRes.data.meetings || []);
            } else {
                setProjectMeetings([]);
            }
        } catch (err) {
            if (err.response?.status === 403) {
                setPermissionDenied(true);
            } else if (err.response?.status === 404) {
                setNotFound(true);
            } else {
                console.error("Workspace load error:", err);
                setError(err.response?.data?.message || "Failed to load project workspace");
            }
        } finally {
            setLoading(false);
        }
    }, [id, canTasksModule, canMeetingsModule]);

    useEffect(() => {
        if (id) {
            const qTab = searchParams.get("tab");
            setActiveTab(qTab && VALID_WORKSPACE_TABS.includes(qTab) ? qTab : "overview");
            loadProject();
        }
    }, [id, loadProject]);

    // Handle deep-linked task or tab opening
    useEffect(() => {
        const qTaskId = searchParams.get("taskId");
        if (qTaskId) {
            setSelectedTaskIdForDetail(Number(qTaskId));
        }
        const qTab = searchParams.get("tab");
        if (qTab && VALID_WORKSPACE_TABS.includes(qTab)) {
            setActiveTab(qTab);
        }
    }, [searchParams]);

    const handleCloseDetail = () => {
        setSelectedTaskIdForDetail(null);
        if (searchParams.has("taskId")) {
            searchParams.delete("taskId");
            setSearchParams(searchParams, { replace: true });
        }
    };

    const handleStatusChange = async (taskId, newStatus) => {
        try {
            const res = await updateTask(taskId, { status: newStatus });
            if (res.data?.success) {
                toast.success(`Task moved to ${newStatus}`);
                loadProject();
            }
        } catch (err) {
            toast.error("Failed to update status");
        }
    };

    const handleFreezeBaseline = async () => {
        try {
            const res = await createProjectBaseline(id, {
                name: `Approved Baseline (${new Date().toLocaleDateString()})`
            });
            if (res.data?.success) {
                toast.success(res.data.message || "Baseline frozen!");
                setGanttRefreshKey((k) => k + 1);
                loadProject();
            }
        } catch (err) {
            toast.error("Failed to freeze baseline");
        }
    };

    const tabs = [
        { id: "overview", label: "Overview" },
        ...(canTasksModule ? [{ id: "tasks", label: `Tasks (${tasks.length})` }] : []),
        { id: "subprojects", label: `Sub-projects (${project?.metrics?.subprojects_count || 0})` },
        { id: "gantt", label: "Gantt & Timeline" },
        { id: "milestones_risks", label: "Milestones & Risks" },
        { id: "workload", label: "Team Workload" },
        { id: "documents", label: `Files (${project?.metrics?.total_documents || 0})` },
        ...(canMeetingsModule ? [{ id: "meetings", label: `Meetings (${projectMeetings.length})` }] : []),
        { id: "report", label: "Status Report" }
    ];

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 lg:p-8 space-y-6">
            <ProjectStateWrapper
                loading={loading}
                error={error}
                onRetry={loadProject}
                permissionDenied={permissionDenied}
                notFound={notFound}
            >
                {project && (
                    <>
                        {/* Project Header Banner */}
                        <ProjectHeader
                            project={project}
                            onOpenCreateTask={canCreateTask ? () => setCreateTaskDrawerOpen(true) : null}
                            onOpenCreateMilestone={
                                canUpdateProject || canWriteProject
                                    ? () => {
                                          setActiveTab("milestones_risks");
                                          setOpenMilestoneModalSignal((s) => s + 1);
                                      }
                                    : null
                            }
                            onOpenBaselineModal={canUpdateProject ? handleFreezeBaseline : null}
                            onStartMeeting={canStartMeeting ? handleStartProjectMeeting : null}
                            startingMeeting={startingMeeting}
                            onOpenEmailTeamModal={canUpdateProject || canWriteProject ? () => setEmailTeamModalOpen(true) : null}
                            onOpenEditModal={canUpdateProject ? () => setEditModalOpen(true) : null}
                            onDeleteProject={canDeleteProject(project) ? () => setDeleteModalOpen(true) : null}
                        />

                        {/* Navigation Filter / Workspace Tabs Bar: Wraps cleanly across sidebar open/close */}
                        <div className="w-full bg-white rounded-xl border border-[#E2E8F0] shadow-sm">
                            <div className="flex flex-wrap items-center gap-1 px-2 text-xs font-bold">
                                {tabs.map((tab) => (
                                    <button
                                        key={tab.id}
                                        onClick={() => setActiveTab(tab.id)}
                                        className={`shrink-0 py-3 px-3 border-b-2 transition-all cursor-pointer flex items-center justify-center whitespace-nowrap text-center ${
                                            activeTab === tab.id
                                                ? "org-accent-text"
                                                : "border-b-transparent text-[#5B6573] hover:text-[#17212F] hover:bg-slate-50/50"
                                        }`}
                                        style={
                                            activeTab === tab.id
                                                ? {
                                                      borderBottomColor: "var(--org-rail-accent, #17365D)",
                                                      backgroundColor: "var(--org-rail-accent-soft-badge, rgba(0, 86, 207, 0.06))",
                                                  }
                                                : undefined
                                        }
                                    >
                                        <span>{tab.label}</span>
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Tab Contents */}
                        <div className="space-y-4">
                            {/* 1. Overview Tab */}
                            {activeTab === "overview" && (
                                <div className="space-y-6 animate-in fade-in duration-150">
                                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                                        {/* Strategic Goals & Overview */}
                                        <div className="lg:col-span-2 bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-sm space-y-4">
                                            <h3 className="text-sm font-bold text-[#17212F] uppercase tracking-wider">
                                                Initiative Overview &amp; Scope
                                            </h3>
                                            <p className="text-xs text-[#5B6573] leading-relaxed">
                                                {project.description || "No detailed charter provided. Edit project details to establish scope and success criteria."}
                                            </p>

                                            {project.notes && (
                                                <div className="pt-3 border-t border-slate-100">
                                                    <h4 className="text-xs font-bold text-[#17365D] uppercase tracking-wider mb-2 flex items-center gap-1.5">
                                                        <i className="fa-solid fa-note-sticky text-[#2878C7]"></i>
                                                        <span>Project Notes &amp; Operational Details</span>
                                                    </h4>
                                                    <div className="text-xs text-[#5B6573] whitespace-pre-wrap leading-relaxed bg-slate-50 p-3.5 rounded-xl border border-slate-200/80">
                                                        {project.notes}
                                                    </div>
                                                </div>
                                            )}

                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-slate-100">
                                                <div className="p-3 bg-slate-50 rounded-lg">
                                                    <span className="text-[10px] font-bold text-slate-400 uppercase">Phases Defined</span>
                                                    <p className="text-base font-black text-[#17212F] mt-0.5">{project.phases?.length || 0}</p>
                                                </div>
                                                <div className="p-3 bg-slate-50 rounded-lg">
                                                    <span className="text-[10px] font-bold text-slate-400 uppercase">Target Milestones</span>
                                                    <p className="text-base font-black text-[#17212F] mt-0.5">{project.milestones?.length || 0}</p>
                                                </div>
                                                <div className="p-3 bg-slate-50 rounded-lg">
                                                    <span className="text-[10px] font-bold text-slate-400 uppercase">Active Team Size</span>
                                                    <p className="text-base font-black text-[#17212F] mt-0.5">{project.members?.length || 1}</p>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Key People & Governance */}
                                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-sm space-y-4">
                                            <h3 className="text-sm font-bold text-[#17212F] uppercase tracking-wider">
                                                Project Members ({project.members?.length || 0})
                                            </h3>
                                            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                                                {project.members?.map((m) => {
                                                    const isLead = Number(m.id) === Number(project.owner_id) || m.role === "project_manager";
                                                    const roleLabel = isLead
                                                        ? "Project Lead"
                                                        : m.role?.replace("_", " ");
                                                    return (
                                                        <div key={m.id} className="flex items-center justify-between p-2 rounded-lg bg-slate-50 text-xs">
                                                            <div className="flex items-center gap-2">
                                                                <div className="w-6 h-6 rounded-full org-accent-icon-box font-bold text-[10px] flex items-center justify-center">
                                                                    {m.name ? m.name[0].toUpperCase() : "U"}
                                                                </div>
                                                                <span className="font-semibold text-[#17212F]">{m.name}</span>
                                                            </div>
                                                            {isLead ? (
                                                                <ThemedBadge tone="accent" size="xs" className="font-bold capitalize">
                                                                    {roleLabel}
                                                                </ThemedBadge>
                                                            ) : (
                                                                <span className="text-[10px] font-semibold capitalize text-slate-500">
                                                                    {roleLabel}
                                                                </span>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* 2. Tasks Tab (Official Task Table) */}
                            {activeTab === "tasks" && (
                                <div className="w-full animate-in fade-in duration-150">
                                    <TaskListView
                                        title={`${project.code} Tasks`}
                                        tasks={tasks}
                                        selectedTaskIds={selectedTaskIds}
                                        onToggleSelectTask={handleToggleSelectTask}
                                        onSelectAll={handleSelectAll}
                                        onOpenDetail={(taskId) => setSelectedTaskIdForDetail(taskId)}
                                        onBulkAction={handleBulkAction}
                                        onOpenCreate={() => setCreateTaskDrawerOpen(true)}
                                    />
                                </div>
                            )}

                            {/* 3. Sub-projects Tab */}
                            {activeTab === "subprojects" && (
                                <div className="animate-in fade-in duration-150">
                                    <ProjectSubprojectsView
                                        projectId={id}
                                        projectCode={project.code}
                                        parentProject={project}
                                        onSubprojectCreated={loadProject}
                                    />
                                </div>
                            )}

                            {/* 4. Gantt & Timeline Tab */}
                            {activeTab === "gantt" && (
                                <div className="animate-in fade-in duration-150">
                                    <ProjectGanttView
                                        projectId={id}
                                        refreshKey={ganttRefreshKey}
                                        canFreezeBaseline={canUpdateProject}
                                    />
                                </div>
                            )}

                            {/* 5. Milestones & Risks Tab */}
                            {activeTab === "milestones_risks" && (
                                <div className="animate-in fade-in duration-150">
                                    <ProjectMilestonesAndRisksView
                                        projectId={id}
                                        project={project}
                                        phases={project.phases}
                                        onUpdated={loadProject}
                                        openCreateSignal={openMilestoneModalSignal}
                                    />
                                </div>
                            )}

                            {/* 6. Workload Tab */}
                            {activeTab === "workload" && (
                                <div className="animate-in fade-in duration-150">
                                    <ProjectWorkloadView projectId={id} />
                                </div>
                            )}

                            {/* 7. Documents Tab */}
                            {activeTab === "documents" && (
                                <div className="animate-in fade-in duration-150">
                                    <ProjectDocumentsView projectId={id} />
                                </div>
                            )}

                            {/* 8. Project Meetings History Tab (Teams Channel Meetings) */}
                            {activeTab === "meetings" && (
                                <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-sm space-y-4 animate-in fade-in duration-150">
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                        <div>
                                            <h3 className="text-sm font-bold text-[#17212F] flex items-center gap-2">
                                                <i className="fa-solid fa-video text-emerald-600"></i>
                                                <span>Project Sync &amp; Meeting History</span>
                                            </h3>
                                            <p className="text-xs text-[#5B6573] mt-0.5">
                                                Private meetings &amp; recaps scoped to this project&apos;s enrolled team members.
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => navigate(`/meetings?projectId=${id}`)}
                                                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                                            >
                                                Open in Meetings Studio
                                            </button>
                                            <button
                                                type="button"
                                                onClick={handleStartProjectMeeting}
                                                disabled={startingMeeting}
                                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                                            >
                                                <i className={`fa-solid ${startingMeeting ? "fa-circle-notch fa-spin" : "fa-bolt"}`}></i>
                                                <span>{startingMeeting ? "Starting..." : "Start Private Sync"}</span>
                                            </button>
                                        </div>
                                    </div>

                                    {projectMeetings.length === 0 ? (
                                        <div className="py-10 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50/50 space-y-2">
                                            <i className="fa-solid fa-video-slash text-2xl text-slate-400"></i>
                                            <p className="text-xs font-semibold text-slate-600">
                                                No meetings recorded for this project yet.
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
                                            {projectMeetings.map((m) => {
                                                const isLive = m.status === "live";
                                                const isEnded = m.status === "ended";
                                                const scheduleInfo = getMeetingScheduleInfo(m);
                                                return (
                                                    <div
                                                        key={m.id}
                                                        className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                                                    >
                                                        <div className="min-w-0 space-y-1">
                                                            <div className="flex flex-wrap items-center gap-2">
                                                                <span
                                                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                                                        isLive
                                                                            ? "bg-rose-50 text-rose-600 border border-rose-200"
                                                                            : isEnded
                                                                            ? "bg-slate-100 text-slate-600 border border-slate-200"
                                                                            : "org-accent-badge border"
                                                                    }`}
                                                                >
                                                                    {isLive ? "Live Now" : isEnded ? "Completed" : m.meeting_type === "instant" ? "Green Room" : "Scheduled"}
                                                                </span>
                                                                {Boolean(m.is_private) && (
                                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                                                        <i className="fa-solid fa-lock text-[9px]"></i>
                                                                        Private
                                                                    </span>
                                                                )}
                                                                <span className="font-mono text-[11px] text-slate-400">{m.room_code}</span>
                                                            </div>
                                                            <div className="text-sm font-bold text-slate-900 truncate">
                                                                {m.title}
                                                            </div>
                                                            <div className="text-[11px] text-slate-500">
                                                                Hosted by <span className="font-semibold text-slate-700">{m.host_name || "Host"}</span>
                                                                {scheduleInfo
                                                                    ? ` • ${scheduleInfo.dateLabel} • ${scheduleInfo.timeRangeLabel}${scheduleInfo.durationLabel ? ` (${scheduleInfo.durationLabel})` : ""}`
                                                                    : ""}
                                                            </div>
                                                        </div>

                                                        <div className="flex items-center gap-2 shrink-0">
                                                            {isEnded ? (
                                                                <ThemedButton
                                                                    variant="secondary"
                                                                    size="sm"
                                                                    onClick={() => navigate(`/meetings/history/${m.id}`)}
                                                                    className="px-3.5 font-bold hover:bg-slate-100"
                                                                >
                                                                    <i className="fa-solid fa-file-lines org-accent-text"></i>
                                                                    <span>View Recap</span>
                                                                </ThemedButton>
                                                            ) : activeRoomCode === m.room_code ? (
                                                                <ThemedButton
                                                                    variant="semantic"
                                                                    tone="emerald"
                                                                    size="sm"
                                                                    onClick={() => maximizeMeeting()}
                                                                    className="px-3.5 font-bold"
                                                                >
                                                                    <i className="fa-solid fa-expand"></i>
                                                                    <span>Resume Call</span>
                                                                </ThemedButton>
                                                            ) : (
                                                                <ThemedButton
                                                                    variant={isLive ? "semantic" : "primary"}
                                                                    tone="rose"
                                                                    size="sm"
                                                                    onClick={() => navigate(`/meetings/join/${m.room_code}`)}
                                                                    className="px-3.5 font-bold"
                                                                >
                                                                    <i className="fa-solid fa-arrow-right-to-bracket"></i>
                                                                    <span>{isLive ? "Join Live" : "Enter Room"}</span>
                                                                </ThemedButton>
                                                            )}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* 9. Executive Report Tab */}
                            {activeTab === "report" && (
                                <div className="animate-in fade-in duration-150">
                                    <ProjectReportView projectId={id} />
                                </div>
                            )}
                        </div>

                        {/* Task Create Drawer (pre-filled with project_id) */}
                        <TaskCreateDrawer
                            isOpen={createTaskDrawerOpen}
                            onClose={() => setCreateTaskDrawerOpen(false)}
                            onCreated={loadProject}
                            metadata={metadata}
                            defaultProjectId={Number(id)}
                            existingTasks={tasks}
                        />

                        {/* Task Detail Drawer */}
                        <TaskDetailDrawer
                            taskId={selectedTaskIdForDetail}
                            isOpen={Boolean(selectedTaskIdForDetail)}
                            onClose={handleCloseDetail}
                            onUpdated={loadProject}
                            allTasks={tasks}
                        />

                        {/* Email Team Modal */}
                        <ProjectEmailTeamModal
                            project={project}
                            isOpen={emailTeamModalOpen}
                            onClose={() => setEmailTeamModalOpen(false)}
                        />

                        {/* Edit Project Specifications Modal */}
                        <ProjectEditModal
                            isOpen={editModalOpen}
                            onClose={() => setEditModalOpen(false)}
                            project={project}
                            onUpdated={(updated) => {
                                setProject(prev => ({ ...prev, ...updated }));
                                loadProject();
                            }}
                        />

                        {/* Delete Project Confirmation Modal */}
                        <ProjectDeleteConfirmModal
                            isOpen={deleteModalOpen}
                            onClose={() => setDeleteModalOpen(false)}
                            project={project}
                            onDeleted={() => navigate("/projects")}
                        />
                    </>
                )}
            </ProjectStateWrapper>
        </div>
    );
}
