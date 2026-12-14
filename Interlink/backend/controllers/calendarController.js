const db = require("../config/db.js");
const {
    getUserAccessibleCalendars,
    getCalendarById,
    createCalendar,
    updateCalendar,
    deleteCalendar,
    getCalendarShares,
    addCalendarShare,
    removeCalendarShare,
    createCalendarEvent,
    updateCalendarEvent,
    deleteCalendarEvent,
    getCalendarEventById,
    upsertEventAttendees,
    updateRSVPStatus
} = require("../models/calendarModel.js");
const { createReminder, deleteRemindersBySource } = require("../models/reminderModel.js");
const { notifyUser } = require("../models/notificationModel.js");
const { getIO, clearRoomWhiteboard } = require("../socket.js");
const { getUnifiedFeed, checkAvailability } = require("../services/unifiedCalendarService.js");
const { reconcileCompanyMeetings } = require("../services/meetingLifecycleService.js");

const isAdminUser = (user) => {
    const role = String(user?.role || "").toLowerCase();
    return role === "admin" || role === "super_admin" || role === "super admin" || role === "developer";
};

const parseEventDateTime = (val) => {
    if (!val) return null;
    if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val;
    const normalized = String(val).trim().replace(" ", "T");
    const dt = new Date(normalized);
    return Number.isNaN(dt.getTime()) ? null : dt;
};

const validateEventTiming = (startTimeVal, endTimeVal, isAllDay) => {
    const startDt = parseEventDateTime(startTimeVal);
    const endDt = parseEventDateTime(endTimeVal);
    if (!startDt || !endDt) {
        return "Invalid start time or end time.";
    }
    if (Boolean(isAllDay) ? endDt < startDt : endDt <= startDt) {
        return Boolean(isAllDay)
            ? "End date cannot be before start date."
            : "End time must be after start time.";
    }
    return null;
};

const formatMySQLDateTime = (d) => {
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

const computeReminderTrigger = (startTimeVal, minutesBefore) => {
    if (minutesBefore === null || minutesBefore === undefined || minutesBefore === "") return null;
    const mins = Number(minutesBefore);
    if (Number.isNaN(mins) || mins < 0) return null;

    const normalized = typeof startTimeVal === "string" ? startTimeVal.trim().replace(" ", "T") : startTimeVal;
    const startDt = new Date(normalized);
    if (Number.isNaN(startDt.getTime())) return null;

    const triggerDt = new Date(startDt.getTime() - mins * 60 * 1000);
    if (triggerDt.getTime() < Date.now() - 5 * 60 * 1000) return null;
    return formatMySQLDateTime(triggerDt);
};

const syncEventReminders = async (evt, reminderMinutesBefore) => {
    if (!evt || !evt.id) return;
    try {
        await deleteRemindersBySource("calendar", evt.id);
        const triggerAt = computeReminderTrigger(evt.start_time, reminderMinutesBefore);
        if (!triggerAt) return;

        const targetUserIds = new Set();
        if (evt.creator_id) targetUserIds.add(Number(evt.creator_id));
        (evt.attendees || []).forEach((a) => {
            if (a.user_id && a.rsvp_status !== "declined") {
                targetUserIds.add(Number(a.user_id));
            }
        });

        const mins = Number(reminderMinutesBefore);
        const timingHint = mins === 0 ? "Starting now" : mins >= 60 ? `In ${mins / 60} hr` : `In ${mins} min`;
        const desc = evt.location
            ? `${timingHint} • Location: ${evt.location}`
            : `${timingHint}${evt.description ? ` • ${evt.description}` : ""}`;

        for (const uid of targetUserIds) {
            await createReminder({
                organization_id: evt.organization_id || 1,
                company_id: evt.company_id || 1,
                user_id: uid,
                title: evt.title,
                description: desc,
                source_type: "calendar",
                source_id: evt.id,
                deep_link_url: `/calendar?event=${evt.id}`,
                trigger_at: triggerAt,
                timezone: evt.timezone || "Asia/Kolkata"
            });
        }
    } catch (err) {
        console.warn("[CalendarController] syncEventReminders warning:", err.message);
    }
};

// 1. Get unified calendar feed
exports.getCalendarFeed = async (req, res) => {
    try {
        const organizationId = req.user?.organization_id || 1;
        const companyId = req.user?.company_id || 1;
        const userId = req.user?.id;
        const userDepartmentId = req.user?.department_id || null;

        const {
            startDate,
            endDate,
            includeEvents,
            includeMeetings,
            includeTasks,
            includeProjects,
            includeReminders,
            calendarIds
        } = req.query;

        if (!startDate || !endDate) {
            return res.status(400).json({
                success: false,
                message: "startDate and endDate are required query parameters (YYYY-MM-DD)."
            });
        }

        let parsedCalendarIds = null;
        if (calendarIds !== undefined) {
            parsedCalendarIds = String(calendarIds)
                .split(',')
                .map((id) => parseInt(id.trim(), 10))
                .filter(Boolean);
        }

        if (includeMeetings !== 'false') {
            try {
                await reconcileCompanyMeetings(companyId, getIO(), clearRoomWhiteboard);
            } catch (reconErr) {
                console.warn("[CalendarController] Meeting reconciliation notice:", reconErr.message);
            }
        }

        const items = await getUnifiedFeed({
            organizationId,
            companyId,
            userId,
            userDepartmentId,
            isAdmin: isAdminUser(req.user),
            startDate,
            endDate,
            filters: {
                includeEvents: includeEvents !== 'false',
                includeMeetings: includeMeetings !== 'false',
                includeTasks: includeTasks !== 'false',
                includeProjects: includeProjects !== 'false',
                includeReminders: includeReminders !== 'false',
                selectedCalendarIds: parsedCalendarIds
            }
        });

        return res.status(200).json({
            success: true,
            count: items.length,
            startDate,
            endDate,
            data: items
        });
    } catch (err) {
        console.error("[CalendarController] getCalendarFeed error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to load calendar events",
            error: err.message
        });
    }
};

