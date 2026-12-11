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
