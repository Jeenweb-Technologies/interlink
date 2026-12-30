const jwt = require("jsonwebtoken");
const db = require("../config/db.js");

const {
    createMeeting,
    getMeetingByRoomCode,
    getMeetingById,
    getMeetings,
    isUserAuthorizedForPrivateMeeting,
    getProjectMemberUserIds,
    updateMeeting,
    addOrUpdateParticipant,
    getMeetingParticipants,
    updateParticipantStatus,
    updateParticipantInviteStatus,
    getWhiteboardByMeeting,
    saveWhiteboard,
    getMeetingNotes,
    saveMeetingNotes,
    createRecording,
    getRecordings
} = require("../models/meetingModel.js");

const { createAuditLog, logRequestAudit } = require("../models/auditLogModel.js");
const { notifyUser } = require("../models/notificationModel.js");
const { getIO, clearRoomWhiteboard } = require("../socket.js");
const { resolveSafeEndDate, reconcileMeetingIfStale, reconcileCompanyMeetings } = require("../services/meetingLifecycleService.js");
const uploadConfig = require("../config/uploadConfig.js");
const { persistUploadedFile } = require("../middleware/uploadMiddleware.js");

const INSTANT_DEDUPE_WINDOW_SECONDS = 5;
const inFlightInstantCreates = new Map();

const isAdminUser = (user) => {
    const role = (user?.role || "").toLowerCase();
    return role === "admin" || role === "super_admin" || role === "super admin" || role === "developer";
};

const enforcePrivateMeetingAccess = async (meeting, user, res, customMessage) => {
    if (!meeting?.is_private) return true;
    const allowed = await isUserAuthorizedForPrivateMeeting(meeting, user);
    if (!allowed) {
        res.status(403).json({
            success: false,
            isPrivateRestricted: true,
            message: customMessage || "Access restricted to invited participants and administrators."
        });
        return false;
    }
    return true;
};

