import React, { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { createInstantMeeting } from "../../api/meetingApi";
import { getTaskMetadata } from "../../api/taskApi";
import ParticipantMultiSelect from "../calendar/ParticipantMultiSelect";

export default function InstantMeetingModal({
    isOpen,
    onClose,
    defaultTitle = "",
    defaultProjectId = "",
    onMeetingCreated = null
}) {
    const navigate = useNavigate();
    const user = useMemo(() => {
        try {
            return JSON.parse(localStorage.getItem("user") || "{}");
        } catch {
            return {};
        }
    }, []);

    const [title, setTitle] = useState("");
    const [attendees, setAttendees] = useState([]);
    const [projectId, setProjectId] = useState("");
    const [isLobbyEnabled, setIsLobbyEnabled] = useState(true);
    const [isPrivate, setIsPrivate] = useState(false);

    const [meta, setMeta] = useState({ users: [], companies: [], departments: [], projects: [] });
    const [loadingMeta, setLoadingMeta] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (!isOpen) return;

        setTitle(defaultTitle || `${user.name || "User"}'s Instant Meeting`);
        setProjectId(defaultProjectId ? String(defaultProjectId) : "");
        setIsPrivate(false);
        setAttendees(
            user.id
                ? [
                      {
                          user_id: user.id,
                          user_name: user.name || "Host",
                          user_email: user.email || null,
                          guest_name: user.name || "Host",
                          is_organizer: true,
                          rsvp_status: "accepted"
                      }
                  ]
                : []
        );

        let active = true;
        setLoadingMeta(true);
        getTaskMetadata()
            .then((res) => {
                if (active && res.data?.success && res.data.data) {
                    setMeta({
                        users: res.data.data.users || [],
                        companies: res.data.data.companies || [],
                        departments: res.data.data.departments || [],
                        projects: res.data.data.projects || []
                    });
                }
            })
            .catch((err) => {
                console.error("Failed to fetch directory metadata:", err);
            })
            .finally(() => {
                if (active) setLoadingMeta(false);
            });

        return () => {
            active = false;
        };
    }, [isOpen, defaultTitle, defaultProjectId, user.id, user.name, user.email]);

    if (!isOpen) return null;

    const invitedAttendees = attendees.filter((a) => !a.is_organizer);

    const handleLaunch = async (e) => {
        e.preventDefault();
        const cleanTitle = title.trim();
        if (!cleanTitle) {
            toast.error("Please enter a meeting title");
            return;
        }

        setSubmitting(true);
        try {
            const participantIds = invitedAttendees
                .filter((a) => a.user_id)
                .map((a) => Number(a.user_id));

            const res = await createInstantMeeting({
                title: cleanTitle,
                project_id: projectId ? parseInt(projectId, 10) : null,
                is_lobby_enabled: isPrivate ? true : isLobbyEnabled,
                is_private: isPrivate,
                participant_ids: participantIds,
                participants: invitedAttendees
            });

            if (res.data?.success && res.data.meeting) {
                const count = res.data.invitedCount || 0;
                toast.success(
                    count > 0
                        ? `Meeting started & ${count} participant${count > 1 ? "s" : ""} notified!`
                        : "Instant meeting created!"
                );
                if (onMeetingCreated) {
                    onMeetingCreated(res.data.meeting);
                }
                onClose();
                navigate(`/meetings/join/${res.data.meeting.room_code}`);
            } else {
                toast.error(res.data?.message || "Failed to launch instant meeting");
            }
        } catch (err) {
            toast.error(err.response?.data?.message || err.message || "Failed to launch instant meeting");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg my-8 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                {/* Header */}
                <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-slate-900 via-emerald-950 to-teal-950 text-white">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-400">
                            <i className="fa-solid fa-bolt text-lg"></i>
                        </div>
                        <div>
                            <h2 className="font-bold text-lg text-white">Start Instant Meeting</h2>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                    >
                        <i className="fa-solid fa-xmark text-base"></i>
                    </button>
                </div>

                {/* Form */}
                <form onSubmit={handleLaunch} className="p-6 space-y-4">
                    {/* Meeting Title */}
                    <div>
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                            Meeting Title <span className="text-rose-500">*</span>
                        </label>
                        <input
                            type="text"
                            required
                            autoFocus
                            onFocus={(e) => e.target.select()}
                            placeholder="e.g. Design Sync, Quick Standup, Client Review..."
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-hidden focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 text-sm font-medium text-slate-900"
                        />
                    </div>

                    {/* Meeting Visibility (Company-Wide vs Private Invite-Only) */}
                    <div>
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                            Meeting Visibility
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                            <button
                                type="button"
                                onClick={() => setIsPrivate(false)}
                                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                                    !isPrivate
                                        ? "bg-emerald-50 border-emerald-500 ring-2 ring-emerald-500/20"
                                        : "bg-white border-slate-200 hover:bg-slate-50"
                                }`}
                            >
                                <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                                    <i className={`fa-solid fa-building ${!isPrivate ? "text-emerald-600" : "text-slate-400"}`}></i>
                                    <span>Company-Wide</span>
                                </div>
                                <p className="text-[10px] text-slate-500 mt-0.5">Visible in all company meetings</p>
                            </button>

                            <button
                                type="button"
                                onClick={() => setIsPrivate(true)}
                                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                                    isPrivate
                                        ? "bg-amber-50 border-amber-500 ring-2 ring-amber-500/20"
                                        : "bg-white border-slate-200 hover:bg-slate-50"
                                }`}
                            >
                                <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                                    <i className={`fa-solid fa-lock ${isPrivate ? "text-amber-600" : "text-slate-400"}`}></i>
                                    <span>Private (Invite-Only)</span>
                                </div>
                                <p className="text-[10px] text-slate-500 mt-0.5">Only invited &amp; Admins can see</p>
                            </button>
                        </div>
                        {isPrivate && (
                            <div className="mt-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200/80 text-[11px] text-amber-900 flex items-start gap-2">
                                <i className="fa-solid fa-shield-halved text-amber-600 mt-0.5 shrink-0"></i>
                                <span>
                                    Hidden from other employees&apos; meeting lists. Tip: Filter by <strong>Department</strong> below and click <strong>Select All Filtered</strong> for a department-only meeting.
                                </span>
                            </div>
                        )}
                    </div>

                    {/* Select Participants */}
                    <div>
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                            Select Participants <span className="text-slate-400 font-normal normal-case">(Optional)</span>
                        </label>
                        <ParticipantMultiSelect
                            users={meta.users}
                            attendees={attendees}
                            onChange={setAttendees}
                            companies={meta.companies}
                            departments={meta.departments}
                            currentUserId={user.id}
                            loadingUsers={loadingMeta}
                            placeholder="Search team members by name, email, or department..."
                            allowExternalEmails={true}
                        />
                        {invitedAttendees.length > 0 && (
                            <div className="mt-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200/70 text-[11px] text-emerald-800 flex items-center gap-2">
                                <i className="fa-solid fa-bell text-emerald-600 animate-bounce"></i>
                                <span>
                                    <strong>{invitedAttendees.length}</strong> participant{invitedAttendees.length > 1 ? "s" : ""} will receive an instant Teams-style join notification.
                                </span>
                            </div>
                        )}
                    </div>

                    {/* Project Link & Lobby Settings */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div>
                            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                                Link Project <span className="text-slate-400 font-normal normal-case">(Optional)</span>
                            </label>
                            <select
                                value={projectId}
                                onChange={(e) => setProjectId(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-hidden focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 text-xs font-medium bg-white text-slate-800"
                            >
                                <option value="">-- No linked project --</option>
                                {meta.projects.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.code ? `[${p.code}] ` : ""}{p.name}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="flex items-end">
                            <label
                                className={`w-full flex items-center gap-2.5 p-2.5 rounded-xl border text-xs transition-colors ${
                                    isPrivate
                                        ? "bg-amber-50/70 border-amber-200 text-amber-900 cursor-default"
                                        : "bg-slate-50 border-slate-200/80 text-slate-700 cursor-pointer hover:bg-slate-100/60"
                                }`}
                            >
                                <input
                                    type="checkbox"
                                    checked={isPrivate ? false : isLobbyEnabled}
                                    disabled={isPrivate}
                                    onChange={(e) => setIsLobbyEnabled(e.target.checked)}
                                    className="rounded text-emerald-600 focus:ring-emerald-500 w-4 h-4"
                                />
                                <div>
                                    <span className="font-semibold block">
                                        {isPrivate ? "Invite-only access locked" : "Lobby for uninvited guests"}
                                    </span>
                                    <span className="text-[10px] text-slate-500">
                                        {isPrivate ? "Uninvited users cannot view or join" : "Invited users join directly"}
                                    </span>
                                </div>
                            </label>
                        </div>
                    </div>

                    {/* Footer Actions */}
                    <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-3">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-sm font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={submitting}
                            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-sm font-bold shadow-lg shadow-emerald-600/25 transition-all flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                        >
                            {submitting ? (
                                <>
                                    <i className="fa-solid fa-circle-notch fa-spin"></i>
                                    <span>Starting...</span>
                                </>
                            ) : (
                                <>
                                    <i className="fa-solid fa-video"></i>
                                    <span>
                                        {invitedAttendees.length > 0
                                            ? `Start & Notify (${invitedAttendees.length})`
                                            : "Start Instant Meeting"}
                                    </span>
                                </>
                            )}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
