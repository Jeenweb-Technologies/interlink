const db = require("../config/db.js");
const { getMeetingParticipants, updateMeeting } = require("../models/meetingModel.js");

const INSTANT_EMPTY_GREEN_ROOM_GRACE_MS = 2 * 60 * 1000; // 2 min when nobody is in live room or Green Room
const INSTANT_MAX_GREEN_ROOM_MS = 30 * 60 * 1000; // 30 min max unstarted instant meeting window
const LIVE_EMPTY_ROOM_GRACE_MS = 30 * 1000; // 30s grace for empty live room
const SCHEDULED_LOBBY_GRACE_MS = 15 * 60 * 1000; // 15 min grace if lobby sockets lingered past scheduled_end
const DEFAULT_SCHEDULED_DURATION_MS = 60 * 60 * 1000; // 60 min fallback if scheduled_end is null
const SWEEP_INTERVAL_MS = 60 * 1000;

let lastSweepAt = 0;

const parseTimestampMs = (value) => {
    if (!value) return null;
    const ms = new Date(value).getTime();
    return Number.isFinite(ms) ? ms : null;
};

/**
 * Clamp a meeting end timestamp so it is never earlier than the meeting's start time.
 */
const resolveSafeEndDate = (meeting, candidateEnd = new Date()) => {
    const candidateMs = parseTimestampMs(candidateEnd) ?? Date.now();
    const startMs = parseTimestampMs(meeting?.scheduled_start) ?? parseTimestampMs(meeting?.created_at);
    if (startMs !== null && candidateMs < startMs) {
        return new Date(startMs);
    }
    return new Date(candidateMs);
};

const getScheduledWindowEndMs = (meeting) => {
    const endMs = parseTimestampMs(meeting?.scheduled_end);
    if (endMs !== null) return endMs;
    const startMs = parseTimestampMs(meeting?.scheduled_start);
    if (startMs !== null) return startMs + DEFAULT_SCHEDULED_DURATION_MS;
    return null;
};

const getSocketRoomOccupancy = (io, roomCode) => {
    const rooms = io?.sockets?.adapter?.rooms;
    if (!rooms || !roomCode) {
        return { hasAdapter: false, liveSockets: 0, lobbySockets: 0 };
    }
    return {
        hasAdapter: true,
        liveSockets: rooms.get(`meeting_${roomCode}`)?.size || 0,
        lobbySockets: rooms.get(`lobby_${roomCode}`)?.size || 0
    };
};

const resolveAdmittedCount = async (meeting) => {
    if (meeting.active_participants_count !== undefined && meeting.active_participants_count !== null) {
        return Number(meeting.active_participants_count) || 0;
    }
    const [rows] = await db.execute(
        "SELECT COUNT(*) AS cnt FROM meeting_participants WHERE meeting_id = ? AND status = 'admitted'",
        [meeting.id]
    );
    return Number(rows[0]?.cnt || 0);
};

const hasSocketTimedOut = (hasAdapter, nowMs, lastActivityMs, graceMs) => {
    return hasAdapter && nowMs - lastActivityMs > graceMs;
};

const evaluateStaleTransition = async (meeting, io, nowMs = Date.now()) => {
    if (!meeting || meeting.status === "ended" || meeting.status === "cancelled") {
        return null;
    }

    const { hasAdapter, liveSockets, lobbySockets } = getSocketRoomOccupancy(io, meeting.room_code);
    const createdMs = parseTimestampMs(meeting.created_at) ?? nowMs;
    const updatedMs = parseTimestampMs(meeting.updated_at) ?? createdMs;
    const lastActivityMs = Math.max(createdMs, updatedMs);
    const windowEndMs = getScheduledWindowEndMs(meeting);

    if (meeting.status === "live") {
        if (hasAdapter && liveSockets > 0) {
            return null;
        }
        const emptyTooLong = hasSocketTimedOut(hasAdapter, nowMs, lastActivityMs, LIVE_EMPTY_ROOM_GRACE_MS);
        const pastScheduledWindow = windowEndMs !== null && nowMs > windowEndMs;
        if (!emptyTooLong && !pastScheduledWindow) {
            return null;
        }

        const admittedCount = await resolveAdmittedCount(meeting);
        const nextStatus = meeting.meeting_type === "instant" && admittedCount === 0 ? "cancelled" : "ended";
        let nextEndMs = parseTimestampMs(meeting.scheduled_end);
        if (nextEndMs === null) {
            nextEndMs = pastScheduledWindow
                ? windowEndMs
                : Math.min(nowMs, lastActivityMs + LIVE_EMPTY_ROOM_GRACE_MS);
        }
        return { status: nextStatus, scheduled_end: resolveSafeEndDate(meeting, nextEndMs) };
    }

    if (meeting.status === "scheduled") {
        if (meeting.meeting_type === "instant") {
            const pastExplicitEnd = windowEndMs !== null && nowMs > windowEndMs;
            const emptyGreenRoomExpired =
                hasAdapter &&
                liveSockets === 0 &&
                lobbySockets === 0 &&
                nowMs - lastActivityMs > INSTANT_EMPTY_GREEN_ROOM_GRACE_MS;
            const maxWindowExpired = nowMs - lastActivityMs > INSTANT_MAX_GREEN_ROOM_MS;

            if (!pastExplicitEnd && !emptyGreenRoomExpired && !maxWindowExpired) {
                return null;
            }

            let nextEndMs = parseTimestampMs(meeting.scheduled_end);
            if (nextEndMs === null) {
                if (pastExplicitEnd) {
                    nextEndMs = windowEndMs;
                } else if (emptyGreenRoomExpired) {
                    nextEndMs = Math.min(nowMs, lastActivityMs + INSTANT_EMPTY_GREEN_ROOM_GRACE_MS);
                } else {
                    nextEndMs = Math.min(nowMs, lastActivityMs + INSTANT_MAX_GREEN_ROOM_MS);
                }
            }

            return {
                status: "ended",
                scheduled_end: resolveSafeEndDate(meeting, nextEndMs)
            };
        }

        // Scheduled meeting_type === "scheduled": expire once its scheduled window passes without active peers
        if (windowEndMs !== null && nowMs > windowEndMs && liveSockets === 0) {
            if (lobbySockets === 0 || nowMs > windowEndMs + SCHEDULED_LOBBY_GRACE_MS) {
                const nextEndMs = parseTimestampMs(meeting.scheduled_end) ?? windowEndMs;
                return {
                    status: "ended",
                    scheduled_end: resolveSafeEndDate(meeting, nextEndMs)
                };
            }
        }
    }

    return null;
};