// 2. Get user accessible calendars
exports.getCalendars = async (req, res) => {
    try {
        const organizationId = req.user?.organization_id || 1;
        const companyId = req.user?.company_id || 1;
        const userId = req.user?.id;
        const userDepartmentId = req.user?.department_id || null;

        const calendars = await getUserAccessibleCalendars(organizationId, companyId, userId, userDepartmentId);

        return res.status(200).json({
            success: true,
            data: calendars
        });
    } catch (err) {
        console.error("[CalendarController] getCalendars error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch calendars",
            error: err.message
        });
    }
};

// 3. Create a new calendar
exports.createCalendar = async (req, res) => {
    try {
        const organizationId = req.user?.organization_id || 1;
        const companyId = req.user?.company_id || 1;
        const userId = req.user?.id;
        const { name, description, color, type, department_id, project_id, is_public, timezone } = req.body;

        if (!name || !name.trim()) {
            return res.status(400).json({
                success: false,
                message: "Calendar name is required."
            });
        }

        const calendar = await createCalendar({
            organization_id: organizationId,
            company_id: companyId,
            owner_id: userId,
            name: name.trim(),
            description,
            color: color || '#2878C7',
            type: type || 'personal',
            department_id: department_id || null,
            project_id: project_id || null,
            is_default: false,
            is_public: Boolean(is_public),
            timezone: timezone || 'Asia/Kolkata'
        });

        return res.status(201).json({
            success: true,
            message: "Calendar created successfully",
            data: calendar
        });
    } catch (err) {
        console.error("[CalendarController] createCalendar error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to create calendar",
            error: err.message
        });
    }
};

// 4. Update calendar
exports.updateCalendar = async (req, res) => {
    try {
        const calendarId = parseInt(req.params.id, 10);
        const updates = req.body;

        const updated = await updateCalendar(calendarId, updates);
        if (!updated) {
            return res.status(400).json({ success: false, message: "No valid fields provided for update" });
        }

        return res.status(200).json({
            success: true,
            message: "Calendar updated successfully"
        });
    } catch (err) {
        console.error("[CalendarController] updateCalendar error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to update calendar",
            error: err.message
        });
    }
};

// 5. Delete calendar
exports.deleteCalendar = async (req, res) => {
    try {
        const calendarId = parseInt(req.params.id, 10);
        const userId = req.user?.id;
        const result = await deleteCalendar(calendarId, userId);

        if (!result.deleted) {
            return res.status(result.status).json({
                success: false,
                message: result.message
            });
        }

        return res.status(200).json({
            success: true,
            message: "Calendar deleted successfully"
        });
    } catch (err) {
        console.error("[CalendarController] deleteCalendar error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to delete calendar",
            error: err.message
        });
    }
};

