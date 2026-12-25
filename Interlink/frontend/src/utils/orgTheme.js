import { resolveBackendOrigin } from "./socketConfig";

export const SIDEBAR_THEME_PRESETS = [
    {
        id: "interlink-navy",
        name: "Interlink Navy",
        leftBg: "#071328",
        rightBg: "#0B1931",
        leftIconColor: "#CBD5E1",
        rightIconColor: "#E2E8F0",
        accent: "#2563EB",
        text: "#E2E8F0",
    },
    {
        id: "midnight-slate",
        name: "Midnight Slate",
        leftBg: "#0F172A",
        rightBg: "#1E293B",
        leftIconColor: "#CBD5E1",
        rightIconColor: "#E2E8F0",
        accent: "#38BDF8",
        text: "#E2E8F0",
    },
    {
        id: "royal-indigo",
        name: "Royal Indigo",
        leftBg: "#1E1B4B",
        rightBg: "#27245C",
        leftIconColor: "#C7D2FE",
        rightIconColor: "#E0E7FF",
        accent: "#6366F1",
        text: "#E0E7FF",
    },
    {
        id: "forest-emerald",
        name: "Forest Emerald",
        leftBg: "#06281E",
        rightBg: "#0A3629",
        leftIconColor: "#A7F3D0",
        rightIconColor: "#D1FAE5",
        accent: "#10B981",
        text: "#D1FAE5",
    },
    {
        id: "ocean-teal",
        name: "Ocean Teal",
        leftBg: "#082F49",
        rightBg: "#0C3B5E",
        leftIconColor: "#BAE6FD",
        rightIconColor: "#E0F2FE",
        accent: "#0EA5E9",
        text: "#E0F2FE",
    },
    {
        id: "crimson-charcoal",
        name: "Crimson Charcoal",
        leftBg: "#18181B",
        rightBg: "#27272A",
        leftIconColor: "#D4D4D8",
        rightIconColor: "#F4F4F5",
        accent: "#E11D48",
        text: "#F4F4F5",
    },
    {
        id: "obsidian-amber",
        name: "Obsidian Amber",
        leftBg: "#111827",
        rightBg: "#1F2937",
        leftIconColor: "#D1D5DB",
        rightIconColor: "#F3F4F6",
        accent: "#F59E0B",
        text: "#F3F4F6",
    },
    {
        id: "plum-violet",
        name: "Plum Violet",
        leftBg: "#2E1065",
        rightBg: "#3B0764",
        leftIconColor: "#E9D5FF",
        rightIconColor: "#F3E8FF",
        accent: "#A855F7",
        text: "#F3E8FF",
    },
];

export const DATATABLE_THEME_PRESETS = [
    {
        id: "interlink-navy",
        name: "Interlink Navy",
        headerBg: "#17365D",
        headerText: "#FFFFFF",
        headerBorder: "#102642",
        accent: "#17365D",
    },
    {
        id: "slate-graphite",
        name: "Slate Graphite",
        headerBg: "#1E293B",
        headerText: "#FFFFFF",
        headerBorder: "#0F172A",
        accent: "#1E293B",
    },
    {
        id: "royal-indigo",
        name: "Royal Indigo",
        headerBg: "#312E81",
        headerText: "#FFFFFF",
        headerBorder: "#1E1B4B",
        accent: "#4F46E5",
    },
    {
        id: "emerald-deep",
        name: "Deep Emerald",
        headerBg: "#065F46",
        headerText: "#FFFFFF",
        headerBorder: "#064E3B",
        accent: "#059669",
    },
    {
        id: "ocean-blue",
        name: "Ocean Blue",
        headerBg: "#0369A1",
        headerText: "#FFFFFF",
        headerBorder: "#075985",
        accent: "#0284C7",
    },
    {
        id: "crimson-rose",
        name: "Crimson Rose",
        headerBg: "#881337",
        headerText: "#FFFFFF",
        headerBorder: "#4C0519",
        accent: "#E11D48",
    },
    {
        id: "warm-bronze",
        name: "Warm Bronze",
        headerBg: "#78350F",
        headerText: "#FFFFFF",
        headerBorder: "#451A03",
        accent: "#D97706",
    },
    {
        id: "clean-light",
        name: "Clean Light",
        headerBg: "#F1F5F9",
        headerText: "#0F172A",
        headerBorder: "#CBD5E1",
        accent: "#2563EB",
    },
];

export const DEFAULT_ORG_THEME = {
    sidebar: {
        preset: "interlink-navy",
        leftBg: "#071328",
        rightBg: "#0B1931",
        leftIconColor: "#CBD5E1",
        rightIconColor: "#E2E8F0",
        accent: "#2563EB",
        text: "#E2E8F0",
    },
    datatable: {
        preset: "interlink-navy",
        headerBg: "#17365D",
        headerText: "#FFFFFF",
        headerBorder: "#102642",
        accent: "#17365D",
    },
};

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

export function isValidHex(val) {
    return typeof val === "string" && HEX_RE.test(val.trim());
}

/**
 * Computes #FFFFFF or #0F172A depending on WCAG relative luminance of background hex.
 */
export function getContrastTextColor(hex) {
    if (!isValidHex(hex)) return "#FFFFFF";
    const clean = hex.trim().slice(1);
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return luminance > 0.62 ? "#0F172A" : "#FFFFFF";
}

export function hexToRgba(hex, alpha = 1) {
    if (!isValidHex(hex)) return `rgba(11, 25, 49, ${alpha})`;
    const clean = hex.trim().slice(1);
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function darkenHex(hex, factor = 0.22) {
    if (!isValidHex(hex)) return "#102642";
    const clean = hex.trim().slice(1);
    const r = Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * (1 - factor)));
    const g = Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * (1 - factor)));
    const b = Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * (1 - factor)));
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

