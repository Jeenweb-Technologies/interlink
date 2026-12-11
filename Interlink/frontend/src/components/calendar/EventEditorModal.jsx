import React, { useState, useEffect, useMemo } from "react";
import toast from "react-hot-toast";
import { createEvent, updateEvent, deleteEvent, respondRSVP, checkAvailability, getEventById } from "../../api/calendarApi";
import { scheduleMeeting } from "../../api/meetingApi";
import { getTaskMetadata } from "../../api/taskApi";
import ParticipantMultiSelect from "./ParticipantMultiSelect";
import {
    DEFAULT_CALENDAR_TIMEZONE,
    formatDateStrInTz,
    formatTimeInputInTz
} from "../../utils/calendarTimezone";

export default function EventEditorModal({
    isOpen,
    onClose,
    event = null,
    initialDate = null,
    timezone = DEFAULT_CALENDAR_TIMEZONE,
    calendars = [],
    users = [],
    companies = [],
    departments = [],
    onEventSaved = () => { },
    onEventDeleted = () => { }
}) {
    const user = JSON.parse(localStorage.getItem("user") || "{}");

    const [calendarId, setCalendarId] = useState("");
    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [location, setLocation] = useState("");
    const [isAllDay, setIsAllDay] = useState(false);
    const [startDate, setStartDate] = useState("");
    const [startTime, setStartTime] = useState("09:00");
    const [endDate, setEndDate] = useState("");
    const [endTime, setEndTime] = useState("10:00");
    const [category, setCategory] = useState("general");
    const [colorOverride, setColorOverride] = useState("#2878C7");
    const [hasMeeting, setHasMeeting] = useState(false);
    const [meetingUrl, setMeetingUrl] = useState("");
    const [linkedMeetingId, setLinkedMeetingId] = useState(null);
    const [recurrenceFreq, setRecurrenceFreq] = useState("none"); // none, DAILY, WEEKLY, MONTHLY
    const [reminderMinutesBefore, setReminderMinutesBefore] = useState("15");

    // Attendees & availability
    const [attendees, setAttendees] = useState([]);
    const [fallbackMeta, setFallbackMeta] = useState({ users: [], companies: [], departments: [] });
    const [loadingUsers, setLoadingUsers] = useState(false);
    const [checkingAvailability, setCheckingAvailability] = useState(false);
    const [availabilityResult, setAvailabilityResult] = useState(null);

    const [saving, setSaving] = useState(false);
    const [deleting, setDeleting] = useState(false);

    // Fallback load of participant directory if not passed by parent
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
                console.error("Failed to load users for participant selector:", err);
            })
            .finally(() => {
                if (active) setLoadingUsers(false);
            });

        return () => {
            active = false;
        };
    }, [isOpen, users.length]);

    // Initialize state when modal opens
    useEffect(() => {
        if (!isOpen) return;

        let active = true;

        if (event) {
            setCalendarId(event.calendarId || event.calendar_id || calendars[0]?.id || "");
            setTitle(event.title || "");
            setDescription(event.description || "");
            setLocation(event.location || "");
            setIsAllDay(Boolean(event.isAllDay ?? event.is_all_day));

            const start = event.startTime || event.start_time;
            const end = event.endTime || event.end_time;
            if (start) {
                const sDate = new Date(start);
                setStartDate(formatDateStrInTz(sDate, timezone));
                setStartTime(formatTimeInputInTz(sDate, timezone));
            }
            if (end) {
                const eDate = new Date(end);
                setEndDate(formatDateStrInTz(eDate, timezone));
                setEndTime(formatTimeInputInTz(eDate, timezone));
            }
            setCategory(event.category || "general");
            setColorOverride(event.color || event.color_override || "#2878C7");
            setHasMeeting(Boolean(event.meetingUrl || event.meeting_url));
            setMeetingUrl(event.meetingUrl || event.meeting_url || "");
            setLinkedMeetingId(event.metadata?.linkedMeetingId || event.linked_meeting_id || null);
            setAttendees(event.attendees || []);
            setAvailabilityResult(null);

            // Restore recurrence rule
            let freq = "none";
            const rule = event.recurrenceRule || event.recurrence_rule;
            if (rule) {
                const parsed = typeof rule === "string" ? (() => { try { return JSON.parse(rule); } catch { return null; } })() : rule;
                freq = parsed?.freq || "none";
            } else if (event.isRecurring || event.is_recurring) {
                freq = "DAILY";
            }
            setRecurrenceFreq(freq);
            const remMins = event.metadata?.reminderMinutesBefore ?? event.reminder_minutes_before;
            setReminderMinutesBefore(remMins === null || remMins === undefined ? "" : String(remMins));

            // Hydrate saved attendees for native calendar events when opened from feed
            if (event.sourceType === "event" && event.sourceId && !event.attendees) {
                getEventById(event.sourceId)
                    .then((res) => {
                        if (active && res.data?.success && res.data.data) {
                            if (res.data.data.attendees) {
                                setAttendees(res.data.data.attendees);
                            }
                            if (res.data.data.reminder_minutes_before !== undefined) {
                                const rm = res.data.data.reminder_minutes_before;
                                setReminderMinutesBefore(rm === null ? "" : String(rm));
                            }
                        }
                    })
                    .catch((err) => {
                        console.error("Failed to fetch event attendees:", err);
                    });
            }
        } else {
            const defaultDate = initialDate || formatDateStrInTz(new Date(), timezone);
            const writable = calendars.filter(
                (c) =>
                    Number(c.owner_id) === Number(user.id) ||
                    c.effective_permission === "edit" ||
                    c.effective_permission === "admin"
            );
            const preferredCal =
                writable.find((c) => Number(c.owner_id) === Number(user.id) && c.is_default) ||
                writable.find((c) => Number(c.owner_id) === Number(user.id)) ||
                writable[0] ||
                calendars[0];
            setCalendarId(preferredCal?.id || "");
            setTitle("");
            setDescription("");
            setLocation("");
            setIsAllDay(false);
            setStartDate(defaultDate);
            setStartTime("09:00");
            setEndDate(defaultDate);
            setEndTime("10:00");
            setCategory("general");
            setColorOverride("#2878C7");
            setHasMeeting(false);
            setMeetingUrl("");
            setLinkedMeetingId(null);
            setAttendees(
                user.id
                    ? [{
                        user_id: user.id,
                        user_name: user.name || "Organizer",
                        user_email: user.email || null,
                        guest_name: user.name || "Organizer",
                        is_organizer: true,
                        rsvp_status: "accepted"
                    }]
                    : []
            );
            setAvailabilityResult(null);
            setRecurrenceFreq("none");
            setReminderMinutesBefore("15");
        }

        return () => {
            active = false;
        };
    }, [isOpen, event, initialDate, timezone, calendars, user.id, user.name, user.email]);

    const timingError = useMemo(() => {
        if (!startDate || !endDate) return "";
        if (isAllDay) {
            return endDate < startDate ? "End date cannot be before start date." : "";
        }
        if (!startTime || !endTime) return "";
        const startDt = new Date(`${startDate}T${startTime}:00`);
        const endDt = new Date(`${endDate}T${endTime}:00`);
        if (Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime())) return "";
        if (endDt <= startDt) {
            return "End time must be after start time.";
        }
        return "";
    }, [startDate, startTime, endDate, endTime, isAllDay]);

    if (!isOpen) return null;

    const availableUsers = users.length > 0 ? users : fallbackMeta.users;
    const availableCompanies = companies.length > 0 ? companies : fallbackMeta.companies;
    const availableDepartments = departments.length > 0 ? departments : fallbackMeta.departments;

    const isReadOnly = event?.isReadOnly;
    const isMeetingModuleItem = event?.sourceType === 'meeting';
    const isTaskModuleItem = event?.sourceType === 'task';
    const isProjectModuleItem = event?.sourceType === 'project';
    const isReminderModuleItem = event?.sourceType === 'reminder';
    const isExternalModule = isMeetingModuleItem || isTaskModuleItem || isProjectModuleItem || isReminderModuleItem;

    // Live conflict detection
    const handleCheckConflicts = async () => {
        if (timingError) {
            toast.error(timingError);
            return;
        }
        const userIds = attendees.map(a => a.user_id).filter(Boolean);
        if (userIds.length === 0) {
            toast("Add users with accounts to check live calendar conflicts", { icon: "ℹ️" });
            return;
        }

        const startISO = new Date(`${startDate}T${startTime}:00`).toISOString();
        const endISO = new Date(`${endDate}T${endTime}:00`).toISOString();

        setCheckingAvailability(true);
        try {
            const res = await checkAvailability({
                attendeeUserIds: userIds,
                startTime: startISO,
                endTime: endISO
            });
            if (res.data?.success) {
                setAvailabilityResult(res.data.data);
                if (res.data.data.hasConflict) {
                    toast.error("Scheduling conflict detected for one or more attendees!");
                } else {
                    toast.success("All selected attendees are free!");
                }
            }
        } catch (err) {
            console.error("Conflict check error:", err);
        } finally {
            setCheckingAvailability(false);
        }
    };

    const handleApplySuggestedSlot = (slot) => {
        const s = new Date(slot.startTime);
        const e = new Date(slot.endTime);
        setStartDate(formatDateStrInTz(s, timezone));
        setStartTime(formatTimeInputInTz(s, timezone));
        setEndDate(formatDateStrInTz(e, timezone));
        setEndTime(formatTimeInputInTz(e, timezone));
        setAvailabilityResult(null);
        toast.success(`Applied slot: ${slot.label}`);
    };

    const handleSave = async (e) => {
        e.preventDefault();
        if (!title.trim()) {
            toast.error("Please enter an event title");
            return;
        }
        if (timingError) {
            toast.error(timingError);
            return;
        }

        const startISO = isAllDay ? `${startDate} 00:00:00` : `${startDate} ${startTime}:00`;
        const endISO = isAllDay ? `${endDate} 23:59:59` : `${endDate} ${endTime}:00`;

        setSaving(true);
        try {
            // Create a real Interlink Video Chat room in meetings if toggled on and not yet linked
            let generatedMeetingUrl = meetingUrl;
            let resolvedMeetingId = linkedMeetingId;
            if (hasMeeting && !generatedMeetingUrl) {
                const startDt = new Date(isAllDay ? `${startDate}T09:00:00` : `${startDate}T${startTime}:00`);
                const endDt = new Date(isAllDay ? `${endDate}T18:00:00` : `${endDate}T${endTime}:00`);
                const meetingRes = await scheduleMeeting({
                    title: title.trim(),
                    description: description.trim() || null,
                    scheduled_start: startDt.toISOString(),
                    scheduled_end: endDt.toISOString(),
                    is_lobby_enabled: true,
                    is_recording_allowed: false,
                    is_guest_allowed: true
                });
                if (meetingRes.data?.success && meetingRes.data.meeting) {
                    generatedMeetingUrl = `/meetings/join/${meetingRes.data.meeting.room_code}`;
                    resolvedMeetingId = meetingRes.data.meeting.id;
                } else {
                    throw new Error(meetingRes.data?.message || "Failed to create Interlink Video Chat room");
                }
            }

            const payload = {
                calendar_id: calendarId,
                title: title.trim(),
                description: description.trim() || null,
                location: location.trim() || null,
                meeting_url: hasMeeting ? generatedMeetingUrl : null,
                linked_meeting_id: hasMeeting ? resolvedMeetingId : null,
                is_all_day: isAllDay,
                start_time: startISO,
                end_time: endISO,
                timezone,
                category,
                color_override: colorOverride,
                is_recurring: recurrenceFreq !== "none",
                recurrence_rule: recurrenceFreq !== "none" ? { freq: recurrenceFreq } : null,
                reminder_minutes_before: reminderMinutesBefore === "" ? null : Number(reminderMinutesBefore),
                attendees
            };

            if (event && event.sourceType === 'event') {
                await updateEvent(event.sourceId, payload);
                toast.success("Event updated successfully");
            } else {
                await createEvent(payload);
                toast.success("Event created successfully");
            }
            onEventSaved();
            onClose();
        } catch (err) {
            console.error("Save event error:", err);
            toast.error(err.response?.data?.message || "Failed to save event");
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async () => {
        if (!window.confirm("Are you sure you want to remove this event?")) return;
        setDeleting(true);
        try {
            await deleteEvent(event.sourceId);
            toast.success("Event deleted");
            onEventDeleted();
            onClose();
        } catch (err) {
            toast.error("Failed to delete event");
        } finally {
            setDeleting(false);
        }
    };

    const handleRSVP = async (status) => {
        try {
            await respondRSVP(event.sourceId, { status });
            toast.success(`RSVP updated: ${status}`);
            onEventSaved();
            onClose();
        } catch (err) {
            toast.error("Failed to update RSVP");
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs select-none">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                {/* Header */}
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                    <div className="flex items-center gap-2.5">
                        <span className="w-3.5 h-3.5 rounded-full shadow-xs" style={{ backgroundColor: colorOverride }}></span>
                        <h2 className="text-base font-bold text-[#17212F]">
                            {isExternalModule ? "View Linked Item" : event ? "Edit Calendar Event" : "Create New Event"}
                        </h2>
                    </div>
                    <button
                        onClick={onClose}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                    >
                        <i className="fa-solid fa-xmark text-sm"></i>
                    </button>
                </div>

                {/* Form Body */}
                <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-5">
                    {/* External Module Banner */}
                    {isExternalModule && (
                        <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/70 flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                <i className="fa-solid fa-arrow-up-right-from-square text-blue-600 text-lg"></i>
                                <div>
                                    <p className="text-xs font-bold text-blue-900 uppercase tracking-wider">
                                        Source: {event.sourceType.toUpperCase()}
                                    </p>
                                    <p className="text-xs text-blue-700">
                                        This record is managed in its primary module and unified here without duplication.
                                    </p>
                                </div>
                            </div>
                            {event.deepLink && (
                                <a
                                    href={event.deepLink}
                                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-all shadow-xs"
                                >
                                    Open in {event.sourceType}
                                </a>
                            )}
                        </div>
                    )}

                    {/* Title */}
                    <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                            Title <span className="text-rose-500">*</span>
                        </label>
                        <input
                            type="text"
                            disabled={isReadOnly}
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder="e.g. Design Architecture Sync"
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-900 text-sm font-semibold focus:outline-hidden focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-all disabled:bg-slate-50 disabled:text-slate-500"
                            required
                        />
                    </div>

                    {/* Calendar & Color */}
                    {!isExternalModule && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                    Calendar
                                </label>
                                <select
                                    disabled={isReadOnly}
                                    value={calendarId}
                                    onChange={(e) => setCalendarId(e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-800 text-sm font-medium focus:outline-hidden focus:border-blue-500 cursor-pointer"
                                >
                                    {(isReadOnly
                                        ? calendars
                                        : calendars.filter(
                                            (c) =>
                                                Number(c.owner_id) === Number(user.id) ||
                                                c.effective_permission === "edit" ||
                                                c.effective_permission === "admin"
                                        )
                                    ).map((c) => {
                                        const isSharedCal = user.id && Number(c.owner_id) !== Number(user.id);
                                        return (
                                            <option key={c.id} value={c.id}>
                                                {isSharedCal && c.owner_name
                                                    ? `${c.owner_name}'s (${c.name})`
                                                    : `${c.name} (${c.type})`}
                                            </option>
                                        );
                                    })}
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                    Color Pill
                                </label>
                                <div className="flex items-center gap-4 sm:gap-5 pt-1.5 pb-1 flex-wrap">
                                    {["#2878C7", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6", "#06B6D4", "#EC4899"].map((col) => (
                                        <button
                                            key={col}
                                            type="button"
                                            onClick={() => setColorOverride(col)}
                                            style={{ backgroundColor: col }}
                                            title={`Color ${col}`}
                                            className={`w-6 h-6 rounded-full transition-transform cursor-pointer ${colorOverride === col ? "scale-125 ring-2 ring-offset-2 ring-slate-400" : "hover:scale-110"
                                                }`}
                                        />
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Date and Time Grid */}
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                                Event Timing
                            </span>
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={isAllDay}
                                    disabled={isReadOnly}
                                    onChange={(e) => setIsAllDay(e.target.checked)}
                                    className="rounded-sm border-slate-300 text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer"
                                />
                                <span className="text-xs font-semibold text-slate-600">All Day</span>
                            </label>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1.5">
                                <label className="text-[11px] font-semibold text-slate-500">Start</label>
                                <div className="flex items-center gap-2">
                                    <input
                                        type="date"
                                        disabled={isReadOnly}
                                        value={startDate}
                                        onChange={(e) => setStartDate(e.target.value)}
                                        className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                                    />
                                    {!isAllDay && (
                                        <input
                                            type="time"
                                            disabled={isReadOnly}
                                            value={startTime}
                                            onChange={(e) => setStartTime(e.target.value)}
                                            className="w-28 px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                                        />
                                    )}
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label className="text-[11px] font-semibold text-slate-500">End</label>
                                <div className="flex items-center gap-2">
                                    <input
                                        type="date"
                                        disabled={isReadOnly}
                                        value={endDate}
                                        onChange={(e) => setEndDate(e.target.value)}
                                        className={`w-full px-3 py-1.5 rounded-lg border bg-white text-xs font-semibold text-slate-800 ${timingError ? "border-rose-400 focus:border-rose-500" : "border-slate-200"}`}
                                    />
                                    {!isAllDay && (
                                        <input
                                            type="time"
                                            disabled={isReadOnly}
                                            value={endTime}
                                            onChange={(e) => setEndTime(e.target.value)}
                                            className={`w-28 px-2 py-1.5 rounded-lg border bg-white text-xs font-semibold text-slate-800 ${timingError ? "border-rose-400 focus:border-rose-500" : "border-slate-200"}`}
                                        />
                                    )}
                                </div>
                            </div>
                        </div>

                        {timingError && (
                            <p role="alert" className="text-xs font-semibold text-rose-600 flex items-center gap-1.5">
                                <i className="fa-solid fa-circle-exclamation"></i>
                                <span>{timingError}</span>
                            </p>
                        )}

                        {/* Recurrence & Notification Reminder Selectors */}
                        {!isExternalModule && (
                            <div className="pt-2 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-medium text-slate-600">Repeat:</span>
                                    <select
                                        disabled={isReadOnly}
                                        value={recurrenceFreq}
                                        onChange={(e) => setRecurrenceFreq(e.target.value)}
                                        className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 cursor-pointer"
                                    >
                                        <option value="none">Does not repeat</option>
                                        <option value="DAILY">Daily</option>
                                        <option value="WEEKLY">Weekly</option>
                                        <option value="MONTHLY">Monthly</option>
                                    </select>
                                </div>

                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-medium text-slate-600 flex items-center gap-1">
                                        <i className="fa-regular fa-bell text-blue-500"></i>
                                        Notify:
                                    </span>
                                    <select
                                        disabled={isReadOnly}
                                        value={reminderMinutesBefore}
                                        onChange={(e) => setReminderMinutesBefore(e.target.value)}
                                        className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 cursor-pointer"
                                    >
                                        <option value="">No reminder</option>
                                        <option value="0">At event time</option>
                                        <option value="5">5 mins before</option>
                                        <option value="15">15 mins before</option>
                                        <option value="30">30 mins before</option>
                                        <option value="60">1 hour before</option>
                                        <option value="1440">1 day before</option>
                                    </select>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Interlink Video Chat Integration */}
                    {!isExternalModule && (
                        <div className="p-4 rounded-xl border border-teal-100 bg-teal-50/40 space-y-2">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <i className="fa-solid fa-video text-teal-600"></i>
                                    <span className="text-xs font-bold text-teal-950 uppercase tracking-wider">
                                        Interlink Video Chat
                                    </span>
                                </div>
                                <label className="relative inline-flex items-center cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={hasMeeting}
                                        disabled={isReadOnly}
                                        onChange={(e) => setHasMeeting(e.target.checked)}
                                        className="sr-only peer"
                                    />
                                    <div className="w-9 h-5 bg-slate-200 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-teal-600"></div>
                                </label>
                            </div>
                            {hasMeeting && (
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-xs text-teal-700">
                                        An Interlink Video Chat room will be created and linked, enabling 1-click video conferencing for all invitees.
                                    </p>
                                    {meetingUrl && (
                                        <a
                                            href={meetingUrl}
                                            className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-all shrink-0"
                                        >
                                            <i className="fa-solid fa-video text-[11px]"></i>
                                            <span>Join Video Chat</span>
                                        </a>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Location & Description */}
                    <div className="space-y-3">
                        <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                Location / Link
                            </label>
                            <input
                                type="text"
                                disabled={isReadOnly}
                                value={location}
                                onChange={(e) => setLocation(e.target.value)}
                                placeholder="e.g. Conference Room B or Zoom URL"
                                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                Description &amp; Agenda
                            </label>
                            <textarea
                                rows={3}
                                disabled={isReadOnly}
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                placeholder="Meeting agenda, briefing notes..."
                                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800"
                            />
                        </div>
                    </div>

                    {/* Attendees & Live Conflict Detection */}
                    {!isExternalModule && (
                        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                                    Attendees &amp; RSVP
                                </span>
                                <button
                                    type="button"
                                    onClick={handleCheckConflicts}
                                    disabled={checkingAvailability || Boolean(timingError)}
                                    className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold border border-indigo-200 transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    <i className={`fa-solid ${checkingAvailability ? "fa-spinner fa-spin" : "fa-calendar-check"}`}></i>
                                    <span>Check Conflicts</span>
                                </button>
                            </div>

                            {/* Searchable Multi-Select Participant Dropdown */}
                            <ParticipantMultiSelect
                                users={availableUsers}
                                attendees={attendees}
                                onChange={setAttendees}
                                companies={availableCompanies}
                                departments={availableDepartments}
                                currentUserId={user.id}
                                disabled={isReadOnly}
                                loadingUsers={loadingUsers}
                                placeholder="Search and add participants..."
                            />

                            {/* Conflict Detection Results Banner */}
                            {availabilityResult && (
                                <div className={`p-3 rounded-lg text-xs border ${availabilityResult.hasConflict
                                    ? "bg-rose-50 border-rose-200 text-rose-800"
                                    : "bg-emerald-50 border-emerald-200 text-emerald-800"
                                    }`}>
                                    {availabilityResult.hasConflict ? (
                                        <div className="space-y-2">
                                            <div className="font-bold flex items-center gap-1.5">
                                                <i className="fa-solid fa-triangle-exclamation"></i>
                                                <span>Conflict detected for:</span>
                                            </div>
                                            <ul className="list-disc list-inside space-y-0.5">
                                                {availabilityResult.conflictingAttendees.map((c, i) => (
                                                    <li key={i}>
                                                        <strong>{c.name}</strong> is busy with <em>"{c.conflictingWith}"</em>
                                                    </li>
                                                ))}
                                            </ul>
                                            {availabilityResult.suggestedSlots?.length > 0 && (
                                                <div className="pt-2 border-t border-rose-200">
                                                    <p className="font-bold text-[11px] text-rose-900 mb-1">
                                                        Suggested Free Slots:
                                                    </p>
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {availabilityResult.suggestedSlots.map((s, idx) => (
                                                            <button
                                                                key={idx}
                                                                type="button"
                                                                onClick={() => handleApplySuggestedSlot(s)}
                                                                className="px-2 py-1 rounded-md bg-white border border-rose-300 text-rose-700 font-bold hover:bg-rose-100 transition-all cursor-pointer text-[10px]"
                                                            >
                                                                {s.label}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="font-bold flex items-center gap-1.5">
                                            <i className="fa-solid fa-circle-check"></i>
                                            <span>All invitees are available during this slot!</span>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </form>

                {/* Footer Controls */}
                <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between">
                    <div>
                        {event && !isExternalModule && !isReadOnly && (
                            <button
                                type="button"
                                onClick={handleDelete}
                                disabled={deleting}
                                className="px-3 py-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-bold transition-all cursor-pointer"
                            >
                                {deleting ? "Deleting..." : "Delete Event"}
                            </button>
                        )}
                    </div>

                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-bold transition-all cursor-pointer"
                        >
                            Close
                        </button>

                        {!isReadOnly && !isExternalModule && (
                            <button
                                type="button"
                                onClick={handleSave}
                                disabled={saving || Boolean(timingError)}
                                className="px-5 py-2 rounded-xl bg-[#17365D] hover:bg-[#102642] text-white text-xs font-bold transition-all shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {saving ? "Saving..." : event ? "Save Changes" : "Create Event"}
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