// 6. Sharing endpoints
exports.getShares = async (req, res) => {
    try {
        const calendarId = parseInt(req.params.id, 10);
        const shares = await getCalendarShares(calendarId);

        return res.status(200).json({
            success: true,
            data: shares
        });
    } catch (err) {
        console.error("[CalendarController] getShares error:", err);
        return res.status(500).json({ success: false, message: "Failed to fetch calendar shares" });
    }
};

exports.addShare = async (req, res) => {
    try {
        const calendarId = parseInt(req.params.id, 10);
        const { sharedWithUserId, sharedWithDepartmentId, permissionLevel } = req.body;

        if (!sharedWithUserId && !sharedWithDepartmentId) {
            return res.status(400).json({
                success: false,
                message: "Must specify sharedWithUserId or sharedWithDepartmentId"
            });
        }

        const shareId = await addCalendarShare(calendarId, {
            sharedWithUserId,
            sharedWithDepartmentId,
            permissionLevel: permissionLevel || 'free_busy_only'
        });

        // Notify share recipient(s)
        try {
            const io = getIO();
            const cal = await getCalendarById(calendarId);
            const sharerName = req.user?.name || req.user?.username || "A colleague";
            const permLabel = (permissionLevel || "free_busy_only").replace(/_/g, " ");
            const calTitle = cal?.name || "Calendar";

            if (sharedWithUserId && Number(sharedWithUserId) !== Number(req.user?.id)) {
                await notifyUser({
                    io,
                    organization_id: req.user?.organization_id || 1,
                    company_id: req.user?.company_id || 1,
                    user_id: Number(sharedWithUserId),
                    type: "calendar_share",
                    title: `Calendar Shared: ${calTitle}`,
                    message: `${sharerName} shared "${calTitle}" with you (${permLabel})`,
                    source_type: "calendar",
                    source_id: calendarId,
                    deep_link: "/calendar"
                });
            } else if (sharedWithDepartmentId) {
                const [deptUsers] = await db.execute(
                    `SELECT id FROM users WHERE department_id = ? AND active = 1`,
                    [sharedWithDepartmentId]
                );
                for (const du of deptUsers) {
                    if (Number(du.id) === Number(req.user?.id)) continue;
                    await notifyUser({
                        io,
                        organization_id: req.user?.organization_id || 1,
                        company_id: req.user?.company_id || 1,
                        user_id: du.id,
                        type: "calendar_share",
                        title: `Department Calendar Shared: ${calTitle}`,
                        message: `${sharerName} shared "${calTitle}" with your department (${permLabel})`,
                        source_type: "calendar",
                        source_id: calendarId,
                        deep_link: "/calendar"
                    });
                }
            }
        } catch (notifErr) {
            console.warn("[CalendarController] addShare notification warning:", notifErr.message);
        }

        return res.status(201).json({
            success: true,
            message: "Calendar shared successfully",
            shareId
        });
    } catch (err) {
        console.error("[CalendarController] addShare error:", err);
        return res.status(500).json({ success: false, message: "Failed to share calendar" });
    }
};

exports.removeShare = async (req, res) => {
    try {
        const shareId = parseInt(req.params.shareId, 10);
        await removeCalendarShare(shareId);

        return res.status(200).json({
            success: true,
            message: "Calendar share revoked"
        });
    } catch (err) {
        console.error("[CalendarController] removeShare error:", err);
        return res.status(500).json({ success: false, message: "Failed to remove calendar share" });
    }
};