export function normalizeThemeConfig(raw) {
    let parsed = raw;
    if (typeof raw === "string") {
        try {
            parsed = JSON.parse(raw);
        } catch {
            parsed = null;
        }
    }
    const s = parsed?.sidebar || {};
    const d = parsed?.datatable || {};
    return {
        sidebar: {
            preset: s.preset || DEFAULT_ORG_THEME.sidebar.preset,
            leftBg: isValidHex(s.leftBg) ? s.leftBg.toUpperCase() : DEFAULT_ORG_THEME.sidebar.leftBg,
            rightBg: isValidHex(s.rightBg) ? s.rightBg.toUpperCase() : DEFAULT_ORG_THEME.sidebar.rightBg,
            leftIconColor: isValidHex(s.leftIconColor) ? s.leftIconColor.toUpperCase() : DEFAULT_ORG_THEME.sidebar.leftIconColor,
            rightIconColor: isValidHex(s.rightIconColor) ? s.rightIconColor.toUpperCase() : DEFAULT_ORG_THEME.sidebar.rightIconColor,
            accent: isValidHex(s.accent) ? s.accent.toUpperCase() : DEFAULT_ORG_THEME.sidebar.accent,
            text: isValidHex(s.text) ? s.text.toUpperCase() : DEFAULT_ORG_THEME.sidebar.text,
        },
        datatable: {
            preset: d.preset || DEFAULT_ORG_THEME.datatable.preset,
            headerBg: isValidHex(d.headerBg) ? d.headerBg.toUpperCase() : DEFAULT_ORG_THEME.datatable.headerBg,
            headerText: isValidHex(d.headerText) ? d.headerText.toUpperCase() : DEFAULT_ORG_THEME.datatable.headerText,
            headerBorder: isValidHex(d.headerBorder) ? d.headerBorder.toUpperCase() : DEFAULT_ORG_THEME.datatable.headerBorder,
            accent: isValidHex(d.accent) ? d.accent.toUpperCase() : DEFAULT_ORG_THEME.datatable.accent,
        },
    };
}

export function applyOrgThemeToRoot(rawTheme) {
    if (typeof document === "undefined") return;
    const theme = normalizeThemeConfig(rawTheme);
    const root = document.documentElement.style;

    root.setProperty("--org-rail-left-bg", theme.sidebar.leftBg);
    root.setProperty("--org-rail-right-bg", hexToRgba(theme.sidebar.rightBg, 0.88));
    root.setProperty("--org-rail-right-solid", theme.sidebar.rightBg);
    root.setProperty("--org-rail-left-icon", theme.sidebar.leftIconColor);
    root.setProperty("--org-rail-right-icon", theme.sidebar.rightIconColor);
    root.setProperty("--org-rail-left-active-label", getContrastTextColor(theme.sidebar.leftBg));
    root.setProperty("--org-rail-accent", theme.sidebar.accent);
    root.setProperty("--org-rail-accent-text", getContrastTextColor(theme.sidebar.accent));
    root.setProperty("--org-rail-accent-soft", hexToRgba(theme.sidebar.accent, 0.22));
    root.setProperty("--org-rail-accent-soft-badge", hexToRgba(theme.sidebar.accent, 0.12));
    root.setProperty("--org-rail-accent-border", hexToRgba(theme.sidebar.accent, 0.28));
    root.setProperty("--org-rail-text", theme.sidebar.text);

    root.setProperty("--org-table-header-bg", theme.datatable.headerBg);
    root.setProperty("--org-table-header-text", theme.datatable.headerText);
    root.setProperty("--org-table-header-border", theme.datatable.headerBorder);
    root.setProperty("--org-table-accent", theme.datatable.accent);
    root.setProperty("--org-table-accent-text", getContrastTextColor(theme.datatable.accent));

    const hasCustomTableTheme =
        Boolean(rawTheme?.datatable) &&
        (theme.datatable.preset !== DEFAULT_ORG_THEME.datatable.preset ||
            theme.datatable.headerBg !== DEFAULT_ORG_THEME.datatable.headerBg ||
            theme.datatable.headerText !== DEFAULT_ORG_THEME.datatable.headerText ||
            theme.datatable.accent !== DEFAULT_ORG_THEME.datatable.accent);

    document.documentElement.dataset.orgTableThemed = hasCustomTableTheme ? "true" : "false";
}

export function resolveOrgLogoUrl(logoUrl) {
    if (!logoUrl || typeof logoUrl !== "string") return null;
    const trimmed = logoUrl.trim();
    if (!trimmed) return null;
    if (/^(https?:|data:|blob:)/i.test(trimmed)) return trimmed;
    const base = resolveBackendOrigin().replace(/\/+$/, "");
    let path = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
    // On cPanel/Passenger only /api/* reaches Node; bare /uploads/* is swallowed by the SPA rewrite.
    if (path.startsWith("/uploads/")) path = `/api${path}`;
    return `${base}${path}`;
}

export function readCachedOrgBranding(orgId) {
    if (!orgId) return null;
    try {
        const raw = localStorage.getItem(`interlink_org_branding_${orgId}`);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

export function writeCachedOrgBranding(orgId, org) {
    if (!orgId || !org) return;
    try {
        localStorage.setItem(`interlink_org_branding_${orgId}`, JSON.stringify(org));
    } catch {
        // ignore storage write failures
    }
}
