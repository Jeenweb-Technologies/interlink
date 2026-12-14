export const parseDateSafe = (val) => {
    if (!val) return null;
    const normalized =
        typeof val === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(val)
            ? val.replace(" ", "T")
            : val;
    const d = new Date(normalized);
    return Number.isNaN(d.getTime()) ? null : d;
};

export const formatDueBadge = (val) => {
    const d = parseDateSafe(val);
    if (!d) return { label: "No due date", tone: "slate", isOverdue: false, isToday: false };
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfDueDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const diffDays = Math.round((startOfDueDay - startOfToday) / 86400000);

    if (d.getTime() < now.getTime() && diffDays < 0) {
        return {
            label: `Overdue (${d.toLocaleDateString([], { month: "short", day: "numeric" })})`,
            tone: "rose",
            isOverdue: true,
            isToday: false
        };
    }
    if (diffDays === 0) {
        const overdueToday = d.getTime() < now.getTime() && (d.getHours() !== 0 || d.getMinutes() !== 0);
        return {
            label: overdueToday ? "Overdue Today" : "Due Today",
            tone: overdueToday ? "rose" : "amber",
            isOverdue: overdueToday,
            isToday: true
        };
    }
    if (diffDays === 1) {
        return { label: "Tomorrow", tone: "amber", isOverdue: false, isToday: false };
    }
    return {
        label: d.toLocaleDateString([], { month: "short", day: "numeric" }),
        tone: "slate",
        isOverdue: false,
        isToday: false
    };
};

export const formatRelativeTime = (ts) => {
    const d = parseDateSafe(ts);
    if (!d) return "";
    const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
    if (diffSec < 60) return "Just now";
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
    return d.toLocaleDateString([], { month: "short", day: "numeric" });
};

export const formatDurationClock = (totalSeconds) => {
    const secs = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    const pad = (n) => String(n).padStart(2, "0");
    return `${pad(h)}:${pad(m)}:${pad(s)}`;
};

export const PRIORITY_PILL_MAP = {
    urgent: "bg-rose-50 text-rose-700 border-rose-200",
    high: "bg-amber-50 text-amber-700 border-amber-200",
    medium: "bg-blue-50 text-blue-700 border-blue-200",
    low: "bg-slate-100 text-slate-600 border-slate-200"
};

export const TONE_BADGE_MAP = {
    rose: "bg-rose-50 text-rose-700 border-rose-200",
    amber: "bg-amber-50 text-amber-700 border-amber-200",
    emerald: "bg-emerald-50 text-emerald-700 border-emerald-200",
    blue: "bg-blue-50 text-blue-700 border-blue-200",
    slate: "bg-slate-100 text-slate-600 border-slate-200"
};