// 7. Event CRUD
exports.createEvent = async (req, res) => {
    try {
        const organizationId = req.user?.organization_id || 1;
        const companyId = req.user?.company_id || 1;
        const userId = req.user?.id;

        const {
            calendar_id,
            title,
            description,
            location,
            meeting_url,
            is_all_day,
            start_time,
            end_time,
            timezone,
            category,
            color_override,
            is_recurring,
            recurrence_rule,
            linked_meeting_id,
            linked_task_id,
            linked_project_id,
            reminder_minutes_before = 15,
            attendees = []
        } = req.body;

        if (!title || !title.trim()) {
            return res.status(400).json({ success: false, message: "Event title is required." });
        }
        if (!start_time || !end_time) {
            return res.status(400).json({ success: false, message: "Start time and end time are required." });
        }
        const timingError = validateEventTiming(start_time, end_time, is_all_day);
        if (timingError) {
            return res.status(400).json({ success: false, message: timingError });
        }

        // If calendar_id is missing, find user's default calendar
        let targetCalId = calendar_id;
        if (!targetCalId) {
            const calendars = await getUserAccessibleCalendars(organizationId, companyId, userId);
            const defCal = calendars.find((c) => c.is_default) || calendars[0];
            targetCalId = defCal?.id;
        }

        const eventId = await createCalendarEvent({
            organization_id: organizationId,
            company_id: companyId,
            calendar_id: targetCalId,
            creator_id: userId,
            title: title.trim(),
            description,
            location,
            meeting_url,
            is_all_day: Boolean(is_all_day),
            start_time,
            end_time,
            timezone: timezone || 'Asia/Kolkata',
            category: category || 'general',
            color_override,
            is_recurring: Boolean(is_recurring),
            recurrence_rule,
            linked_meeting_id,
            linked_task_id,
            linked_project_id,
            reminder_minutes_before
        });

        // Add creator as organizer attendee
        const fullAttendees = [
            { user_id: userId, is_organizer: true, rsvp_status: 'accepted' },
            ...attendees.filter((a) => !a.user_id || Number(a.user_id) !== Number(userId))
        ];

        await upsertEventAttendees(eventId, fullAttendees);

        const createdEvent = await getCalendarEventById(eventId);

        await syncEventReminders(createdEvent, createdEvent?.reminder_minutes_before);
        try {
            const io = getIO();
            const inviterName = req.user?.name || req.user?.username || "A colleague";
            for (const att of createdEvent?.attendees || []) {
                if (att.user_id && Number(att.user_id) !== Number(userId)) {
                    await notifyUser({
                        io,
                        organization_id: organizationId,
                        company_id: companyId,
                        user_id: Number(att.user_id),
                        type: "calendar_invite",
                        title: `Event Invite: ${createdEvent.title}`,
                        message: `${inviterName} invited you to "${createdEvent.title}"`,
                        source_type: "event",
                        source_id: eventId,
                        deep_link: `/calendar?event=${eventId}`
                    });
                }
            }
        } catch (notifErr) {
            console.warn("[CalendarController] createEvent notification warning:", notifErr.message);
        }

        return res.status(201).json({
            success: true,
            message: "Event created successfully",
            data: createdEvent
        });
    } catch (err) {
        console.error("[CalendarController] createEvent error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to create event",
            error: err.message
        });
    }
};

exports.getEventById = async (req, res) => {
    try {
        const eventId = parseInt(req.params.id, 10);
        const event = await getCalendarEventById(eventId);

        if (!event) {
            return res.status(404).json({ success: false, message: "Event not found" });
        }

        return res.status(200).json({
            success: true,
            data: event
        });
    } catch (err) {
        console.error("[CalendarController] getEventById error:", err);
        return res.status(500).json({ success: false, message: "Failed to fetch event" });
    }
};

