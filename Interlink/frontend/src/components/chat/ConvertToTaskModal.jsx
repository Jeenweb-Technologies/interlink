import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";
import { getAvailableUsersForChat } from "../../api/chatApi";
import { getProjects } from "../../api/projectApi";
import { createTask } from "../../api/taskApi";

/**
 * Shared modal to convert any chat message into a tracked Task.
 * Used by both ChatPage and FloatingChatBox.
 */
export default function ConvertToTaskModal({
    message,
    conversation,
    projects: providedProjects = null,
    availableUsers: providedUsers = null,
    onClose
}) {
    const rawText = (
        message?.announcement_title ||
        message?.message_text ||
        message?.file_name ||
        ""
    ).trim();
    const defaultTitle =
        rawText.length > 80
            ? `${rawText.slice(0, 77)}...`
            : rawText || "Follow up from Chat";
    const convLabel =
        conversation?.title || conversation?.other_user_name || "Chat";

    const [title, setTitle] = useState(defaultTitle);
    const [description, setDescription] = useState(
        `Created from ${convLabel} (${message?.sender_name || "Colleague"}):\n\n${
            message?.message_text || message?.file_name || ""
        }`
    );
    const [priority, setPriority] = useState("medium");
    const [projectId, setProjectId] = useState(
        conversation?.project_id ? String(conversation.project_id) : ""
    );
    const [assigneeId, setAssigneeId] = useState(
        message?.sender_id ? String(message.sender_id) : ""
    );
    const [submitting, setSubmitting] = useState(false);

    const [fetchedProjects, setFetchedProjects] = useState([]);
    const [fetchedUsers, setFetchedUsers] = useState([]);

    useEffect(() => {
        if (!message) return;
        let active = true;

        if (!providedProjects || providedProjects.length === 0) {
            getProjects()
                .then((res) => {
                    if (
                        active &&
                        res?.data?.success &&
                        Array.isArray(res.data.projects)
                    ) {
                        setFetchedProjects(res.data.projects);
                    }
                })
                .catch(() => {});
        }

        if (!providedUsers || providedUsers.length === 0) {
            getAvailableUsersForChat()
                .then((res) => {
                    if (
                        active &&
                        res?.data?.success &&
                        Array.isArray(res.data.users)
                    ) {
                        setFetchedUsers(res.data.users);
                    }
                })
                .catch(() => {});
        }

        return () => {
            active = false;
        };
    }, [message, providedProjects, providedUsers]);

    useEffect(() => {
        if (!message || !onClose) return;
        const handleEsc = (e) => {
            if (e.key === "Escape") onClose();
        };
        window.addEventListener("keydown", handleEsc);
        return () => window.removeEventListener("keydown", handleEsc);
    }, [message, onClose]);

    if (!message) return null;

    const projects =
        providedProjects && providedProjects.length > 0
            ? providedProjects
            : fetchedProjects;
    const users =
        providedUsers && providedUsers.length > 0 ? providedUsers : fetchedUsers;

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!title.trim()) {
            toast.error("Task title is required");
            return;
        }
        try {
            setSubmitting(true);
            const payload = {
                title: title.trim(),
                description: description.trim(),
                priority: priority || "medium",
                status: "todo",
                project_id: projectId ? parseInt(projectId, 10) : null,
                assignees: assigneeId ? [parseInt(assigneeId, 10)] : []
            };
            const res = await createTask(payload);
            if (
                res.data?.success ||
                res.status === 200 ||
                res.status === 201
            ) {
                toast.success("Task created from chat message!");
                onClose?.();
            } else {
                toast.error("Could not create task");
                setSubmitting(false);
            }
        } catch (err) {
            toast.error(
                err.response?.data?.message || "Failed to create task"
            );
            setSubmitting(false);
        }
    };

    const modalContent = (
        <div
            role="dialog"
            aria-modal="true"
            data-floating-chat-dock="true"
            onClick={onClose}
            className="fixed inset-0 z-[80] bg-slate-900/50 backdrop-blur-xs flex justify-center p-3 sm:p-4 overflow-y-auto"
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="bg-white rounded-3xl shadow-2xl w-full max-w-md max-h-[calc(100vh-2rem)] flex flex-col border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 my-auto"
            >
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50 shrink-0">
                    <h3 className="font-extrabold text-[#17365D] flex items-center gap-2 text-sm">
                        <i className="fa-solid fa-list-check text-emerald-600"></i>
                        <span>Convert Message to Task</span>
                    </h3>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                        <i className="fa-solid fa-xmark"></i>
                    </button>
                </div>

                <form
                    onSubmit={handleSubmit}
                    className="flex flex-col flex-1 min-h-0"
                >
                    <div className="p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
                        <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">
                                Task Title *
                            </label>
                            <input
                                type="text"
                                required
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-[#2878C7] focus:outline-none"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">
                                Description
                            </label>
                            <textarea
                                rows="3"
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-[#2878C7] focus:outline-none resize-none"
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">
                                    Priority
                                </label>
                                <select
                                    value={priority}
                                    onChange={(e) =>
                                        setPriority(e.target.value)
                                    }
                                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white focus:ring-2 focus:ring-[#2878C7] focus:outline-none"
                                >
                                    <option value="low">Low</option>
                                    <option value="medium">Medium</option>
                                    <option value="high">High</option>
                                    <option value="urgent">Urgent</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">
                                    Project
                                </label>
                                <select
                                    value={projectId}
                                    onChange={(e) =>
                                        setProjectId(e.target.value)
                                    }
                                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white focus:ring-2 focus:ring-[#2878C7] focus:outline-none"
                                >
                                    <option value="">Standalone Task</option>
                                    {projects.map((p) => (
                                        <option key={p.id} value={p.id}>
                                            {p.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">
                                Assignee
                            </label>
                            <select
                                value={assigneeId}
                                onChange={(e) => setAssigneeId(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white focus:ring-2 focus:ring-[#2878C7] focus:outline-none"
                            >
                                <option value="">Unassigned</option>
                                {assigneeId &&
                                    !users.some(
                                        (u) =>
                                            String(u.id) === String(assigneeId)
                                    ) && (
                                        <option value={assigneeId}>
                                            {message.sender_name || "Colleague"}
                                        </option>
                                    )}
                                {users.map((u) => (
                                    <option key={u.id} value={u.id}>
                                        {u.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>

                    <div className="px-6 py-3.5 flex justify-end gap-2 border-t border-slate-100 bg-white shrink-0">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={submitting}
                            className="px-5 py-2 rounded-xl bg-[#0056cf] text-white text-xs font-bold shadow-md hover:bg-blue-700 cursor-pointer disabled:opacity-50"
                        >
                            {submitting ? "Creating..." : "Create Task"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );

    return createPortal(modalContent, document.body);
}
