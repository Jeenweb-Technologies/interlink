/**
 * Return the canonical display label for a meeting status across cards, tables, and summaries.
 */
export const getMeetingStatusLabel = (meeting) => {
    const status = String(meeting?.status || "").toLowerCase();
    if (status === "live") return "Live Now";
    if (status === "ended") return "Completed";
    if (status === "cancelled") return "Cancelled";
    if (status === "scheduled") {
        return meeting?.meeting_type === "instant" ? "In Green Room" : "Scheduled";
    }
    return status ? status.charAt(0).toUpperCase() + status.slice(1) : "";
};

const parseValidDate = (value) => {
    if (!value) return null;
    const dt = new Date(value);
    return Number.isNaN(dt.getTime()) ? null : dt;
};

/**
 * Format a duration in seconds into a concise human-readable string (e.g. "45s", "25m", "1h 30m").
 */
export const formatMeetingDuration = (seconds) => {
    const secs = Number(seconds);
    if (!Number.isFinite(secs) || secs < 0 || secs > 86400 * 7) return "";
    const whole = Math.round(secs);
    if (whole < 60) return `${whole}s`;
    const totalMins = Math.floor(whole / 60);
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    if (hrs > 0) return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
    return `${mins}m`;
};

/**
 * Derive date, start/end time, and duration labels for both scheduled and instant meetings.
 */
export const getMeetingScheduleInfo = (meeting) => {
    if (!meeting) return null;
    const startDate = parseValidDate(meeting.scheduled_start || meeting.created_at);
    if (!startDate) return null;

    const status = String(meeting.status || "").toLowerCase();
    const isClosed = status === "ended" || status === "cancelled";
    let endDate = parseValidDate(meeting.scheduled_end || (isClosed ? meeting.updated_at : null));
    if (endDate && endDate.getTime() < startDate.getTime()) {
        endDate = startDate;
    }

    const dateLabel = startDate.toLocaleDateString([], {
        month: "short",
        day: "numeric",
        year: "numeric"
    });
    const startTimeLabel = startDate.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit"
    });

    let endTimeLabel = "";
    let timeRangeLabel = startTimeLabel;
    let durationLabel = "";

    if (endDate) {
        endTimeLabel = endDate.toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit"
        });
        const sameDay = startDate.toDateString() === endDate.toDateString();
        timeRangeLabel = sameDay
            ? `${startTimeLabel} \u2013 ${endTimeLabel}`
            : `${startTimeLabel} \u2013 ${endDate.toLocaleDateString([], { month: "short", day: "numeric" })}, ${endTimeLabel}`;
        durationLabel = formatMeetingDuration((endDate.getTime() - startDate.getTime()) / 1000);
    }

    return {
        startDate,
        endDate,
        dateLabel,
        startTimeLabel,
        endTimeLabel,
        timeRangeLabel,
        durationLabel
    };
};
