import React, { useState, useEffect, useMemo } from "react";
import toast from "react-hot-toast";
import { getCalendarShares, addCalendarShare, removeCalendarShare } from "../../api/calendarApi";
import { getTaskMetadata } from "../../api/taskApi";
import ParticipantMultiSelect from "./ParticipantMultiSelect";
import { ThemedButton } from "../ui/ThemedControls";

const PERMISSION_LABELS = {
    free_busy_only: "Free/Busy Only",
    view_details: "View Details",
    edit: "Can Edit",
    admin: "Full Admin"
};

export default function CalendarShareModal({
    isOpen,
    onClose,
    calendar = null,
    users = [],
    companies = [],
    departments = []
}) {
    const [shares, setShares] = useState([]);
    const [loading, setLoading] = useState(true);
    const [shareTargetType, setShareTargetType] = useState("user"); // 'user' | 'department'
    const [selectedColleagues, setSelectedColleagues] = useState([]);
    const [selectedDepartmentId, setSelectedDepartmentId] = useState("");
    const [permissionLevel, setPermissionLevel] = useState("free_busy_only");
    const [submitting, setSubmitting] = useState(false);

    const [fallbackMeta, setFallbackMeta] = useState({ users: [], companies: [], departments: [] });
    const [loadingUsers, setLoadingUsers] = useState(false);

    useEffect(() => {
        if (!isOpen || !calendar) return;

        let active = true;
        setLoading(true);
        setSelectedColleagues([]);
        setSelectedDepartmentId("");
        setShareTargetType("user");

        getCalendarShares(calendar.id)
            .then((res) => {
                if (active && res.data?.success) {
                    setShares(res.data.data || []);
                }
            })
            .catch((err) => {
                console.error("Failed to load shares:", err);
                toast.error(err.response?.data?.message || "Failed to load calendar shares");
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        return () => {
            active = false;
        };
    }, [isOpen, calendar]);

    useEffect(() => {
        if (!isOpen || users.length > 0) return;

        let active = true;
        setLoadingUsers(true);
        getTaskMetadata()
            .then((res) => {
                if (active && res.data?.success && res.data.data) {
                    setFallbackMeta({
                        users: res.data.data.users || [],
                        companies: res.data.data.companies || [],
                        departments: res.data.data.departments || []
                    });
                }
            })
            .catch((err) => {
                console.error("Failed to load directory for calendar sharing:", err);
            })
            .finally(() => {
                if (active) setLoadingUsers(false);
            });

        return () => {
            active = false;
        };
    }, [isOpen, users.length]);

    const availableUsers = users.length > 0 ? users : fallbackMeta.users;
    const availableCompanies = companies.length > 0 ? companies : fallbackMeta.companies;
    const availableDepartments = departments.length > 0 ? departments : fallbackMeta.departments;

    const alreadySharedUserIds = useMemo(() => {
        return new Set(
            shares
                .map((s) => (s.shared_with_user_id ? Number(s.shared_with_user_id) : null))
                .filter(Boolean)
        );
    }, [shares]);

    const alreadySharedDeptIds = useMemo(() => {
        return new Set(
            shares
                .map((s) => (s.shared_with_department_id ? Number(s.shared_with_department_id) : null))
                .filter(Boolean)
        );
    }, [shares]);

    // Exclude the calendar owner and colleagues already shared with
    const selectableUsers = useMemo(() => {
        const ownerId = calendar?.owner_id ? Number(calendar.owner_id) : null;
        return availableUsers.filter((u) => {
            const uid = Number(u.id);
            if (ownerId && uid === ownerId) return false;
            if (alreadySharedUserIds.has(uid)) return false;
            return true;
        });
    }, [availableUsers, calendar?.owner_id, alreadySharedUserIds]);

    const selectableDepartments = useMemo(() => {
        return availableDepartments.filter((d) => !alreadySharedDeptIds.has(Number(d.id)));
    }, [availableDepartments, alreadySharedDeptIds]);

    if (!isOpen || !calendar) return null;

    const handleAddShare = async (e) => {
        e.preventDefault();

        if (shareTargetType === "user") {
            const targetIds = selectedColleagues.map((c) => Number(c.user_id)).filter(Boolean);
            if (targetIds.length === 0) {
                toast.error("Please select at least one colleague");
                return;
            }

            setSubmitting(true);
            try {
                await Promise.all(
                    targetIds.map((uid) =>
                        addCalendarShare(calendar.id, {
                            sharedWithUserId: uid,
                            permissionLevel
                        })
                    )
                );
                toast.success(
                    targetIds.length === 1
                        ? "Calendar shared with colleague!"
                        : `Calendar shared with ${targetIds.length} colleagues!`
                );
                setSelectedColleagues([]);
                const res = await getCalendarShares(calendar.id);
                setShares(res.data?.data || []);
            } catch (err) {
                toast.error(err.response?.data?.message || "Failed to share calendar");
            } finally {
                setSubmitting(false);
            }
        } else {
            if (!selectedDepartmentId) {
                toast.error("Please select a department");
                return;
            }

            setSubmitting(true);
            try {
                await addCalendarShare(calendar.id, {
                    sharedWithDepartmentId: parseInt(selectedDepartmentId, 10),
                    permissionLevel
                });
                toast.success("Calendar shared with department!");
                setSelectedDepartmentId("");
                const res = await getCalendarShares(calendar.id);
                setShares(res.data?.data || []);
            } catch (err) {
                toast.error(err.response?.data?.message || "Failed to share calendar");
            } finally {
                setSubmitting(false);
            }
        }
    };

    const handleChangeSharePermission = async (share, nextPermission) => {
        try {
            await addCalendarShare(calendar.id, {
                sharedWithUserId: share.shared_with_user_id || null,
                sharedWithDepartmentId: share.shared_with_department_id || null,
                permissionLevel: nextPermission
            });
            setShares((prev) =>
                prev.map((s) => (s.id === share.id ? { ...s, permission_level: nextPermission } : s))
            );
            toast.success(`Permission updated to ${PERMISSION_LABELS[nextPermission] || nextPermission}`);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update permission");
        }
    };

    const handleRevoke = async (shareId) => {
        try {
            await removeCalendarShare(calendar.id, shareId);
            toast.success("Share permission removed");
            setShares((prev) => prev.filter((s) => s.id !== shareId));
        } catch (err) {
            toast.error("Failed to revoke share");
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs select-none">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                {/* Header */}
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                    <div className="flex items-center gap-2">
                        <i className="fa-solid fa-share-nodes org-accent-text"></i>
                        <h2 className="text-base font-bold text-[#17212F]">
                            Share Calendar: {calendar.name}
                        </h2>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                    >
                        <i className="fa-solid fa-xmark text-sm"></i>
                    </button>
                </div>

                <div className="p-6 space-y-5 overflow-y-auto">
                    {/* Permission explanations */}
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-600 space-y-1">
                        <p><strong>Free/Busy Only:</strong> Collaborators only see when you are occupied; event names and agendas stay private.</p>
                        <p><strong>View Details:</strong> Can see titles, agendas, and attendees.</p>
                        <p><strong>Can Edit / Full Admin:</strong> Can add, modify, and delete events.</p>
                    </div>

                    {/* Add Share Form */}
                    <form onSubmit={handleAddShare} className="space-y-3">
                        <div className="flex items-center justify-between">
                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                                {shareTargetType === "user" ? "Invite Colleagues" : "Share with Department"}
                            </label>

                            {availableDepartments.length > 0 && (
                                <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-bold">
                                    <button
                                        type="button"
                                        onClick={() => setShareTargetType("user")}
                                        className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                                            shareTargetType === "user"
                                                ? "bg-white org-accent-text shadow-2xs"
                                                : "text-slate-500 hover:text-slate-800"
                                        }`}
                                    >
                                        Colleagues
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setShareTargetType("department")}
                                        className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                                            shareTargetType === "department"
                                                ? "bg-white org-accent-text shadow-2xs"
                                                : "text-slate-500 hover:text-slate-800"
                                        }`}
                                    >
                                        Department
                                    </button>
                                </div>
                            )}
                        </div>

                        {shareTargetType === "user" ? (
                            <ParticipantMultiSelect
                                users={selectableUsers}
                                attendees={selectedColleagues}
                                onChange={setSelectedColleagues}
                                companies={availableCompanies}
                                departments={availableDepartments}
                                loadingUsers={loadingUsers}
                                allowExternalEmails={false}
                                placeholder="Search colleagues by name, email, or department..."
                            />
                        ) : (
                            <select
                                value={selectedDepartmentId}
                                onChange={(e) => setSelectedDepartmentId(e.target.value)}
                                className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-hidden focus:border-blue-500 cursor-pointer"
                            >
                                <option value="">Select a department...</option>
                                {selectableDepartments.map((d) => (
                                    <option key={d.id} value={d.id}>
                                        {d.department_name || d.name}
                                    </option>
                                ))}
                            </select>
                        )}

                        <div className="flex items-center gap-2">
                            <select
                                value={permissionLevel}
                                onChange={(e) => setPermissionLevel(e.target.value)}
                                className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 cursor-pointer"
                            >
                                <option value="free_busy_only">Free/Busy Only</option>
                                <option value="view_details">View Details</option>
                                <option value="edit">Can Edit</option>
                                <option value="admin">Full Admin</option>
                            </select>
                            <ThemedButton
                                type="submit"
                                variant="primary"
                                size="md"
                                loading={submitting}
                                disabled={
                                    shareTargetType === "user"
                                        ? selectedColleagues.length === 0
                                        : !selectedDepartmentId
                                }
                                className="font-bold shadow-xs"
                            >
                                {submitting ? "Sharing..." : "Share"}
                            </ThemedButton>
                        </div>
                    </form>

                    {/* Current Shares List */}
                    <div>
                        <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                            Shared With ({shares.length})
                        </h3>

                        {loading ? (
                            <div className="space-y-2 animate-pulse">
                                <div className="h-10 bg-slate-100 rounded-xl"></div>
                                <div className="h-10 bg-slate-100 rounded-xl"></div>
                            </div>
                        ) : shares.length === 0 ? (
                            <p className="text-xs text-slate-400 italic py-2">
                                Not shared with anyone yet. This calendar is private.
                            </p>
                        ) : (
                            <div className="space-y-2 max-h-48 overflow-y-auto">
                                {shares.map((s) => {
                                    const isDept = Boolean(s.shared_with_department_id && !s.shared_with_user_id);
                                    const displayName = isDept
                                        ? s.department_name || `Department #${s.shared_with_department_id}`
                                        : s.user_name || `User #${s.shared_with_user_id}`;

                                    return (
                                        <div
                                            key={s.id}
                                            className="flex items-center justify-between gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                                        >
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <div
                                                    className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold text-white shrink-0 ${
                                                        isDept
                                                            ? "bg-indigo-600"
                                                            : "bg-gradient-to-tr from-[#17365D] to-[#2878C7]"
                                                    }`}
                                                >
                                                    {isDept ? (
                                                        <i className="fa-solid fa-sitemap text-[10px]"></i>
                                                    ) : (
                                                        displayName[0].toUpperCase()
                                                    )}
                                                </div>
                                                <div className="min-w-0">
                                                    <p className="font-bold text-slate-800 truncate">{displayName}</p>
                                                    <p className="text-[11px] text-slate-500 truncate">
                                                        {isDept ? "Department" : s.user_email || s.user_role || "Colleague"}
                                                    </p>
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-1.5 shrink-0">
                                                <select
                                                    value={s.permission_level}
                                                    onChange={(e) => handleChangeSharePermission(s, e.target.value)}
                                                    className="px-2 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-semibold text-slate-700 cursor-pointer"
                                                >
                                                    <option value="free_busy_only">Free/Busy Only</option>
                                                    <option value="view_details">View Details</option>
                                                    <option value="edit">Can Edit</option>
                                                    <option value="admin">Full Admin</option>
                                                </select>
                                                <button
                                                    type="button"
                                                    onClick={() => handleRevoke(s.id)}
                                                    className="px-2 py-1 text-rose-600 hover:bg-rose-50 rounded-lg text-xs font-semibold transition-all cursor-pointer"
                                                >
                                                    Revoke
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>

                {/* Footer */}
                <div className="px-6 py-3 border-t border-slate-100 bg-slate-50/50 flex justify-end">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold rounded-xl transition-all cursor-pointer"
                    >
                        Done
                    </button>
                </div>
            </div>
        </div>
    );
}
