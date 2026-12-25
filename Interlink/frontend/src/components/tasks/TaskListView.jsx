import React, { useState, useMemo, useRef, useEffect } from "react";
import DataTable from "../DataTable";
import { ThemedButton } from "../ui/ThemedControls";
import {
    TaskStatusBadge,
    TaskPriorityBadge,
    BlockedWorkBadge,
    AssigneeAvatarGroup,
    TaskLabelChip,
    TASK_STATUS_OPTIONS
} from "./TaskBadges";

export default function TaskListView({
    tasks = [],
    selectedTaskIds = [],
    onToggleSelectTask,
    onSelectAll,
    onOpenDetail,
    onBulkAction,
    onOpenCreate = null,
    title = null,
    projectsEnabled = true,
    canUpdate = true,
    canDelete = true
}) {
    // "View By" state (renamed from group by, icon removed)
    const [viewBy, setViewBy] = useState("none"); // 'none' | 'status' | 'priority' | 'project'
    const [viewByOpen, setViewByOpen] = useState(false);
    const viewByRef = useRef(null);

    // Bulk state
    const [bulkStatus, setBulkStatus] = useState("");
    const [bulkPriority, setBulkPriority] = useState("");

    const allSelected = tasks.length > 0 && selectedTaskIds.length === tasks.length;

    // Close "View By" dropdown when clicking outside
    useEffect(() => {
        const handleClickOutside = (event) => {
            if (viewByRef.current && !viewByRef.current.contains(event.target)) {
                setViewByOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    // Process tasks based on "View By" option (in default view, place subtasks right after their parent)
    const processedTasks = useMemo(() => {
        if (viewBy === "none") {
            const childrenByParent = new Map();
            const taskIdSet = new Set(tasks.map((t) => Number(t.id)));
            for (const t of tasks) {
                if (t.parent_task_id && taskIdSet.has(Number(t.parent_task_id))) {
                    const pid = Number(t.parent_task_id);
                    if (!childrenByParent.has(pid)) childrenByParent.set(pid, []);
                    childrenByParent.get(pid).push(t);
                }
            }
            const ordered = [];
            const appendWithChildren = (taskItem) => {
                ordered.push(taskItem);
                const kids = childrenByParent.get(Number(taskItem.id));
                if (kids) {
                    for (const kid of kids) {
                        appendWithChildren(kid);
                    }
                }
            };
            for (const t of tasks) {
                if (!t.parent_task_id || !taskIdSet.has(Number(t.parent_task_id))) {
                    appendWithChildren(t);
                }
            }
            return ordered;
        }
        const copy = [...tasks];
        if (viewBy === "status") {
            const statusOrder = { backlog: 0, todo: 1, in_progress: 2, in_review: 3, done: 4, blocked: 5, cancelled: 6 };
            copy.sort((a, b) => (statusOrder[a.status] ?? 99) - (statusOrder[b.status] ?? 99));
        } else if (viewBy === "priority") {
            const priorityOrder = { urgent: 0, high: 1, medium: 2, low: 3 };
            copy.sort((a, b) => (priorityOrder[a.priority] ?? 99) - (priorityOrder[b.priority] ?? 99));
        } else if (viewBy === "project") {
            copy.sort((a, b) => (a.project_code || "").localeCompare(b.project_code || ""));
        }
        return copy;
    }, [tasks, viewBy]);

    const canBulkEdit = canUpdate || canDelete;

    // DataTable columns definition
    const columns = useMemo(() => {
        const cols = [];
        if (canBulkEdit) {
            cols.push({
                key: "select",
                label: (
                    <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={onSelectAll}
                        className="rounded border-white/20 text-[#2878C7] focus:ring-0 cursor-pointer"
                        title="Select All"
                    />
                ),
                sortable: false,
                minWidth: "45px",
                render: (row) => (
                    <input
                        type="checkbox"
                        checked={selectedTaskIds.includes(row.id)}
                        onChange={(e) => {
                            e.stopPropagation();
                            onToggleSelectTask(row.id);
                        }}
                        className="rounded border-slate-300 text-[#2878C7] focus:ring-[#2878C7] cursor-pointer"
                    />
                )
            });
        }
        cols.push(
        {
            key: "task_code",
            label: "ID",
            minWidth: "120px",
            render: (row) => (
                <span className={`font-mono font-bold text-xs whitespace-nowrap ${row.parent_task_id ? "text-[#2878C7] pl-3" : "text-[#17365D]"}`}>
                    {row.parent_task_id ? "↳ " : ""}#{row.task_code}
                </span>
            )
        },
        {
            key: "title",
            label: "Title & Blockers",
            minWidth: "240px",
                render: (row) => {
                const isOverdue = Boolean(row.due_date) && new Date(row.due_date) < new Date() && row.status !== "done" && row.status !== "cancelled";
                return (
                    <div
                        className="flex flex-col gap-1 py-1 cursor-pointer group"
                        onClick={() => onOpenDetail(row.id)}
                    >
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-xs text-[#17212F] group-hover:text-[#2878C7] transition-colors line-clamp-1">
                                {row.title}
                            </span>
                            {row.parent_task_code && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-50 text-[#2878C7] border border-blue-200 text-[10px] font-semibold">
                                    <i className="fa-solid fa-code-branch text-[9px]"></i>
                                    Sub of #{row.parent_task_code}
                                </span>
                            )}
                            {isOverdue && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 text-[10px] font-bold">
                                    <i className="fa-solid fa-clock text-[9px]"></i>
                                    Overdue
                                </span>
                            )}
                            {row.is_blocked && (
                                <BlockedWorkBadge blockers={row.active_blockers} />
                            )}
                        </div>
                    <div className="flex items-center gap-2 text-[11px] text-slate-400">
                        {Number(row.subtasks_count) > 0 && (
                            <span className="inline-flex items-center gap-1 text-indigo-600 font-medium" title="Sub-tasks">
                                <i className="fa-solid fa-diagram-project text-[10px]"></i>
                                {row.completed_subtasks_count || 0}/{row.subtasks_count} sub
                            </span>
                        )}
                        {row.checklist_total > 0 && (
                            <span className="inline-flex items-center gap-1">
                                <i className="fa-regular fa-square-check"></i>
                                {row.checklist_completed}/{row.checklist_total}
                            </span>
                        )}
                        {row.comment_count > 0 && (
                            <span className="inline-flex items-center gap-1">
                                <i className="fa-regular fa-comment"></i>
                                {row.comment_count}
                            </span>
                        )}
                        {row.labels?.map((l) => (
                            <TaskLabelChip key={l.id} name={l.name} color={l.color} />
                        ))}
                    </div>
                </div>
                );
            }
        });

        if (projectsEnabled) {
            cols.push({
                key: "project_code",
                label: "Project",
                minWidth: "110px",
                render: (row) => (
                    <div className="flex flex-col">
                        <span className="text-[#17365D] font-mono font-bold text-xs">
                            {row.project_code || "—"}
                        </span>
                        {row.project_name && (
                            <span className="text-[10px] text-slate-400 truncate max-w-[120px]" title={row.project_name}>
                                {row.project_name}
                            </span>
                        )}
                    </div>
                )
            });
        }

        cols.push(
        {
            key: "status",
            label: "Status",
            minWidth: "110px",
            render: (row) => <TaskStatusBadge status={row.status} />
        },
        {
            key: "priority",
            label: "Priority",
            minWidth: "100px",
            render: (row) => <TaskPriorityBadge priority={row.priority} />
        },
        {
            key: "assignees",
            label: "Assignees",
            sortable: false,
            minWidth: "100px",
            render: (row) => <AssigneeAvatarGroup assignees={row.assignees} max={3} />
        },
        {
            key: "due_date",
            label: "Due Date",
            minWidth: "125px",
            render: (row) => {
                const isOverdue = Boolean(row.due_date) && new Date(row.due_date) < new Date() && row.status !== "done" && row.status !== "cancelled";
                if (!row.due_date) {
                    return <span className="text-xs text-slate-400">—</span>;
                }
                if (isOverdue) {
                    return (
                        <span
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-red-50 text-red-700 border border-red-200 text-xs font-bold"
                            title="Task is overdue"
                        >
                            <i className="fa-solid fa-triangle-exclamation text-[10px]"></i>
                            <span>{new Date(row.due_date).toLocaleDateString()}</span>
                        </span>
                    );
                }
                return (
                    <span className="text-xs text-slate-600">
                        {new Date(row.due_date).toLocaleDateString()}
                    </span>
                );
            }
        },
        {
            key: "actual_hours",
            label: "Logged / Est",
            minWidth: "105px",
            render: (row) => (
                <span className="font-mono text-xs">
                    <strong className="text-[#10B981]">{row.actual_hours || 0}h</strong>
                    <span className="text-slate-400"> / {row.estimated_hours || 0}h</span>
                </span>
            )
        },
        {
            key: "actions",
            label: "Action",
            sortable: false,
            minWidth: "75px",
            render: (row) => (
                <button
                    onClick={() => onOpenDetail(row.id)}
                    className="px-2.5 py-1 text-xs font-semibold text-[#17365D] bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                >
                    View
                </button>
            )
        });
        return cols;
    }, [allSelected, selectedTaskIds, onSelectAll, onToggleSelectTask, onOpenDetail, canBulkEdit, projectsEnabled]);

    // Custom Title: Aligned with Org Master accent theme
    const customTitle = (
        <span className="inline-flex items-center gap-2.5 select-none">
            <span
                className="w-8 h-8 rounded-md inline-flex items-center justify-center text-[16px] shadow-2xs shrink-0"
                style={{
                    backgroundColor: "var(--org-rail-accent, #17365D)",
                    color: "var(--org-rail-accent-text, #FFFFFF)",
                }}
            >
                <i className="fa-solid fa-list-check"></i>
            </span>
            <span
                className="text-2xl font-bold tracking-tight"
                style={{ color: "var(--org-rail-accent, #17365D)" }}
            >
                {title || "Task Management"}
            </span>
        </span>
    );

    // Renamed "View By" button without icon, placed under toggleActions
    const viewByDropdown = (
        <div className="relative" ref={viewByRef}>
            <ThemedButton
                variant={viewBy !== "none" || viewByOpen ? "soft" : "secondary"}
                tone="accent"
                onClick={() => setViewByOpen(!viewByOpen)}
                className="h-10 px-3 rounded-lg text-sm font-medium shadow-2xs"
            >
                <span>View By{viewBy !== "none" ? `: ${viewBy.charAt(0).toUpperCase() + viewBy.slice(1)}` : ""}</span>
                <svg className="w-3.5 h-3.5 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                </svg>
            </ThemedButton>

            {/* View By Popover Menu */}
            {viewByOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-44 bg-white border border-slate-200 rounded-xl shadow-xl z-50 py-1.5 animate-in fade-in duration-150">
                    <div className="px-3 py-1.5 text-[11px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100">
                        View By
                    </div>
                    {[
                        { key: "none", label: "None (Default)" },
                        { key: "status", label: "Status" },
                        { key: "priority", label: "Priority" },
                        ...(projectsEnabled ? [{ key: "project", label: "Project" }] : [])
                    ].map((item) => (
                        <button
                            key={item.key}
                            type="button"
                            onClick={() => {
                                setViewBy(item.key);
                                setViewByOpen(false);
                            }}
                            className={`w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-left hover:bg-slate-50 cursor-pointer ${
                                viewBy === item.key ? "org-accent-text font-bold" : "text-slate-700"
                            }`}
                        >
                            <span>{item.label}</span>
                            {viewBy === item.key && (
                                <i className="fa-solid fa-check text-xs org-accent-text"></i>
                            )}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );

    // Far right '+' button only (hidden if user cannot create tasks)
    const createButton = onOpenCreate ? (
        <ThemedButton
            variant="primary"
            onClick={onOpenCreate}
            className="h-10 w-10 p-0 rounded-lg text-lg shadow-sm shrink-0"
            title="Create New Task"
        >
            <i className="fa-solid fa-plus"></i>
        </ThemedButton>
    ) : null;

    return (
        <div className="relative flex flex-col w-full" data-testid="TASK-02-list">
            <DataTable
                tableId="tasks_management_table"
                title={customTitle}
                data={processedTasks}
                columns={columns}
                searchPlaceholder="Search title or ID..."
                toggleActions={viewByDropdown}
                actionButton={createButton}
            />

            {/* Sticky Bulk Edit Bar when tasks are checked */}
            {canBulkEdit && selectedTaskIds.length > 0 && (
                <div className="sticky bottom-4 self-center mt-4 z-20 max-w-full bg-[#17365D] text-white px-4 py-2.5 rounded-xl shadow-2xl border border-white/10 flex flex-wrap items-center justify-center gap-3 animate-in fade-in duration-200">
                    <span className="text-xs font-bold text-sky-300">
                        {selectedTaskIds.length} Task{selectedTaskIds.length > 1 ? "s" : ""} Selected
                    </span>

                    <div className="h-4 w-px bg-white/20 hidden sm:block"></div>

                    {canUpdate && (
                        <>
                            {/* Bulk Status */}
                            <div className="flex items-center gap-1.5">
                                <select
                                    value={bulkStatus}
                                    onChange={(e) => setBulkStatus(e.target.value)}
                                    className="bg-white/10 text-white text-xs px-2 py-1 rounded border border-white/20 focus:outline-hidden cursor-pointer"
                                >
                                    <option value="" className="text-slate-900">Change Status...</option>
                                    {TASK_STATUS_OPTIONS.map((opt) => (
                                        <option key={opt.value} value={opt.value} className="text-slate-900">
                                            {opt.label}
                                        </option>
                                    ))}
                                </select>
                                {bulkStatus && (
                                    <ThemedButton
                                        variant="primary"
                                        size="xs"
                                        onClick={() => {
                                            onBulkAction("status", bulkStatus);
                                            setBulkStatus("");
                                        }}
                                        className="px-2 rounded"
                                    >
                                        Apply
                                    </ThemedButton>
                                )}
                            </div>

                            {/* Bulk Priority */}
                            <div className="flex items-center gap-1.5">
                                <select
                                    value={bulkPriority}
                                    onChange={(e) => setBulkPriority(e.target.value)}
                                    className="bg-white/10 text-white text-xs px-2 py-1 rounded border border-white/20 focus:outline-hidden cursor-pointer"
                                >
                                    <option value="" className="text-slate-900">Change Priority...</option>
                                    <option value="low" className="text-slate-900">Low</option>
                                    <option value="medium" className="text-slate-900">Medium</option>
                                    <option value="high" className="text-slate-900">High</option>
                                    <option value="urgent" className="text-slate-900">Urgent</option>
                                </select>
                                {bulkPriority && (
                                    <ThemedButton
                                        variant="primary"
                                        size="xs"
                                        onClick={() => {
                                            onBulkAction("priority", bulkPriority);
                                            setBulkPriority("");
                                        }}
                                        className="px-2 rounded"
                                    >
                                        Apply
                                    </ThemedButton>
                                )}
                            </div>
                        </>
                    )}

                    {/* Bulk Delete */}
                    {canDelete && (
                        <button
                            onClick={() => {
                                if (window.confirm(`Delete ${selectedTaskIds.length} tasks?`)) {
                                    onBulkAction("delete", true);
                                }
                            }}
                            className="px-2.5 py-1 bg-red-600/80 hover:bg-red-600 text-white rounded text-xs font-semibold cursor-pointer"
                        >
                            <i className="fa-solid fa-trash-can mr-1"></i>
                            Delete
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
