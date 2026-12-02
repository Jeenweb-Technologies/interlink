export const TICKET_STATUS_META = {
    open: { label: "Open", bg: "bg-blue-50", text: "text-[#2878C7]", border: "border-blue-200", dot: "bg-[#2878C7]" },
    in_progress: { label: "In Progress", bg: "bg-indigo-50", text: "text-indigo-700", border: "border-indigo-200", dot: "bg-indigo-500" },
    pending_requester: { label: "Pending Requester", bg: "bg-amber-50", text: "text-amber-700", border: "border-amber-200", dot: "bg-amber-500" },
    escalated: { label: "Escalated", bg: "bg-rose-50", text: "text-rose-700", border: "border-rose-200", dot: "bg-rose-600" },
    resolved: { label: "Resolved", bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200", dot: "bg-emerald-500" },
    closed: { label: "Closed", bg: "bg-slate-100", text: "text-slate-600", border: "border-slate-200", dot: "bg-slate-400" },
    merged: { label: "Merged", bg: "bg-purple-50", text: "text-purple-700", border: "border-purple-200", dot: "bg-purple-500" }
};

export const TICKET_PRIORITY_META = {
    low: { label: "Low", bg: "bg-slate-100", text: "text-slate-600", border: "border-slate-200", icon: "fa-arrow-down" },
    medium: { label: "Medium", bg: "bg-sky-50", text: "text-sky-700", border: "border-sky-200", icon: "fa-minus" },
    high: { label: "High", bg: "bg-amber-50", text: "text-amber-700", border: "border-amber-200", icon: "fa-arrow-up" },
    urgent: { label: "Urgent", bg: "bg-rose-50", text: "text-rose-700", border: "border-rose-200", icon: "fa-fire" }
};

export function formatDurationCompact(mins) {
    if (mins === null || mins === undefined || Number.isNaN(Number(mins))) return "—";
    const m = Math.round(Number(mins));
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    const rem = m % 60;
    if (h < 24) return rem > 0 ? `${h}h ${rem}m` : `${h}h`;
    const d = Math.floor(h / 24);
    const remH = h % 24;
    return remH > 0 ? `${d}d ${remH}h` : `${d}d`;
}