exports.updateEvent = async (req, res) => {
    try {
        const eventId = parseInt(req.params.id, 10);
        const userId = req.user?.id;
        const updates = req.body;
        const { attendees } = updates;

        const prevEvent = await getCalendarEventById(eventId);
        if (updates.start_time !== undefined || updates.end_time !== undefined || updates.is_all_day !== undefined) {
            const nextStart = updates.start_time !== undefined ? updates.start_time : prevEvent?.start_time;
            const nextEnd = updates.end_time !== undefined ? updates.end_time : prevEvent?.end_time;
            const nextAllDay = updates.is_all_day !== undefined ? updates.is_all_day : prevEvent?.is_all_day;
            const timingError = validateEventTiming(nextStart, nextEnd, nextAllDay);
            if (timingError) {
                return res.status(400).json({ success: false, message: timingError });
            }
        }
        const prevUserIds = new Set(
            (prevEvent?.attendees || []).map((a) => (a.user_id ? Number(a.user_id) : null)).filter(Boolean)
        );

        await updateCalendarEvent(eventId, updates);

        if (attendees && Array.isArray(attendees)) {
            await upsertEventAttendees(eventId, attendees);
        }

        const updatedEvent = await getCalendarEventById(eventId);

        if (updatedEvent) {
            const minsBefore =
                updates.reminder_minutes_before !== undefined
                    ? updates.reminder_minutes_before
                    : updatedEvent.reminder_minutes_before;
            await syncEventReminders(updatedEvent, minsBefore);

            try {
                const io = getIO();
                const editorName = req.user?.name || req.user?.username || "A colleague";
                for (const att of updatedEvent.attendees || []) {
                    if (!att.user_id || Number(att.user_id) === Number(userId)) continue;
                    const uid = Number(att.user_id);
                    const isNewInvitee = !prevUserIds.has(uid);
                    await notifyUser({
                        io,
                        organization_id: updatedEvent.organization_id || 1,
                        company_id: updatedEvent.company_id || 1,
                        user_id: uid,
                        type: isNewInvitee ? "calendar_invite" : "calendar_update",
                        title: isNewInvitee
                            ? `Event Invite: ${updatedEvent.title}`
                            : `Event Updated: ${updatedEvent.title}`,
                        message: isNewInvitee
                            ? `${editorName} invited you to "${updatedEvent.title}"`
                            : `${editorName} updated details for "${updatedEvent.title}"`,
                        source_type: "event",
                        source_id: eventId,
                        deep_link: `/calendar?event=${eventId}`
                    });
                }
            } catch (notifErr) {
                console.warn("[CalendarController] updateEvent notification warning:", notifErr.message);
            }
        }

        return res.status(200).json({
            success: true,
            message: "Event updated successfully",
            data: updatedEvent
        });
    } catch (err) {
        console.error("[CalendarController] updateEvent error:", err);
        return res.status(500).json({ success: false, message: "Failed to update event" });
    }
};

exports.deleteEvent = async (req, res) => {
    try {
        const eventId = parseInt(req.params.id, 10);
        await deleteCalendarEvent(eventId);
        await deleteRemindersBySource("calendar", eventId);

        return res.status(200).json({
            success: true,
            message: "Event removed"
        });
    } catch (err) {
        console.error("[CalendarController] deleteEvent error:", err);
        return res.status(500).json({ success: false, message: "Failed to delete event" });
    }
};

exports.respondRSVP = async (req, res) => {
    try {
        const eventId = parseInt(req.params.id, 10);
        const userId = req.user?.id;
        const { status, notes } = req.body;

        const allowed = ['needs_action', 'accepted', 'tentative', 'declined'];
        if (!allowed.includes(status)) {
            return res.status(400).json({ success: false, message: "Invalid RSVP status" });
        }

        await updateRSVPStatus(eventId, userId, status, notes);

        try {
            const evt = await getCalendarEventById(eventId);
            if (evt && evt.creator_id && Number(evt.creator_id) !== Number(userId)) {
                const io = getIO();
                const responderName = req.user?.name || req.user?.username || "An invitee";
                await notifyUser({
                    io,
                    organization_id: evt.organization_id || 1,
                    company_id: evt.company_id || 1,
                    user_id: Number(evt.creator_id),
                    type: "calendar_rsvp",
                    title: `RSVP (${status}): ${evt.title}`,
                    message: `${responderName} marked "${evt.title}" as ${status}`,
                    source_type: "event",
                    source_id: eventId,
                    deep_link: `/calendar?event=${eventId}`
                });
            }
        } catch (notifErr) {
            console.warn("[CalendarController] respondRSVP notification warning:", notifErr.message);
        }

        return res.status(200).json({
            success: true,
            message: "RSVP updated successfully"
        });
    } catch (err) {
        console.error("[CalendarController] respondRSVP error:", err);
        return res.status(500).json({ success: false, message: "Failed to update RSVP" });
    }
};

// 8. Availability & Conflict Check
exports.checkAvailability = async (req, res) => {
    try {
        const organizationId = req.user?.organization_id || 1;
        const companyId = req.user?.company_id || 1;
        const { attendeeUserIds, startTime, endTime } = req.body;

        if (!startTime || !endTime) {
            return res.status(400).json({ success: false, message: "startTime and endTime are required." });
        }

        const result = await checkAvailability({
            organizationId,
            companyId,
            attendeeUserIds: attendeeUserIds || [],
            startTime,
            endTime
        });

        return res.status(200).json({
            success: true,
            data: result
        });
    } catch (err) {
        console.error("[CalendarController] checkAvailability error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to check availability",
            error: err.message
        });
    }
};
