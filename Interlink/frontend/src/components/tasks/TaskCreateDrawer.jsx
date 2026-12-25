import React, { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";
import { usePermission } from "../../context/PermissionContext";
import { createTask, getTaskMetadata } from "../../api/taskApi";
import { getProjectMembers } from "../../api/projectApi";
import AssigneeMultiSelect from "./AssigneeMultiSelect";
import { getTaskStatusLabel } from "./TaskBadges";
import { ThemedButton } from "../ui/ThemedControls";

export default function TaskCreateDrawer({
    isOpen,
    onClose,
    onCreated,
    metadata = { projects: [], users: [], labels: [], statuses: [], priorities: [] },
    existingTasks = [],
    defaultProjectId = null,
    parentTask = null
}) {
    const { hasModule } = usePermission();
    const projectsEnabled = hasModule("projects");

    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [projectId, setProjectId] = useState("");
    const [priority, setPriority] = useState("medium");
    const [status, setStatus] = useState("todo");
    const [selectedAssignees, setSelectedAssignees] = useState([]);
    const [selectedWatchers, setSelectedWatchers] = useState([]);
    const [selectedLabels, setSelectedLabels] = useState([]);
    const [startDate, setStartDate] = useState("");
    const [dueDate, setDueDate] = useState("");
    const [estimatedHours, setEstimatedHours] = useState("");
    const [checklists, setChecklists] = useState([{ title: "", assigned_to: "" }]);
    const [blockedByIds, setBlockedByIds] = useState([]);

    const [submitting, setSubmitting] = useState(false);
    const [isDirty, setIsDirty] = useState(false);

    // Project-specific and standalone member state
    const [projectMembers, setProjectMembers] = useState([]);
    const [loadingProjectMembers, setLoadingProjectMembers] = useState(false);
    const [fetchedStandaloneUsers, setFetchedStandaloneUsers] = useState(null);

    // Load all active company users for standalone tasks (needed if parent metadata was project-scoped)
    useEffect(() => {
        if (!isOpen || projectId) return;
        if (!defaultProjectId && Array.isArray(metadata.users) && metadata.users.length > 0) return;

        let isMounted = true;
        getTaskMetadata()
            .then((res) => {
                if (isMounted && res.data?.success && res.data.data) {
                    const users = (res.data.data.users || []).map((u) => ({
                        ...u,
                        id: Number(u.id || u.user_id)
                    }));
                    setFetchedStandaloneUsers(users);
                }
            })
            .catch((err) => {
                console.error("Error loading standalone users for TaskCreateDrawer:", err);
            });

        return () => {
            isMounted = false;
        };
    }, [isOpen, projectId, defaultProjectId, metadata.users]);

    const standaloneUsers = useMemo(() => {
        if (Array.isArray(fetchedStandaloneUsers)) return fetchedStandaloneUsers;
        return (metadata.users || []).map((u) => ({
            ...u,
            id: Number(u.id || u.user_id)
        }));
    }, [fetchedStandaloneUsers, metadata.users]);

    // Filter assignees to only users enrolled in the selected project
    useEffect(() => {
        if (!projectsEnabled || !projectId) {
            setProjectMembers([]);
            return;
        }

        // Fast synchronous pre-population if metadata provides project_members mapping
        if (metadata.project_members && metadata.users) {
            const memberSet = new Set(
                metadata.project_members
                    .filter((pm) => Number(pm.project_id) === Number(projectId))
                    .map((pm) => Number(pm.user_id))
            );
            const syncMembers = metadata.users.filter((u) => memberSet.has(Number(u.id)));
            setProjectMembers(syncMembers);
        }

        let isMounted = true;
        setLoadingProjectMembers(true);
        getProjectMembers(projectId)
            .then((res) => {
                if (isMounted && res.data?.success) {
                    const members = (res.data.data || []).map((m) => ({
                        ...m,
                        id: Number(m.id || m.user_id)
                    }));
                    setProjectMembers(members);
                    const validIds = new Set(members.map((m) => m.id));
                    setSelectedAssignees((prev) => {
                        const validSelected = prev.filter((id) => validIds.has(Number(id)));
                        return validSelected.length !== prev.length ? validSelected : prev;
                    });
                }
            })
            .catch((err) => {
                console.error("Error loading project members for TaskCreateDrawer:", err);
            })
            .finally(() => {
                if (isMounted) setLoadingProjectMembers(false);
            });

        return () => {
            isMounted = false;
        };
    }, [projectId, metadata.project_members, metadata.users]);

    useEffect(() => {
        if (isOpen) {
            // Reset form on open only
            setTitle("");
            setDescription("");
            setProjectId(projectsEnabled ? (parentTask ? (parentTask.project_id || "") : (defaultProjectId || metadata.projects?.[0]?.id || "")) : "");
            setPriority("medium");
            setStatus("todo");
            setSelectedAssignees([]);
            setSelectedWatchers([]);
            setSelectedLabels([]);
            setStartDate("");
            setDueDate("");
            setEstimatedHours("");
            setChecklists([{ title: "", assigned_to: "" }]);
            setBlockedByIds([]);
            setIsDirty(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, defaultProjectId, parentTask?.id, parentTask?.project_id, projectsEnabled]);

    const dateError = useMemo(() => {
        if (!startDate || !dueDate) return "";
        return dueDate < startDate ? "Due date cannot be earlier than start date." : "";
    }, [startDate, dueDate]);

    const effectiveUsers = useMemo(() => {
        if (projectsEnabled && projectId) {
            return projectMembers.length > 0 ? projectMembers : standaloneUsers;
        }
        return standaloneUsers;
    }, [projectsEnabled, projectId, projectMembers, standaloneUsers]);

    const availableChecklistUsers = effectiveUsers;

    if (!isOpen) return null;

    const handleFieldChange = (setter, value) => {
        setter(value);
        setIsDirty(true);
    };

    const handleAddChecklist = () => {
        setChecklists([...checklists, { title: "", assigned_to: "" }]);
        setIsDirty(true);
    };

    const handleChecklistChange = (index, val) => {
        const next = [...checklists];
        next[index] = { ...next[index], title: val };
        setChecklists(next);
        setIsDirty(true);
    };

    const handleChecklistAssigneeChange = (index, userId) => {
        const next = [...checklists];
        next[index] = { ...next[index], assigned_to: userId };
        setChecklists(next);
        setIsDirty(true);
    };

    const handleRemoveChecklist = (index) => {
        setChecklists(checklists.filter((_, i) => i !== index));
        setIsDirty(true);
    };

    const handleToggleAssignee = (userId) => {
        if (selectedAssignees.includes(userId)) {
            setSelectedAssignees(selectedAssignees.filter(id => id !== userId));
        } else {
            setSelectedAssignees([...selectedAssignees, userId]);
        }
        setIsDirty(true);
    };

    const handleToggleLabel = (labelId) => {
        if (selectedLabels.includes(labelId)) {
            setSelectedLabels(selectedLabels.filter(id => id !== labelId));
        } else {
            setSelectedLabels([...selectedLabels, labelId]);
        }
        setIsDirty(true);
    };

    const handleToggleBlockedBy = (taskId) => {
        const numId = Number(taskId);
        if (blockedByIds.includes(numId)) {
            setBlockedByIds(blockedByIds.filter(id => id !== numId));
        } else {
            setBlockedByIds([...blockedByIds, numId]);
        }
        setIsDirty(true);
    };

    const handleClose = () => {
        if (isDirty) {
            if (window.confirm("You have unsaved changes. Are you sure you want to discard them?")) {
                onClose();
            }
        } else {
            onClose();
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!title.trim()) {
            toast.error("Please enter a task title.");
            return;
        }
        if (startDate && dueDate && dueDate < startDate) {
            toast.error("Due date cannot be earlier than start date.");
            return;
        }
        if (estimatedHours && parseFloat(estimatedHours) < 0) {
            toast.error("Estimated hours cannot be negative.");
            return;
        }

        try {
            setSubmitting(true);
            const payload = {
                title: title.trim(),
                description,
                project_id: projectsEnabled && projectId ? Number(projectId) : null,
                parent_task_id: parentTask?.id || null,
                priority,
                status,
                start_date: startDate ? `${startDate} 09:00:00` : null,
                due_date: dueDate ? `${dueDate} 18:00:00` : null,
                estimated_hours: estimatedHours ? parseFloat(estimatedHours) : 0,
                assignees: selectedAssignees,
                watchers: selectedWatchers,
                labels: selectedLabels,
                checklists: checklists
                    .filter(c => c.title.trim().length > 0)
                    .map(c => ({
                        title: c.title.trim(),
                        assigned_to: c.assigned_to ? Number(c.assigned_to) : null
                    })),
                blocked_by_ids: blockedByIds
            };

            const res = await createTask(payload);
            if (res.data?.success) {
                toast.success(`Task created: ${res.data.data?.task_code || "Success"}`);
                setIsDirty(false);
                if (onCreated) onCreated();
                onClose();
            } else {
                toast.error(res.data?.message || "Failed to create task");
            }
        } catch (err) {
            console.error("Create task error:", err);
            toast.error(err.response?.data?.message || "Error creating task");
        } finally {
            setSubmitting(false);
        }
    };

    return createPortal(
        <div className="fixed inset-0 z-[70] overflow-hidden flex justify-end bg-slate-900/40 backdrop-blur-xs transition-opacity" data-testid="TASK-03-drawer">
            <div className="w-full max-w-2xl bg-white h-full shadow-2xl flex flex-col transform transition-transform duration-300 border-l border-slate-200">
                {/* Header */}
                <div
                    className="px-6 py-4 border-b border-slate-200 flex items-center justify-between"
                    style={{
                        backgroundColor: "var(--org-rail-accent, #17365D)",
                        color: "var(--org-rail-accent-text, #FFFFFF)",
                    }}
                >
                    <div className="flex items-center gap-2.5">
                        <span className="w-7 h-7 rounded-lg bg-blue-500/20 text-blue-300 flex items-center justify-center text-sm">
                            <i className="fa-solid fa-plus"></i>
                        </span>
                        <div>
                            <h2 className="text-base font-bold text-white leading-tight">
                                {parentTask ? "Create Sub-Task" : "Create Task"}
                            </h2>
                            <p className="text-xs text-slate-300">
                                {parentTask
                                    ? `Under #${parentTask.task_code} • Independent Assignees & Schedule`
                                    : "Screen ID: TASK-03 • Enterprise Workspace"}
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={handleClose}
                        className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                        title="Close drawer"
                    >
                        <i className="fa-solid fa-xmark text-lg"></i>
                    </button>
                </div>

                {/* Form Content */}
                <form id="create-task-form" onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5 bg-[#F6F8FB]">
                    {parentTask && (
                        <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5 flex items-center gap-2.5 text-xs text-[#17365D]">
                            <i className="fa-solid fa-code-branch text-[#2878C7]"></i>
                            <span>
                                Creating sub-task inside{" "}
                                <strong className="font-mono">#{parentTask.task_code}</strong>{" "}
                                <span className="font-semibold">{parentTask.title}</span>. Assignees are independent of the parent task.
                            </span>
                        </div>
                    )}
                    {/* Title */}
                    <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1.5">
                        <label className="block text-xs font-bold text-[#17212F] uppercase tracking-wider">
                            Task Title <span className="text-red-500">*</span>
                        </label>
                        <input
                            type="text"
                            required
                            placeholder="e.g. Implement Real-Time Gantt Dependency Cascade"
                            value={title}
                            onChange={(e) => handleFieldChange(setTitle, e.target.value)}
                            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-hidden focus:border-[#2878C7] focus:ring-1 focus:ring-[#2878C7] transition-all bg-white font-medium"
                        />
                    </div>

                    {/* Description */}
                    <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1.5">
                        <label className="block text-xs font-bold text-[#17212F] uppercase tracking-wider">
                            Description & Specifications
                        </label>
                        <textarea
                            rows={4}
                            placeholder="Detailed technical context, acceptance criteria, or execution notes..."
                            value={description}
                            onChange={(e) => handleFieldChange(setDescription, e.target.value)}
                            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-hidden focus:border-[#2878C7] focus:ring-1 focus:ring-[#2878C7] transition-all bg-white"
                        ></textarea>
                    </div>

                    {/* Metadata Grid */}
                    <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Project (only when projects module is enabled) */}
                        {projectsEnabled && (
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] uppercase tracking-wider mb-1">
                                    Project
                                </label>
                                <select
                                    value={projectId}
                                    onChange={(e) => handleFieldChange(setProjectId, e.target.value)}
                                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-hidden focus:border-[#2878C7] bg-white cursor-pointer"
                                >
                                    <option value="">No Project (Standalone)</option>
                                    {metadata.projects?.map((p) => (
                                        <option key={p.id} value={p.id}>{p.code}: {p.name}</option>
                                    ))}
                                </select>
                            </div>
                        )}

                        {/* Priority */}
                        <div>
                            <label className="block text-xs font-bold text-[#17212F] uppercase tracking-wider mb-1">
                                Priority Level
                            </label>
                            <select
                                value={priority}
                                onChange={(e) => handleFieldChange(setPriority, e.target.value)}
                                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-hidden focus:border-[#2878C7] bg-white cursor-pointer"
                            >
                                <option value="low">Low</option>
                                <option value="medium">Medium</option>
                                <option value="high">High</option>
                                <option value="urgent">Urgent</option>
                            </select>
                        </div>

                        {/* Start Date */}
                        <div>
                            <label className="block text-xs font-bold text-[#17212F] uppercase tracking-wider mb-1">
                                Start Date
                            </label>
                            <input
                                type="date"
                                value={startDate}
                                onChange={(e) => handleFieldChange(setStartDate, e.target.value)}
                                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-hidden focus:border-[#2878C7] bg-white"
                            />
                        </div>

                        {/* Due Date */}
                        <div>
                            <label className="block text-xs font-bold text-[#17212F] uppercase tracking-wider mb-1">
                                Due Date
                            </label>
                            <input
                                type="date"
                                min={startDate || undefined}
                                value={dueDate}
                                onChange={(e) => handleFieldChange(setDueDate, e.target.value)}
                                className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-hidden bg-white ${
                                    dateError
                                        ? "border-rose-500 bg-rose-50/40 text-rose-700 focus:border-rose-500"
                                        : "border-slate-200 focus:border-[#2878C7]"
                                }`}
                            />
                            {dateError && (
                                <p className="text-[11px] font-bold text-rose-600 mt-1 flex items-center gap-1">
                                    <i className="fa-solid fa-circle-exclamation"></i>
                                    <span>{dateError}</span>
                                </p>
                            )}
                        </div>

                        {/* Estimated Hours */}
                        <div>
                            <label className="block text-xs font-bold text-[#17212F] uppercase tracking-wider mb-1">
                                Estimated Hours
                            </label>
                            <input
                                type="number"
                                step="0.5"
                                min="0"
                                placeholder="e.g. 16.0"
                                value={estimatedHours}
                                onChange={(e) => handleFieldChange(setEstimatedHours, e.target.value)}
                                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-hidden focus:border-[#2878C7] bg-white"
                            />
                        </div>

                        {/* Status */}
                        <div>
                            <label className="block text-xs font-bold text-[#17212F] uppercase tracking-wider mb-1">
                                Initial Status
                            </label>
                            <select
                                value={status}
                                onChange={(e) => handleFieldChange(setStatus, e.target.value)}
                                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-hidden focus:border-[#2878C7] bg-white cursor-pointer"
                            >
                                <option value="todo">To Do</option>
                                <option value="in_progress">In Progress</option>
                                <option value="backlog">Backlog</option>
                            </select>
                        </div>
                    </div>

                    {/* Assignees Selector */}
                    <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1.5">
                        <AssigneeMultiSelect
                            label="Assigned Members"
                            placeholder={
                                projectsEnabled && projectId
                                    ? (loadingProjectMembers ? "Loading project members..." : "Select members from this project...")
                                    : "Select team members..."
                            }
                            users={effectiveUsers}
                            selectedUserIds={selectedAssignees}
                            onChange={(ids) => {
                                setIsDirty(true);
                                setSelectedAssignees(ids);
                            }}
                            companies={metadata.companies}
                            departments={metadata.departments}
                        />
                        <p className="text-[11px] text-slate-400">
                            {projectsEnabled && projectId
                                ? "Only members enrolled in the selected project can be assigned to this task."
                                : "Standalone task: any active company member can be assigned."}
                        </p>
                    </div>

                    {/* Universal Labels */}
                    <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-2">
                        <label className="block text-xs font-bold text-[#17212F] uppercase tracking-wider">
                            Universal Labels
                        </label>
                        <div className="flex flex-wrap gap-2">
                            {metadata.labels?.map((lbl) => {
                                const isSelected = selectedLabels.includes(lbl.id);
                                return (
                                    <button
                                        type="button"
                                        key={lbl.id}
                                        onClick={() => handleToggleLabel(lbl.id)}
                                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border transition-all cursor-pointer ${
                                            isSelected
                                                ? "border-[#2878C7] bg-blue-50 text-[#2878C7] font-semibold ring-1 ring-[#2878C7]"
                                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                                        }`}
                                    >
                                        <span>#{lbl.name}</span>
                                        {isSelected && <i className="fa-solid fa-check text-[10px]"></i>}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Dependencies (Blocked By / Predecessor) */}
                    <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-2.5">
                        <div className="flex items-center justify-between">
                            <label className="block text-xs font-bold text-[#17212F] uppercase tracking-wider">
                                Task Dependencies & Blockers
                            </label>
                            <span className="text-[11px] text-[#5B6573]">Finish-to-Start (FS)</span>
                        </div>
                        <p className="text-xs text-[#5B6573]">
                            Select any prerequisite tasks that must be completed before this task can be completed:
                        </p>
                        <div className="max-h-36 overflow-y-auto space-y-1.5 border border-slate-200 rounded-lg p-2 bg-slate-50/50">
                            {existingTasks.length === 0 ? (
                                <p className="text-xs text-slate-400 italic">No existing tasks available to link as blockers.</p>
                            ) : (
                                existingTasks.map((t) => {
                                    const isBlocked = blockedByIds.includes(t.id);
                                    return (
                                        <label
                                            key={t.id}
                                            className={`flex items-center justify-between p-2 rounded-md text-xs cursor-pointer border transition-colors ${
                                                isBlocked ? "bg-red-50 border-red-200 text-[#17212F]" : "bg-white border-slate-200 hover:bg-slate-50"
                                            }`}
                                        >
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="checkbox"
                                                    checked={isBlocked}
                                                    onChange={() => handleToggleBlockedBy(t.id)}
                                                    className="rounded border-slate-300 text-[#EF4444] focus:ring-red-400"
                                                />
                                                <span className="font-bold text-[#17365D]">#{t.task_code}</span>
                                                <span className="truncate max-w-[280px]">{t.title}</span>
                                            </div>
                                            <span className="text-[10px] font-semibold text-slate-500">
                                                {getTaskStatusLabel(t.status)}
                                            </span>
                                        </label>
                                    );
                                })
                            )}
                        </div>
                    </div>

                    {/* Checklists / Subtasks */}
                    <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-2.5">
                        <div className="flex items-center justify-between">
                            <label className="block text-xs font-bold text-[#17212F] uppercase tracking-wider">
                                Checklists / Action Items
                            </label>
                            <ThemedButton
                                variant="link"
                                onClick={handleAddChecklist}
                                className="text-xs"
                            >
                                <i className="fa-solid fa-plus text-[10px]"></i>
                                <span>Add Item</span>
                            </ThemedButton>
                        </div>
                        <div className="space-y-2">
                            {checklists.map((c, idx) => (
                                <div key={idx} className="flex items-center gap-2">
                                    <span className="text-xs text-slate-400 font-mono w-4">{idx + 1}.</span>
                                    <input
                                        type="text"
                                        placeholder={`Checklist item ${idx + 1}...`}
                                        value={c.title}
                                        onChange={(e) => handleChecklistChange(idx, e.target.value)}
                                        className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-hidden focus:border-[#2878C7]"
                                    />
                                    <select
                                        value={c.assigned_to || ""}
                                        onChange={(e) => handleChecklistAssigneeChange(idx, e.target.value)}
                                        className="w-36 px-2 py-1.5 text-xs border border-slate-200 rounded-md bg-white text-slate-700 focus:outline-hidden focus:border-[#2878C7]"
                                        title="Assign checklist item"
                                    >
                                        <option value="">Unassigned</option>
                                        {availableChecklistUsers.map((u) => (
                                            <option key={u.id} value={u.id}>
                                                {u.name}
                                            </option>
                                        ))}
                                    </select>
                                    {checklists.length > 1 && (
                                        <button
                                            type="button"
                                            onClick={() => handleRemoveChecklist(idx)}
                                            className="text-slate-400 hover:text-red-500 p-1 cursor-pointer"
                                        >
                                            <i className="fa-solid fa-trash text-xs"></i>
                                        </button>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>
                </form>

                {/* Sticky Footer */}
                <div className="px-6 py-4 border-t border-slate-200 bg-white flex items-center justify-between shrink-0 shadow-lg">
                    <ThemedButton
                        variant="secondary"
                        size="md"
                        onClick={handleClose}
                        className="rounded-lg text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border-transparent"
                    >
                        Cancel
                    </ThemedButton>
                    <div className="flex items-center gap-3">
                        <ThemedButton
                            type="submit"
                            form="create-task-form"
                            variant="primary"
                            size="md"
                            loading={submitting}
                            className="px-5 text-sm rounded-lg shadow-sm"
                        >
                            {submitting ? (
                                <>
                                    <i className="fa-solid fa-spinner fa-spin"></i>
                                    <span>Creating...</span>
                                </>
                            ) : (
                                <>
                                    <i className="fa-solid fa-check"></i>
                                    <span>Create Task</span>
                                </>
                            )}
                        </ThemedButton>
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
}