const notifyMeetingClosed = async (meeting, io, clearRoomWhiteboard = null) => {
    if (typeof clearRoomWhiteboard === "function" && meeting.room_code) {
        clearRoomWhiteboard(meeting.room_code);
    }
    if (!io || !meeting.room_code) return;

    const payload = {
        meetingId: meeting.id,
        roomCode: meeting.room_code
    };
    io.to(`meeting_${meeting.room_code}`).emit("meeting_ended", payload);
    io.to(`lobby_${meeting.room_code}`).emit("meeting_ended", payload);

    try {
        const participants = await getMeetingParticipants(meeting.id);
        for (const p of participants) {
            if (p.user_id) {
                io.to(`user_${p.user_id}`).emit("meeting_invite_cancelled", payload);
            }
        }
    } catch (_) {}
};

/**
 * Reconcile a single meeting if it is stale or past its scheduled window.
 * Returns the updated meeting object when modified.
 */
const reconcileMeetingIfStale = async (meeting, io = null, clearRoomWhiteboard = null) => {
    const transition = await evaluateStaleTransition(meeting, io);
    if (!transition) {
        return { changed: false, meeting };
    }

    await updateMeeting(meeting.id, transition);
    await notifyMeetingClosed(meeting, io, clearRoomWhiteboard);

    return {
        changed: true,
        meeting: {
            ...meeting,
            status: transition.status,
            scheduled_end: transition.scheduled_end
        }
    };
};

/**
 * Reconcile all stale scheduled/live meetings for a specific company (called before listing).
 */
const reconcileCompanyMeetings = async (companyId, io = null, clearRoomWhiteboard = null) => {
    const [rows] = await db.execute(
        `SELECT m.*,
                (SELECT COUNT(*) FROM meeting_participants mp WHERE mp.meeting_id = m.id AND mp.status = 'admitted') AS active_participants_count
         FROM meetings m
         WHERE m.company_id = ? AND m.status IN ('scheduled', 'live')`,
        [companyId]
    );

    let closedCount = 0;
    for (const m of rows) {
        const res = await reconcileMeetingIfStale(m, io, clearRoomWhiteboard);
        if (res.changed) closedCount += 1;
    }
    return closedCount;
};

/**
 * Periodic background sweep across all tenants/companies to auto-close stale Green Room and expired meetings.
 */
const runMeetingLifecycleSweep = async (io = null, force = false) => {
    const now = Date.now();
    if (!force && now - lastSweepAt < SWEEP_INTERVAL_MS) {
        return 0;
    }
    lastSweepAt = now;

    try {
        const [rows] = await db.execute(
            `SELECT m.*,
                    (SELECT COUNT(*) FROM meeting_participants mp WHERE mp.meeting_id = m.id AND mp.status = 'admitted') AS active_participants_count
             FROM meetings m
             WHERE m.status IN ('scheduled', 'live')`
        );

        let closedCount = 0;
        for (const m of rows) {
            const res = await reconcileMeetingIfStale(m, io, null);
            if (res.changed) closedCount += 1;
        }
        return closedCount;
    } catch (err) {
        if (err.code !== "ER_NO_SUCH_TABLE") {
            console.warn("[MeetingLifecycle] Sweep warning:", err.message);
        }
        return 0;
    }
};

module.exports = {
    resolveSafeEndDate,
    reconcileMeetingIfStale,
    reconcileCompanyMeetings,
    runMeetingLifecycleSweep
};
