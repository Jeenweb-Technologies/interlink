// ─── Unified Announcement Category Color & Theme Matrix ────────────────────────

export const ANNOUNCEMENT_CATEGORIES = {
    emergency: {
        id: "emergency",
        label: "Urgent Alert",
        icon: "fa-solid fa-triangle-exclamation",
        // Sticky Top Banner Styles
        banner: {
            bg: "bg-gradient-to-r from-rose-700 via-red-600 to-rose-800 text-white shadow-md shadow-rose-900/20",
            icon: "fa-solid fa-triangle-exclamation text-rose-200 animate-pulse",
            badge: "bg-rose-900/60 text-rose-100 border-rose-400/40",
            button: "bg-white text-rose-700 hover:bg-rose-50 shadow-xs"
        },
        // Real-Time Toast Notification Styles
        toast: {
            border: "border-rose-500/60 shadow-2xl shadow-rose-950/40",
            iconBg: "bg-gradient-to-tr from-rose-600 to-red-600 text-white shadow-md shadow-rose-500/30",
            badge: "bg-rose-500/20 text-rose-300 border-rose-400/30",
            button: "bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white"
        },
        // Home Page & Feed Card Styles
        card: {
            accentBar: "bg-gradient-to-r from-rose-500 to-red-600",
            hoverBorder: "hover:border-rose-400 hover:shadow-lg hover:shadow-rose-500/10",
            badge: "bg-rose-50 text-rose-700 border border-rose-200",
            iconBox: "bg-rose-100 text-rose-600",
            linkText: "text-rose-600 group-hover:text-rose-700"
        }
    },

    policy: {
        id: "policy",
        label: "Policy Change",
        icon: "fa-solid fa-scale-balanced",
        banner: {
            bg: "bg-gradient-to-r from-purple-800 via-violet-700 to-indigo-800 text-white shadow-md shadow-purple-900/20",
            icon: "fa-solid fa-scale-balanced text-purple-200",
            badge: "bg-purple-900/60 text-purple-100 border-purple-400/40",
            button: "bg-white text-purple-800 hover:bg-purple-50 shadow-xs"
        },
        toast: {
            border: "border-purple-500/60 shadow-2xl shadow-purple-950/40",
            iconBg: "bg-gradient-to-tr from-purple-600 to-violet-600 text-white shadow-md shadow-purple-500/30",
            badge: "bg-purple-500/20 text-purple-300 border-purple-400/30",
            button: "bg-gradient-to-r from-purple-600 to-violet-600 hover:from-purple-500 hover:to-violet-500 text-white"
        },
        card: {
            accentBar: "bg-gradient-to-r from-purple-600 to-violet-600",
            hoverBorder: "hover:border-purple-400 hover:shadow-lg hover:shadow-purple-500/10",
            badge: "bg-purple-50 text-purple-700 border border-purple-200",
            iconBox: "bg-purple-100 text-purple-600",
            linkText: "text-purple-600 group-hover:text-purple-700"
        }
    },

    news: {
        id: "news",
        label: "Company News",
        icon: "fa-solid fa-newspaper",
        banner: {
            bg: "bg-gradient-to-r from-blue-700 via-sky-600 to-blue-800 text-white shadow-md shadow-blue-900/20",
            icon: "fa-solid fa-newspaper text-sky-200",
            badge: "bg-blue-900/60 text-sky-100 border-sky-400/40",
            button: "bg-white text-blue-800 hover:bg-blue-50 shadow-xs"
        },
        toast: {
            border: "border-sky-500/60 shadow-2xl shadow-sky-950/40",
            iconBg: "bg-gradient-to-tr from-blue-600 to-sky-600 text-white shadow-md shadow-sky-500/30",
            badge: "bg-sky-500/20 text-sky-300 border-sky-400/30",
            button: "bg-gradient-to-r from-blue-600 to-sky-600 hover:from-blue-500 hover:to-sky-500 text-white"
        },
        card: {
            accentBar: "bg-gradient-to-r from-blue-600 to-sky-500",
            hoverBorder: "hover:border-blue-400 hover:shadow-lg hover:shadow-blue-500/10",
            badge: "bg-blue-50 text-blue-700 border border-blue-200",
            iconBox: "bg-blue-100 text-blue-600",
            linkText: "text-blue-600 group-hover:text-blue-700"
        }
    },

    event: {
        id: "event",
        label: "Company Event",
        icon: "fa-solid fa-calendar-star",
        banner: {
            bg: "bg-gradient-to-r from-amber-600 via-orange-600 to-amber-700 text-white shadow-md shadow-amber-900/20",
            icon: "fa-solid fa-calendar-star text-amber-200",
            badge: "bg-amber-900/60 text-amber-100 border-amber-400/40",
            button: "bg-white text-amber-800 hover:bg-amber-50 shadow-xs"
        },
        toast: {
            border: "border-amber-500/60 shadow-2xl shadow-amber-950/40",
            iconBg: "bg-gradient-to-tr from-amber-500 to-orange-600 text-white shadow-md shadow-amber-500/30",
            badge: "bg-amber-500/20 text-amber-300 border-amber-400/30",
            button: "bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 text-white"
        },
        card: {
            accentBar: "bg-gradient-to-r from-amber-500 to-orange-500",
            hoverBorder: "hover:border-amber-400 hover:shadow-lg hover:shadow-amber-500/10",
            badge: "bg-amber-50 text-amber-700 border border-amber-200",
            iconBox: "bg-amber-100 text-amber-600",
            linkText: "text-amber-600 group-hover:text-amber-700"
        }
    },

    maintenance: {
        id: "maintenance",
        label: "IT / Maintenance",
        icon: "fa-solid fa-wrench",
        banner: {
            bg: "bg-gradient-to-r from-teal-800 via-emerald-700 to-teal-800 text-white shadow-md shadow-teal-900/20",
            icon: "fa-solid fa-wrench text-teal-200",
            badge: "bg-teal-900/60 text-teal-100 border-teal-400/40",
            button: "bg-white text-teal-800 hover:bg-teal-50 shadow-xs"
        },
        toast: {
            border: "border-teal-500/60 shadow-2xl shadow-teal-950/40",
            iconBg: "bg-gradient-to-tr from-teal-600 to-emerald-600 text-white shadow-md shadow-teal-500/30",
            badge: "bg-teal-500/20 text-teal-300 border-teal-400/30",
            button: "bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white"
        },
        card: {
            accentBar: "bg-gradient-to-r from-teal-600 to-emerald-500",
            hoverBorder: "hover:border-teal-400 hover:shadow-lg hover:shadow-teal-500/10",
            badge: "bg-teal-50 text-teal-700 border border-teal-200",
            iconBox: "bg-teal-100 text-teal-600",
            linkText: "text-teal-600 group-hover:text-teal-700"
        }
    },

    general: {
        id: "general",
        label: "General Notice",
        icon: "fa-solid fa-bullhorn",
        banner: {
            bg: "bg-gradient-to-r from-indigo-700 via-blue-700 to-indigo-800 text-white shadow-md shadow-indigo-900/20",
            icon: "fa-solid fa-bullhorn text-indigo-200",
            badge: "bg-indigo-900/60 text-indigo-100 border-indigo-400/40",
            button: "bg-white text-indigo-800 hover:bg-indigo-50 shadow-xs"
        },
        toast: {
            border: "border-indigo-500/60 shadow-2xl shadow-indigo-950/40",
            iconBg: "bg-gradient-to-tr from-indigo-600 to-blue-600 text-white shadow-md shadow-indigo-500/30",
            badge: "bg-indigo-500/20 text-indigo-300 border-indigo-400/30",
            button: "bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white"
        },
        card: {
            accentBar: "bg-gradient-to-r from-indigo-600 to-blue-600",
            hoverBorder: "hover:border-indigo-400 hover:shadow-lg hover:shadow-indigo-500/10",
            badge: "bg-indigo-50 text-indigo-700 border border-indigo-200",
            iconBox: "bg-indigo-100 text-indigo-600",
            linkText: "text-indigo-600 group-hover:text-indigo-700"
        }
    }
};

/**
 * Returns the theme metadata for a given announcement category ID.
 */
export const getCategoryTheme = (categoryId) => {
    const key = (categoryId || "general").toLowerCase();
    return ANNOUNCEMENT_CATEGORIES[key] || ANNOUNCEMENT_CATEGORIES.general;
};
