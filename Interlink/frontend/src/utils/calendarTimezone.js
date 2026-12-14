export const DEFAULT_CALENDAR_TIMEZONE = "Asia/Kolkata";

export const COMMON_CALENDAR_TIMEZONES = [
    { value: "Asia/Kolkata", label: "IST (Asia/Kolkata)" },
    { value: "UTC", label: "UTC" },
    { value: "America/New_York", label: "EST/EDT (America/New_York)" },
    { value: "America/Los_Angeles", label: "PST/PDT (America/Los_Angeles)" },
    { value: "Europe/London", label: "GMT/BST (Europe/London)" },
    { value: "Asia/Dubai", label: "GST (Asia/Dubai)" },
    { value: "Asia/Singapore", label: "SGT (Asia/Singapore)" }
];

export const normalizeTimezone = (tz) => (tz === "Asia/Calcutta" ? "Asia/Kolkata" : tz);

/**
 * Resolve the user's default calendar timezone, preferring IST (Asia/Kolkata) over UTC.
 */
export const resolveDefaultCalendarTimezone = () => {
    try {
        const saved = localStorage.getItem("calendar_timezone");
        if (saved) return normalizeTimezone(saved);
        const detected = normalizeTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone);
        if (!detected || detected === "UTC" || detected === "Etc/UTC") {
            return DEFAULT_CALENDAR_TIMEZONE;
        }
        return detected;
    } catch {
        return DEFAULT_CALENDAR_TIMEZONE;
    }
};

export const saveCalendarTimezone = (tz) => {
    try {
        localStorage.setItem("calendar_timezone", normalizeTimezone(tz));
    } catch (err) {
        console.warn("Could not persist calendar timezone:", err);
    }
};

/**
 * Format a Date/timestamp as YYYY-MM-DD in the specified IANA timezone.
 */
export const formatDateStrInTz = (dateInput, tz = DEFAULT_CALENDAR_TIMEZONE) => {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (Number.isNaN(d.getTime())) return "";
    try {
        return new Intl.DateTimeFormat("en-CA", {
            timeZone: tz,
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
        }).format(d);
    } catch {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, "0");
        const day = String(d.getDate()).padStart(2, "0");
        return `${y}-${m}-${day}`;
    }
};

/**
 * Format a Date/timestamp as HH:mm (24h) in the specified IANA timezone.
 */
export const formatTimeInputInTz = (dateInput, tz = DEFAULT_CALENDAR_TIMEZONE) => {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (Number.isNaN(d.getTime())) return "";
    try {
        return new Intl.DateTimeFormat("en-GB", {
            timeZone: tz,
            hour: "2-digit",
            minute: "2-digit",
            hour12: false
        }).format(d).replace(/^24:/, "00:");
    } catch {
        return d.toTimeString().slice(0, 5);
    }
};