// Fallback high-entropy room code generator
const generateRoomCode = () => {
    const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
    const segment = (len) => Array.from({ length: len }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
    return `int-${segment(4)}-${segment(4)}`;
};

// Normalize participant payloads and dispatch DB + Socket Teams-style notifications
const dispatchMeetingInvites = async ({
    meeting,
    inviter,
    participantIds = [],
    participants = [],
    emails = [],
    isInstant = true
}) => {
    if (!meeting || !inviter) return { invitedCount: 0, invitedUsers: [] };

    const rawUserIds = new Set();
    if (Array.isArray(participantIds)) {
        participantIds.forEach((id) => {
            const num = parseInt(id, 10);
            if (!isNaN(num) && num > 0 && num !== Number(inviter.id)) {
                rawUserIds.add(num);
            }
        });
    }

    const externalEmailSet = new Set();
    if (Array.isArray(participants)) {
        participants.forEach((p) => {
            if (p && p.user_id) {
                const num = parseInt(p.user_id, 10);
                if (!isNaN(num) && num > 0 && num !== Number(inviter.id)) {
                    rawUserIds.add(num);
                }
            } else if (p && (p.guest_email || p.email)) {
                const email = String(p.guest_email || p.email).trim().toLowerCase();
                if (email) externalEmailSet.add(email);
            }
        });
    }

    if (Array.isArray(emails)) {
        emails.forEach((em) => {
            const email = String(em || "").trim().toLowerCase();
            if (email) externalEmailSet.add(email);
        });
    }

    const userIds = Array.from(rawUserIds);
    let targetUsers = [];
    if (userIds.length > 0) {
        const placeholders = userIds.map(() => "?").join(",");
        const [rows] = await db.execute(
            `SELECT id, name, username, email FROM users WHERE id IN (${placeholders}) AND active = 1`,
            userIds
        );
        targetUsers = rows;
    }

    const io = getIO();
    const inviterName = inviter.name || inviter.username || "A colleague";

    for (const target of targetUsers) {
        await addOrUpdateParticipant({
            meeting_id: meeting.id,
            user_id: target.id,
            guest_name: target.name || target.username,
            guest_email: target.email || null,
            role: "participant",
            status: "invited",
            invited_by: inviter.id,
            invite_status: "invited"
        });

        await notifyUser({
            io,
            organization_id: meeting.organization_id || 1,
            company_id: meeting.company_id || 1,
            user_id: target.id,
            type: "meeting_invite",
            title: isInstant ? `Join Meeting: ${meeting.title}` : `Meeting Invite: ${meeting.title}`,
            message: `${inviterName} invited you to join "${meeting.title}"`,
            source_type: "meeting",
            source_id: meeting.id,
            deep_link: `/meetings/join/${meeting.room_code}`
        });

        if (io) {
            io.to(`user_${target.id}`).emit("meeting_invite_ring", {
                meetingId: meeting.id,
                roomCode: meeting.room_code,
                title: meeting.title,
                meetingType: meeting.meeting_type,
                inviterId: inviter.id,
                inviterName,
                inviterEmail: inviter.email || null,
                projectId: meeting.project_id || null,
                isInstant: Boolean(isInstant),
                createdAt: new Date().toISOString()
            });
        }
    }

    for (const email of externalEmailSet) {
        await addOrUpdateParticipant({
            meeting_id: meeting.id,
            user_id: null,
            guest_name: email,
            guest_email: email,
            role: "guest",
            status: "invited",
            invited_by: inviter.id,
            invite_status: "invited"
        });
    }

    if (io && (targetUsers.length > 0 || externalEmailSet.size > 0)) {
        const updatedParticipants = await getMeetingParticipants(meeting.id);
        io.to(`meeting_${meeting.room_code}`).emit("meeting_participants_updated", {
            roomCode: meeting.room_code,
            participants: updatedParticipants
        });
    }

    return {
        invitedCount: targetUsers.length + externalEmailSet.size,
        invitedUsers: targetUsers
    };
};

// ─── Instant Meeting Launcher ───────────────────────────────────────
const createInstantMeeting = async (req, res) => {
    try {
        const userId = req.user.id;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const {
            title,
            project_id = null,
            task_id = null,
            is_lobby_enabled = true,
            is_private = true,
            invite_project_members = false,
            participant_ids = [],
            participants = []
        } = req.body;

        const cleanTitle = typeof title === "string" && title.trim()
            ? title.trim()
            : `${req.user.name || req.user.username || "User"}'s Instant Meeting`;

        const parsedProjectId = project_id ? parseInt(project_id, 10) : null;
        const parsedTaskId = task_id ? parseInt(task_id, 10) : null;
        const dedupeKey = `${companyId}:${userId}:${cleanTitle}:${parsedProjectId || ""}:${parsedTaskId || ""}`;

        // Coalesce concurrent identical instant-meeting requests from double-clicks or retries
        if (inFlightInstantCreates.has(dedupeKey)) {
            const existingResult = await inFlightInstantCreates.get(dedupeKey);
            return res.status(200).json({
                success: true,
                message: "Instant meeting created successfully",
                deduplicated: true,
                meeting: existingResult.meeting,
                invitedCount: 0
            });
        }

        const createPromise = (async () => {
            const [recentRows] = await db.execute(
                `SELECT id FROM meetings
                 WHERE company_id = ?
                   AND host_id = ?
                   AND meeting_type = 'instant'
                   AND title = ?
                   AND project_id <=> ?
                   AND task_id <=> ?
                   AND status IN ('scheduled', 'live')
                   AND created_at >= DATE_SUB(NOW(), INTERVAL ? SECOND)
                 ORDER BY id DESC
                 LIMIT 1`,
                [companyId, userId, cleanTitle, parsedProjectId, parsedTaskId, INSTANT_DEDUPE_WINDOW_SECONDS]
            );

            if (recentRows.length > 0) {
                const existingMeeting = await getMeetingById(recentRows[0].id, companyId);
                if (existingMeeting) {
                    return { meeting: existingMeeting, invitedCount: 0, deduplicated: true };
                }
            }

            const roomCode = generateRoomCode();
            const privateFlag = Boolean(is_private || invite_project_members);

            let finalParticipantIds = Array.isArray(participant_ids) ? [...participant_ids] : [];
            if (parsedProjectId && invite_project_members) {
                const projectUserIds = await getProjectMemberUserIds(parsedProjectId);
                finalParticipantIds = Array.from(new Set([...finalParticipantIds, ...projectUserIds]));
            }

            const meetingId = await createMeeting({
                organization_id: organizationId,
                company_id: companyId,
                project_id: parsedProjectId,
                task_id: parsedTaskId,
                room_code: roomCode,
                title: cleanTitle,
                meeting_type: "instant",
                host_id: userId,
                status: "scheduled",
                is_lobby_enabled: privateFlag ? true : (is_lobby_enabled === undefined ? true : Boolean(is_lobby_enabled)),
                is_recording_allowed: true,
                is_guest_allowed: privateFlag ? false : true,
                is_private: privateFlag
            });

            // Register host as participant (admitted to lobby/prep; transitions to live upon token generation)
            await addOrUpdateParticipant({
                meeting_id: meetingId,
                user_id: userId,
                role: "host",
                status: "waiting_room"
            });

            const meeting = await getMeetingById(meetingId, companyId);

            // Dispatch invites & Teams-style call rings to selected participants
            const { invitedCount } = await dispatchMeetingInvites({
                meeting,
                inviter: req.user,
                participantIds: finalParticipantIds,
                participants,
                isInstant: true
            });

            // Audit log
            await createAuditLog(
                userId,
                req.user.name || req.user.username,
                req.headers["x-device-id"] || null,
                "meetings",
                "CREATE_INSTANT",
                null,
                { meetingId, roomCode, title: cleanTitle, invitedCount },
                null,
                companyId
            );

            return { meeting, invitedCount, deduplicated: false };
        })();

        inFlightInstantCreates.set(dedupeKey, createPromise);
        let result;
        try {
            result = await createPromise;
        } finally {
            if (inFlightInstantCreates.get(dedupeKey) === createPromise) {
                inFlightInstantCreates.delete(dedupeKey);
            }
        }

        return res.status(result.deduplicated ? 200 : 201).json({
            success: true,
            message: "Instant meeting created successfully",
            ...(result.deduplicated ? { deduplicated: true } : {}),
            meeting: result.meeting,
            invitedCount: result.invitedCount
        });
    } catch (error) {
        console.error("createInstantMeeting error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

// ─── Schedule Meeting ───────────────────────────────────────────────
const scheduleMeeting = async (req, res) => {
    try {
        const userId = req.user.id;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;

        const {
            title,
            description,
            project_id,
            task_id,
            scheduled_start,
            scheduled_end,
            is_lobby_enabled = true,
            is_recording_allowed = false,
            is_guest_allowed = false,
            is_private = true,
            passcode = null,
            participant_ids = [],
            participants = []
        } = req.body;

        if (!title || !scheduled_start) {
            return res.status(400).json({
                success: false,
                message: "Meeting title and scheduled start time are required."
            });
        }

        const parsedStart = new Date(scheduled_start);
        if (Number.isNaN(parsedStart.getTime())) {
            return res.status(400).json({
                success: false,
                message: "Invalid scheduled start time."
            });
        }

        let parsedEnd = null;
        if (scheduled_end) {
            parsedEnd = new Date(scheduled_end);
            if (Number.isNaN(parsedEnd.getTime())) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid scheduled end time."
                });
            }
            if (parsedEnd.getTime() <= parsedStart.getTime()) {
                return res.status(400).json({
                    success: false,
                    message: "Scheduled end time must be after start time."
                });
            }
        }

        const normalizedPasscode =
            passcode !== null && passcode !== undefined && String(passcode).trim() !== ""
                ? String(passcode).trim()
                : null;
        if (normalizedPasscode !== null && !/^\d{4,8}$/.test(normalizedPasscode)) {
            return res.status(400).json({
                success: false,
                message: "Meeting passcode must be 4 to 8 digits."
            });
        }

        const roomCode = generateRoomCode();
        const privateFlag = Boolean(is_private);

        const meetingId = await createMeeting({
            organization_id: organizationId,
            company_id: companyId,
            project_id: project_id ? parseInt(project_id, 10) : null,
            task_id: task_id ? parseInt(task_id, 10) : null,
            room_code: roomCode,
            title,
            description,
            meeting_type: "scheduled",
            host_id: userId,
            scheduled_start: parsedStart,
            scheduled_end: parsedEnd,
            status: "scheduled",
            is_lobby_enabled: Boolean(is_lobby_enabled),
            is_recording_allowed: Boolean(is_recording_allowed),
            is_guest_allowed: privateFlag ? false : Boolean(is_guest_allowed),
            is_private: privateFlag,
            passcode: normalizedPasscode
        });

        await addOrUpdateParticipant({
            meeting_id: meetingId,
            user_id: userId,
            role: "host",
            status: "admitted"
        });

        const meeting = await getMeetingById(meetingId, companyId);

        const { invitedCount } = await dispatchMeetingInvites({
            meeting,
            inviter: req.user,
            participantIds: participant_ids,
            participants,
            isInstant: false
        });

        await logRequestAudit(req, "Meetings", "created_scheduled", null, {
            meetingId,
            roomCode,
            title,
            scheduled_start: parsedStart,
            invitedCount
        });

        return res.status(201).json({
            success: true,
            message: "Meeting scheduled successfully",
            meeting,
            invitedCount
        });
    } catch (error) {
        console.error("scheduleMeeting error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

// ─── List Meetings (Company Scoped) ─────────────────────────────────
const listMeetings = async (req, res) => {
    try {
        const companyId = req.user.company_id || 1;
        const { status, project_id, task_id, search } = req.query;

        // Auto-reconcile stale Green Room, expired scheduled, and orphan live meetings
        const io = getIO();
        try {
            await reconcileCompanyMeetings(companyId, io, clearRoomWhiteboard);
        } catch (reconErr) {
            console.warn("Meeting auto-reconciliation notice:", reconErr.message);
        }

        const meetings = await getMeetings(companyId, {
            status,
            project_id: project_id ? parseInt(project_id, 10) : null,
            task_id: task_id ? parseInt(task_id, 10) : null,
            search,
            userId: req.user.id,
            isAdmin: isAdminUser(req.user)
        });

        return res.json({
            success: true,
            meetings
        });
    } catch (error) {
        console.error("listMeetings error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

// ─── Get Meeting Details ────────────────────────────────────────────
const getMeetingDetails = async (req, res) => {
    try {
        const { roomCode } = req.params;
        const rawMeeting = await getMeetingByRoomCode(roomCode);

        if (!rawMeeting) {
            return res.status(404).json({ success: false, message: "Meeting room not found" });
        }

        const { meeting } = await reconcileMeetingIfStale(rawMeeting, getIO(), clearRoomWhiteboard);

        if (meeting.is_private) {
            const allowed = await isUserAuthorizedForPrivateMeeting(meeting, req.user);
            if (!allowed) {
                return res.status(403).json({
                    success: false,
                    isPrivateRestricted: true,
                    message: "This is a private meeting. Only invited participants and administrators can access it."
                });
            }
        }

        const participants = await getMeetingParticipants(meeting.id);
        const whiteboard = await getWhiteboardByMeeting(meeting.id);
        const notes = await getMeetingNotes(meeting.id);

        return res.json({
            success: true,
            meeting,
            participants,
            whiteboard,
            notes
        });
    } catch (error) {
        console.error("getMeetingDetails error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

// ─── Generate Meeting Room Token ────────────────────────────────────
const generateMeetingToken = async (req, res) => {
    try {
        const { roomCode } = req.params;
        const { guest_name, guest_email, passcode } = req.body;

        const rawMeeting = await getMeetingByRoomCode(roomCode);
        if (!rawMeeting) {
            return res.status(404).json({ success: false, message: "Meeting not found" });
        }

        const { meeting } = await reconcileMeetingIfStale(rawMeeting, getIO(), clearRoomWhiteboard);

        if (meeting.status === "ended" || meeting.status === "cancelled") {
            return res.status(200).json({
                success: false,
                status: "ended",
                message: "This meeting has concluded."
            });
        }

        const user = req.user || null;
        const isHost = user && user.id === meeting.host_id;

        // Enforce Private (Invite-Only) Meeting Access
        if (meeting.is_private) {
            const allowed = await isUserAuthorizedForPrivateMeeting(meeting, user);
            if (!allowed) {
                return res.status(403).json({
                    success: false,
                    isPrivateRestricted: true,
                    message: "Access restricted: Only invited participants and administrators can join this private meeting."
                });
            }
        }

        // Check passcode if protected and participant is not host
        if (meeting.passcode && !isHost) {
            if (passcode !== meeting.passcode) {
                return res.status(401).json({
                    success: false,
                    requiresPasscode: true,
                    message: "Invalid meeting passcode"
                });
            }
        }

        // Verify company isolation for authenticated non-guests
        if (user && user.company_id && meeting.company_id && user.company_id !== meeting.company_id && !meeting.is_guest_allowed) {
            return res.status(403).json({
                success: false,
                message: "Access restricted: This meeting belongs to another company workspace."
            });
        }

        const role = isHost ? "host" : (user ? "participant" : "guest");
        const displayName = user?.name || user?.username || guest_name || "Guest";
        const identity = user?.id ? `user_${user.id}` : `guest_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

        const participants = await getMeetingParticipants(meeting.id);
        const currentParticipant = participants.find(p =>
            (user && p.user_id === user.id) ||
            (guest_email && p.guest_email === guest_email) ||
            (guest_name && p.guest_name === guest_name)
        );
        const isInvitedParticipant = Boolean(
            currentParticipant && (
                currentParticipant.status === "invited" ||
                currentParticipant.invite_status === "invited" ||
                currentParticipant.invite_status === "accepted" ||
                currentParticipant.invited_by
            )
        );

        // Check waiting room status if lobby is enabled and user is not host or explicitly invited
        if (meeting.is_lobby_enabled && !isHost && !isInvitedParticipant) {
            if (!currentParticipant || currentParticipant.status === "waiting_room") {
                let partId = currentParticipant ? currentParticipant.id : null;
                // Participant must wait in the lobby
                if (!currentParticipant) {
                    const added = await addOrUpdateParticipant({
                        meeting_id: meeting.id,
                        user_id: user?.id || null,
                        guest_name: displayName,
                        guest_email: user?.email || guest_email || null,
                        role,
                        status: "waiting_room"
                    });
                    partId = added.id;
                }

                // Notify host via Socket.IO
                const io = getIO();
                if (io) {
                    io.to(`meeting_${meeting.room_code}`).emit("lobby_updated", {
                        meetingId: meeting.id,
                        participantId: partId,
                        id: partId,
                        name: displayName,
                        display_name: displayName,
                        email: user?.email || guest_email,
                        role,
                        status: "waiting_room"
                    });
                }

                return res.json({
                    success: true,
                    status: "waiting_room",
                    participantId: partId,
                    message: "Please wait, the host will let you in shortly.",
                    meeting: {
                        id: meeting.id,
                        title: meeting.title,
                        room_code: meeting.room_code,
                        host_name: meeting.host_name
                    }
                });
            } else if (currentParticipant.status === "rejected") {
                return res.status(403).json({
                    success: false,
                    status: "rejected",
                    message: "The host has declined your request to join this meeting."
                });
            }
        }

        // Mark as admitted
        await addOrUpdateParticipant({
            meeting_id: meeting.id,
            user_id: user?.id || null,
            guest_name: displayName,
            guest_email: user?.email || guest_email || null,
            role,
            status: "admitted",
            invite_status: isInvitedParticipant ? "accepted" : undefined
        });

        const io = getIO();
        if (io) {
            const refreshedParticipants = await getMeetingParticipants(meeting.id);
            io.to(`meeting_${meeting.room_code}`).emit("meeting_participants_updated", {
                roomCode: meeting.room_code,
                participants: refreshedParticipants
            });
        }

        // Update meeting status to 'live' if currently scheduled
        if (meeting.status === "scheduled") {
            await updateMeeting(meeting.id, { status: "live" });
        }

        // Generate signed meeting session token
        const meetingToken = jwt.sign(
            {
                sub: identity,
                name: displayName,
                room: meeting.room_code,
                metadata: {
                    userId: user?.id || null,
                    role,
                    isHost,
                    companyId: meeting.company_id,
                    avatar: user?.avatar || null
                }
            },
            process.env.JWT_SECRET,
            { expiresIn: "4h" }
        );

        return res.json({
            success: true,
            status: "admitted",
            token: meetingToken,
            participant: {
                identity,
                name: displayName,
                role,
                isHost
            },
            meeting: {
                id: meeting.id,
                title: meeting.title,
                room_code: meeting.room_code,
                host_id: meeting.host_id,
                host_name: meeting.host_name,
                project_id: meeting.project_id,
                task_id: meeting.task_id,
                is_recording_allowed: Boolean(meeting.is_recording_allowed),
                is_lobby_enabled: Boolean(meeting.is_lobby_enabled)
            }
        });
    } catch (error) {
        console.error("generateMeetingToken error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

// ─── Lobby / Waiting Room: Join Lobby Queue ─────────────────────────
const joinLobby = async (req, res) => {
    try {
        const { roomCode } = req.params;
        const { guest_name, guest_email } = req.body;

        const rawMeeting = await getMeetingByRoomCode(roomCode);
        if (!rawMeeting) {
            return res.status(404).json({ success: false, message: "Meeting not found" });
        }

        const { meeting } = await reconcileMeetingIfStale(rawMeeting, getIO(), clearRoomWhiteboard);

        if (meeting.status === "ended" || meeting.status === "cancelled") {
            return res.status(200).json({
                success: false,
                status: "ended",
                message: "This meeting has concluded."
            });
        }

        const user = req.user || null;
        if (meeting.is_private) {
            const allowed = await isUserAuthorizedForPrivateMeeting(meeting, user);
            if (!allowed) {
                return res.status(403).json({
                    success: false,
                    isPrivateRestricted: true,
                    message: "Access restricted: This is a private meeting for invited participants and administrators only."
                });
            }
        }
        const displayName = user?.name || guest_name || "Guest";

        const participant = await addOrUpdateParticipant({
            meeting_id: meeting.id,
            user_id: user?.id || null,
            guest_name: displayName,
            guest_email: user?.email || guest_email || null,
            role: "participant",
            status: "waiting_room"
        });

        // Broadcast to host in room
        const io = getIO();
        if (io) {
            io.to(`meeting_${meeting.room_code}`).emit("lobby_updated", {
                meetingId: meeting.id,
                participantId: participant.id,
                name: displayName,
                email: user?.email || guest_email,
                status: "waiting_room"
            });
        }

        return res.json({
            success: true,
            status: "waiting_room",
            participantId: participant.id,
            message: "Enqueued in waiting room"
        });
    } catch (error) {
        console.error("joinLobby error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

// ─── Host Actions: Admit / Deny Participant ─────────────────────────
const admitParticipant = async (req, res) => {
    try {
        const { roomCode, participantId } = req.params;
        const meeting = await getMeetingByRoomCode(roomCode);

        if (!meeting) {
            return res.status(404).json({ success: false, message: "Meeting not found" });
        }

        // Host verification
        if (req.user && req.user.id !== meeting.host_id && req.user.role !== "admin") {
            return res.status(403).json({ success: false, message: "Only the host can admit participants." });
        }

        await updateParticipantStatus(participantId, "admitted");

        const io = getIO();
        if (io) {
            const payload = {
                participantId: parseInt(participantId, 10),
                roomCode
            };
            io.to(`meeting_${meeting.room_code}`).emit("participant_admitted", payload);
            io.to(`lobby_${meeting.room_code}`).emit("participant_admitted", payload);
        }

        return res.json({ success: true, message: "Participant admitted" });
    } catch (error) {
        console.error("admitParticipant error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

const denyParticipant = async (req, res) => {
    try {
        const { roomCode, participantId } = req.params;
        const meeting = await getMeetingByRoomCode(roomCode);

        if (!meeting) {
            return res.status(404).json({ success: false, message: "Meeting not found" });
        }

        if (req.user && req.user.id !== meeting.host_id && req.user.role !== "admin") {
            return res.status(403).json({ success: false, message: "Only the host can deny participants." });
        }

        await updateParticipantStatus(participantId, "rejected");

        const io = getIO();
        if (io) {
            const payload = {
                participantId: parseInt(participantId, 10),
                roomCode
            };
            io.to(`meeting_${meeting.room_code}`).emit("participant_rejected", payload);
            io.to(`lobby_${meeting.room_code}`).emit("participant_rejected", payload);
        }

        return res.json({ success: true, message: "Participant denied entry" });
    } catch (error) {
        console.error("denyParticipant error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

// ─── Invite Participants Inside Active Meeting ──────────────────────
const inviteParticipants = async (req, res) => {
    try {
        const { roomCode } = req.params;
        const { user_ids = [], participants = [], emails = [] } = req.body;

        const meeting = await getMeetingByRoomCode(roomCode);
        if (!meeting) {
            return res.status(404).json({ success: false, message: "Meeting not found" });
        }

        if (meeting.status === "ended" || meeting.status === "cancelled") {
            return res.status(400).json({ success: false, message: "Cannot invite participants to an ended meeting." });
        }

        if (req.user.company_id && meeting.company_id && Number(req.user.company_id) !== Number(meeting.company_id)) {
            return res.status(403).json({ success: false, message: "Workspace access denied." });
        }

        if (meeting.is_private) {
            const allowed = await isUserAuthorizedForPrivateMeeting(meeting, req.user);
            if (!allowed) {
                return res.status(403).json({
                    success: false,
                    message: "Only invited participants, the host, or an admin can invite others to a private meeting."
                });
            }
        }

        const { invitedCount } = await dispatchMeetingInvites({
            meeting,
            inviter: req.user,
            participantIds: user_ids,
            participants,
            emails,
            isInstant: true
        });

        const updatedParticipants = await getMeetingParticipants(meeting.id);

        return res.json({
            success: true,
            message: invitedCount > 0 ? `Invited ${invitedCount} participant${invitedCount > 1 ? "s" : ""}` : "No new participants invited",
            invitedCount,
            participants: updatedParticipants
        });
    } catch (error) {
        console.error("inviteParticipants error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

// ─── Respond to Teams-Style Meeting Invite (Accept / Decline) ────────
const respondToInvite = async (req, res) => {
    try {
        const { roomCode } = req.params;
        const { response } = req.body; // 'accepted' | 'declined'
        const normalized = response === "declined" ? "declined" : "accepted";

        const meeting = await getMeetingByRoomCode(roomCode);
        if (!meeting) {
            return res.status(404).json({ success: false, message: "Meeting not found" });
        }

        await updateParticipantInviteStatus(meeting.id, req.user.id, normalized);
        const updatedParticipants = await getMeetingParticipants(meeting.id);

        const io = getIO();
        if (io) {
            const payload = {
                roomCode: meeting.room_code,
                meetingId: meeting.id,
                userId: req.user.id,
                userName: req.user.name || req.user.username || "Participant",
                response: normalized
            };
            io.to(`meeting_${meeting.room_code}`).emit("meeting_invite_responded", payload);
            io.to(`user_${meeting.host_id}`).emit("meeting_invite_responded", payload);
            io.to(`meeting_${meeting.room_code}`).emit("meeting_participants_updated", {
                roomCode: meeting.room_code,
                participants: updatedParticipants
            });
        }

        return res.json({
            success: true,
            response: normalized,
            participants: updatedParticipants
        });
    } catch (error) {
        console.error("respondToInvite error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

// ─── Cancel Meeting ──────────────────────────────────────────────────
const cancelMeeting = async (req, res) => {
    try {
        const { roomCode } = req.params;
        const meeting = await getMeetingByRoomCode(roomCode);

        if (!meeting) {
            return res.status(404).json({ success: false, message: "Meeting not found" });
        }

        if (req.user.id !== meeting.host_id && req.user.role !== "admin") {
            return res.status(403).json({ success: false, message: "Only the host can cancel the meeting." });
        }

        const participants = await getMeetingParticipants(meeting.id);
        await updateMeeting(meeting.id, { status: "cancelled", scheduled_end: resolveSafeEndDate(meeting) });
        if (clearRoomWhiteboard) clearRoomWhiteboard(roomCode);

        const io = getIO();
        if (io) {
            io.to(`meeting_${meeting.room_code}`).emit("meeting_ended", {
                meetingId: meeting.id,
                roomCode
            });
            io.to(`lobby_${meeting.room_code}`).emit("meeting_ended", {
                meetingId: meeting.id,
                roomCode
            });
            participants.forEach((p) => {
                if (p.user_id) {
                    io.to(`user_${p.user_id}`).emit("meeting_invite_cancelled", {
                        meetingId: meeting.id,
                        roomCode
                    });
                }
            });
        }

        await logRequestAudit(
            req,
            "Meetings",
            "cancelled",
            { status: meeting.status },
            { meetingId: meeting.id, roomCode, title: meeting.title, status: "cancelled" },
            { companyId: meeting.company_id, organizationId: meeting.organization_id }
        );

        return res.json({ success: true, message: "Meeting cancelled successfully" });
    } catch (error) {
        console.error("cancelMeeting error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

// ─── End Meeting ────────────────────────────────────────────────────
const endMeetingSession = async (req, res) => {
    try {
        const { roomCode } = req.params;
        const meeting = await getMeetingByRoomCode(roomCode);

        if (!meeting) {
            return res.status(404).json({ success: false, message: "Meeting not found" });
        }

        if (req.user.id !== meeting.host_id && req.user.role !== "admin") {
            return res.status(403).json({ success: false, message: "Only the host can end the meeting." });
        }

        const participants = await getMeetingParticipants(meeting.id);
        await updateMeeting(meeting.id, { status: "ended", scheduled_end: resolveSafeEndDate(meeting) });
        if (clearRoomWhiteboard) clearRoomWhiteboard(roomCode);

        const io = getIO();
        if (io) {
            io.to(`meeting_${meeting.room_code}`).emit("meeting_ended", {
                meetingId: meeting.id,
                roomCode
            });
            participants.forEach((p) => {
                if (p.user_id) {
                    io.to(`user_${p.user_id}`).emit("meeting_invite_cancelled", {
                        meetingId: meeting.id,
                        roomCode
                    });
                }
            });
        }

        await logRequestAudit(
            req,
            "Meetings",
            "ended",
            { status: meeting.status },
            { meetingId: meeting.id, roomCode, title: meeting.title, status: "ended" },
            { companyId: meeting.company_id, organizationId: meeting.organization_id }
        );

        return res.json({ success: true, message: "Meeting ended successfully" });
    } catch (error) {
        console.error("endMeetingSession error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

// ─── Whiteboard State & Save to Project ──────────────────────────────
const getMeetingWhiteboard = async (req, res) => {
    try {
        const { meetingId } = req.params;
        const meeting = await getMeetingById(meetingId);
        if (meeting?.is_private) {
            const allowed = await isUserAuthorizedForPrivateMeeting(meeting, req.user);
            if (!allowed) {
                return res.status(403).json({ success: false, message: "Access restricted to private meeting participants and administrators." });
            }
        }
        const whiteboard = await getWhiteboardByMeeting(meetingId);
        return res.json({ success: true, whiteboard });
    } catch (error) {
        console.error("getMeetingWhiteboard error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

const saveMeetingWhiteboard = async (req, res) => {
    try {
        const { meetingId } = req.params;
        const { canvas_data, thumbnail_url, title, project_id } = req.body;

        const meeting = await getMeetingById(meetingId);
        if (!meeting) {
            return res.status(404).json({ success: false, message: "Meeting not found" });
        }
        if (!(await enforcePrivateMeetingAccess(meeting, req.user, res))) return;

        const wbId = await saveWhiteboard({
            meeting_id: parseInt(meetingId, 10),
            organization_id: meeting.organization_id,
            company_id: meeting.company_id,
            project_id: project_id ? parseInt(project_id, 10) : meeting.project_id,
            title: title || `${meeting.title} - Whiteboard`,
            canvas_data: typeof canvas_data === "object" ? JSON.stringify(canvas_data) : canvas_data,
            thumbnail_url
        });

        // Broadcast to whiteboard peers via Socket.IO
        const io = getIO();
        if (io) {
            io.to(`meeting_${meeting.room_code}`).emit("whiteboard_saved", {
                whiteboardId: wbId,
                title: title || `${meeting.title} - Whiteboard`,
                savedAt: new Date()
            });
        }

        return res.json({
            success: true,
            message: "Whiteboard saved successfully",
            whiteboardId: wbId
        });
    } catch (error) {
        console.error("saveMeetingWhiteboard error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

const uploadWhiteboardImage = async (req, res) => {
    try {
        const { meetingId } = req.params;
        const meeting = await getMeetingById(meetingId);
        if (!meeting) {
            return res.status(404).json({ success: false, message: "Meeting not found" });
        }
        if (!(await enforcePrivateMeetingAccess(meeting, req.user, res))) return;
        if (!req.file) {
            return res.status(400).json({ success: false, message: "No image file uploaded" });
        }

        const stored = await persistUploadedFile(req, req.file, "public");
        const imagePath = `/uploads/${stored.key}`;
        return res.status(201).json({
            success: true,
            imagePath,
            imageUrl: uploadConfig.getFileUrl(stored.key, req),
            filename: req.file.originalname
        });
    } catch (error) {
        console.error("uploadWhiteboardImage error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

// ─── Meeting Notes & Action Items ───────────────────────────────────
const getNotes = async (req, res) => {
    try {
        const { meetingId } = req.params;
        const meeting = await getMeetingById(meetingId);
        if (meeting?.is_private) {
            const allowed = await isUserAuthorizedForPrivateMeeting(meeting, req.user);
            if (!allowed) {
                return res.status(403).json({ success: false, message: "Access restricted to private meeting participants and administrators." });
            }
        }
        const notes = await getMeetingNotes(meetingId);
        return res.json({ success: true, notes });
    } catch (error) {
        console.error("getNotes error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

const saveNotes = async (req, res) => {
    try {
        const { meetingId } = req.params;
        const { notes_content, ai_summary, action_items } = req.body;
        const userId = req.user.id;

        const meeting = await getMeetingById(meetingId);
        if (!meeting) {
            return res.status(404).json({ success: false, message: "Meeting not found" });
        }
        if (!(await enforcePrivateMeetingAccess(meeting, req.user, res))) return;

        const notesId = await saveMeetingNotes({
            meeting_id: parseInt(meetingId, 10),
            author_id: userId,
            notes_content,
            ai_summary,
            action_items
        });

        const io = getIO();
        if (io) {
            io.to(`meeting_${meeting.room_code}`).emit("notes_updated", {
                meetingId,
                notes_content,
                action_items,
                updatedBy: req.user.name || "User"
            });
        }

        return res.json({
            success: true,
            message: "Meeting notes saved successfully",
            notesId
        });
    } catch (error) {
        console.error("saveNotes error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

// ─── Post-Meeting Summary & Archive ─────────────────────────────────
const getMeetingSummary = async (req, res) => {
    try {
        const { id } = req.params;
        const companyId = req.user.company_id || 1;

        const meeting = await getMeetingById(id, companyId);
        if (!meeting) {
            return res.status(404).json({ success: false, message: "Meeting not found" });
        }

        if (!(await enforcePrivateMeetingAccess(
            meeting,
            req.user,
            res,
            "Access restricted: This private meeting summary is visible only to invited participants and administrators."
        ))) {
            return;
        }

        const participants = await getMeetingParticipants(meeting.id);
        const whiteboard = await getWhiteboardByMeeting(meeting.id);
        const notes = await getMeetingNotes(meeting.id);
        const recordings = await getRecordings(meeting.id);

        return res.json({
            success: true,
            summary: {
                meeting,
                participants,
                whiteboard,
                notes,
                recordings
            }
        });
    } catch (error) {
        console.error("getMeetingSummary error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

// ─── Recordings ─────────────────────────────────────────────────────
const recordMeeting = async (req, res) => {
    try {
        const { meetingId } = req.params;
        const { file_url, file_size_bytes, duration_seconds } = req.body;
        const userId = req.user.id;

        const meeting = await getMeetingById(meetingId);
        if (!meeting) {
            return res.status(404).json({ success: false, message: "Meeting not found" });
        }
        if (!(await enforcePrivateMeetingAccess(meeting, req.user, res))) return;

        const parsedDuration = Number(duration_seconds);
        const safeDuration =
            Number.isFinite(parsedDuration) && parsedDuration >= 0 && parsedDuration <= 86400
                ? Math.round(parsedDuration)
                : 0;

        const recId = await createRecording({
            meeting_id: parseInt(meetingId, 10),
            organization_id: meeting.organization_id,
            company_id: meeting.company_id,
            file_url,
            file_size_bytes: file_size_bytes || 0,
            duration_seconds: safeDuration,
            recorded_by: userId
        });

        await logRequestAudit(
            req,
            "Meetings",
            "recording_saved",
            null,
            { meetingId: meeting.id, recordingId: recId, duration_seconds: safeDuration },
            { companyId: meeting.company_id, organizationId: meeting.organization_id }
        );

        return res.status(201).json({
            success: true,
            message: "Recording registered successfully",
            recordingId: recId
        });
    } catch (error) {
        console.error("recordMeeting error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

module.exports = {
    createInstantMeeting,
    scheduleMeeting,
    listMeetings,
    getMeetingDetails,
    generateMeetingToken,
    joinLobby,
    admitParticipant,
    denyParticipant,
    inviteParticipants,
    respondToInvite,
    cancelMeeting,
    endMeetingSession,
    getMeetingWhiteboard,
    saveMeetingWhiteboard,
    uploadWhiteboardImage,
    getNotes,
    saveNotes,
    getMeetingSummary,
    recordMeeting
};
