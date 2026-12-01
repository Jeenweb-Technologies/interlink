export const PRIORITY_CONFIG = {
    urgent: { label: "Urgent", bg: "bg-rose-50", text: "text-rose-700", border: "border-rose-200", dot: "bg-rose-500" },
    high: { label: "High", bg: "bg-amber-50", text: "text-amber-700", border: "border-amber-200", dot: "bg-amber-500" },
    medium: { label: "Medium", bg: "bg-sky-50", text: "text-[#2878C7]", border: "border-sky-200", dot: "bg-[#2878C7]" },
    low: { label: "Low", bg: "bg-slate-100", text: "text-slate-600", border: "border-slate-200", dot: "bg-slate-400" }
};

export const STATUS_CONFIG = {
    published: { label: "Published", bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200" },
    in_review: { label: "In Review", bg: "bg-indigo-50", text: "text-indigo-700", border: "border-indigo-200" },
    changes_requested: { label: "Changes Requested", bg: "bg-amber-50", text: "text-amber-700", border: "border-amber-200" },
    draft: { label: "Draft", bg: "bg-slate-100", text: "text-slate-700", border: "border-slate-200" },
    archived: { label: "Archived", bg: "bg-slate-200/70", text: "text-slate-500", border: "border-slate-300" }
};

export const VISIBILITY_CONFIG = {
    organization: { label: "All Organization", icon: "fa-globe", restricted: false },
    company: { label: "Company-Wide", icon: "fa-building", restricted: false },
    department: { label: "Department Scoped", icon: "fa-sitemap", restricted: true },
    user_types: { label: "Role Scoped", icon: "fa-user-shield", restricted: true },
    restricted: { label: "Restricted ACL", icon: "fa-lock", restricted: true }
};

export const LABEL_PALETTE = [
    { name: "Policy", color: "#17365D" },
    { name: "Verified", color: "#059669" },
    { name: "Onboarding", color: "#2878C7" },
    { name: "Compliance", color: "#DC2626" },
    { name: "Quick Fix", color: "#7C3AED" },
    { name: "Internal Only", color: "#D97706" }
];
