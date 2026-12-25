import { useState, useMemo } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { ChevronDown, ChevronRight, Search, X } from "lucide-react";
import { useSubSidebar } from "../../context/SubSidebarContext";
import { isSubNavItemActive } from "./subNavConfig";

function SidebarContent({
    moduleDef,
    override,
    onNavigateItem,
}) {
    const location = useLocation();
    const [searchOpen, setSearchOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [openGroups, setOpenGroups] = useState({});

    const rawSections = useMemo(() => {
        if (override?.sections && Array.isArray(override.sections)) {
            if (override.replaceStatic) {
                return override.sections;
            }
            const baseSections = moduleDef.sections.filter(
                (sec) => !(override.excludeSectionIds || []).includes(sec.id)
            );
            return [...override.sections, ...baseSections];
        }
        return moduleDef.sections || [];
    }, [moduleDef.sections, override]);

    const normalizedQ = query.trim().toLowerCase();

    const sections = useMemo(() => {
        if (!normalizedQ) return rawSections;
        return rawSections
            .map((sec) => ({
                ...sec,
                items: (sec.items || []).filter((item) =>
                    (item.label || "").toLowerCase().includes(normalizedQ)
                ),
            }))
            .filter((sec) => sec.items.length > 0);
    }, [rawSections, normalizedQ]);

    const headerAction = override?.headerAction !== undefined ? override.headerAction : moduleDef.headerAction;

    const toggleGroup = (groupId) => {
        setOpenGroups((prev) => ({
            ...prev,
            [groupId]: prev[groupId] === undefined ? false : !prev[groupId],
        }));
    };

    const isGroupOpen = (sec) => {
        if (normalizedQ) return true;
        if (Object.prototype.hasOwnProperty.call(openGroups, sec.id)) {
            return Boolean(openGroups[sec.id]);
        }
        return sec.defaultOpen !== false;
    };

    const checkActive = (item) => {
        if (typeof item.active === "boolean") return item.active;
        return isSubNavItemActive(location.pathname, location.search, item);
    };

    return (
        <div className="flex flex-col h-full w-[248px] bg-white select-none">
            {/* Module Header */}
            <div className="px-4 pt-3.5 pb-2.5 border-b border-[#EDF2F7] shrink-0 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                    <h2 className="text-[15px] font-bold text-[#17212F] tracking-tight truncate">
                        {override?.title || moduleDef.title}
                    </h2>
                    <div className="flex items-center gap-1 shrink-0">
                        {headerAction && (
                            <button
                                type="button"
                                onClick={() => {
                                    if (headerAction.onClick) headerAction.onClick();
                                    else if (headerAction.path) onNavigateItem(headerAction.path);
                                }}
                                title={headerAction.title || "Create"}
                                className="w-7 h-7 rounded-lg text-[#5B6573] hover:text-[var(--org-rail-accent)] hover:bg-[#F6F8FB] flex items-center justify-center transition-colors cursor-pointer"
                            >
                                <i className={`${headerAction.icon || "fa-solid fa-plus"} text-xs`}></i>
                            </button>
                        )}
                        {moduleDef.searchable && (
                            <button
                                type="button"
                                onClick={() => {
                                    setSearchOpen((v) => {
                                        if (v) setQuery("");
                                        return !v;
                                    });
                                }}
                                title="Filter navigation"
                                className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                                    searchOpen
                                        ? "org-accent-icon-box"
                                        : "text-[#5B6573] hover:text-[var(--org-rail-accent)] hover:bg-[#F6F8FB]"
                                }`}
                            >
                                <Search className="w-3.5 h-3.5" />
                            </button>
                        )}
                    </div>
                </div>

                {searchOpen && (
                    <div className="flex items-center gap-1.5 bg-[#F6F8FB] border border-[#E2E8F0] rounded-lg px-2.5 py-1.5 focus-within:border-[var(--org-rail-accent)] focus-within:bg-white">
                        <Search className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                        <input
                            type="text"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder={`Search ${(moduleDef.title || "").toLowerCase()}...`}
                            autoFocus
                            className="w-full text-xs text-[#17212F] placeholder:text-[#94A3B8] bg-transparent focus:outline-none"
                        />
                        {query && (
                            <button
                                type="button"
                                onClick={() => setQuery("")}
                                className="text-[#94A3B8] hover:text-[#17212F] cursor-pointer"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        )}
                    </div>
                )}

                {override?.headerExtra}
            </div>

            {/* Scrollable Navigation Groups */}
            <nav
                aria-label={`${moduleDef.title} navigation`}
                className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4 thin-scrollbar"
            >
                {sections.length === 0 ? (
                    <div className="px-2 py-6 text-center text-xs text-[#94A3B8]">
                        {normalizedQ ? `No matches for "${query}"` : "No items available"}
                    </div>
                ) : (
                    sections.map((sec) => {
                        const open = isGroupOpen(sec);
                        return (
                            <div key={sec.id} className="space-y-1">
                                <div className="flex items-center justify-between px-1.5">
                                    <button
                                        type="button"
                                        onClick={() => toggleGroup(sec.id)}
                                        className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#5B6573] hover:text-[#17212F] transition-colors cursor-pointer min-w-0"
                                    >
                                        {open ? (
                                            <ChevronDown className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                                        ) : (
                                            <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                                        )}
                                        {sec.icon && (
                                            <i className={`${sec.icon} text-[11px] text-[#5B6573] shrink-0`}></i>
                                        )}
                                        <span className="truncate">{sec.label}</span>
                                    </button>
                                    {sec.action && (
                                        <button
                                            type="button"
                                            onClick={sec.action.onClick}
                                            className="text-[11px] font-bold org-accent-text hover:underline shrink-0 cursor-pointer"
                                        >
                                            {sec.action.label}
                                        </button>
                                    )}
                                </div>

                                {open && (
                                    <div className="space-y-0.5 pl-1">
                                        {sec.items.map((item) => {
                                            const active = checkActive(item);
                                            const dangerActive = active && item.tone === "danger";
                                            return (
                                                <button
                                                    key={item.id}
                                                    type="button"
                                                    onClick={() => {
                                                        if (item.onClick) item.onClick();
                                                        else if (item.path) onNavigateItem(item.path);
                                                    }}
                                                    title={item.title || item.label}
                                                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors cursor-pointer text-left ${
                                                        dangerActive
                                                            ? "bg-rose-600 text-white font-semibold shadow-2xs"
                                                            : active
                                                                ? "bg-[var(--org-rail-accent-soft)] org-accent-text font-semibold border border-[var(--org-rail-accent-border)]"
                                                                : "text-[#17212F] hover:bg-[#F6F8FB] font-medium"
                                                    }`}
                                                >
                                                    <span className="flex items-center gap-2 min-w-0">
                                                        {item.icon && (
                                                            <i
                                                                className={`${item.icon} text-xs w-4 text-center shrink-0 ${
                                                                    dangerActive
                                                                        ? "text-white"
                                                                        : active
                                                                            ? "org-accent-text"
                                                                            : "text-[#5B6573]"
                                                                }`}
                                                            ></i>
                                                        )}
                                                        <span className="truncate">{item.label}</span>
                                                    </span>

                                                    <span className="flex items-center gap-1 shrink-0">
                                                        {item.badgeText && (
                                                            <span
                                                                className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide ${
                                                                    active
                                                                        ? "org-accent-badge"
                                                                        : "bg-slate-200/75 text-[#5B6573]"
                                                                }`}
                                                            >
                                                                {item.badgeText}
                                                            </span>
                                                        )}
                                                        {typeof item.count === "number" && (
                                                            <span
                                                                className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                                                                    dangerActive
                                                                        ? "bg-white/20 text-white"
                                                                        : active
                                                                            ? "text-white"
                                                                            : "bg-slate-100 text-[#5B6573]"
                                                                }`}
                                                                style={!dangerActive && active ? { backgroundColor: "var(--org-rail-accent)" } : undefined}
                                                            >
                                                                {item.count}
                                                            </span>
                                                        )}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        );
                    })
                )}
            </nav>

            {override?.footerExtra && (
                <div className="px-3 py-2.5 border-t border-[#EDF2F7] shrink-0">
                    {override.footerExtra}
                </div>
            )}
        </div>
    );
}

export default function ModuleSubSidebar() {
    const navigate = useNavigate();
    const ctx = useSubSidebar();

    if (!ctx || !ctx.activeModule) return null;

    const {
        activeModule,
        isCollapsed,
        mobileDrawerOpen,
        setMobileDrawerOpen,
        effectiveOverride,
    } = ctx;

    const handleNavigateItem = (path) => {
        setMobileDrawerOpen(false);
        navigate(path);
    };

    return (
        <>
            {/* Desktop Docked Permanent Sub-Sidebar (Collapsible) */}
            <aside
                aria-label={`${activeModule.title} sub-sidebar`}
                className={`hidden lg:flex h-full shrink-0 border-r border-[#E2E8F0] bg-white overflow-hidden transition-[width] duration-200 ease-out ${
                    isCollapsed ? "w-0 border-r-0" : "w-[248px]"
                }`}
            >
                {!isCollapsed && (
                    <SidebarContent
                        moduleDef={activeModule}
                        override={effectiveOverride}
                        onNavigateItem={handleNavigateItem}
                    />
                )}
            </aside>

            {/* Mobile / Tablet Slide-Over Sub-Sidebar Drawer */}
            {mobileDrawerOpen && (
                <div className="fixed inset-0 z-[65] lg:hidden flex">
                    <div
                        className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
                        onClick={() => setMobileDrawerOpen(false)}
                        aria-hidden="true"
                    />
                    <div className="relative z-10 h-full w-[264px] max-w-[82vw] bg-white shadow-2xl border-r border-[#E2E8F0] flex flex-col">
                        <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#EDF2F7] bg-[#F6F8FB]">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-[#5B6573]">
                                Module Menu
                            </span>
                            <button
                                type="button"
                                onClick={() => setMobileDrawerOpen(false)}
                                className="w-7 h-7 rounded-lg text-[#5B6573] hover:text-[#17212F] hover:bg-white flex items-center justify-center cursor-pointer"
                                aria-label="Close module menu"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <div className="flex-1 min-h-0">
                            <SidebarContent
                                moduleDef={activeModule}
                                override={effectiveOverride}
                                onNavigateItem={handleNavigateItem}
                            />
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
