import { useState, useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";

/**
 * 3x3 Dot ("All Apps & Masters") Launcher Modal/Popover.
 * Houses secondary modules, Masters/Administration, and Analytics/Reports
 * so the LeftRail and RightRail stay clean and completely scroll-free.
 */
export default function AppsLauncherModal({
    isOpen,
    onClose,
    onNavigate,
    secondaryModules = [],
    masterItems = [],
    reportItems = [],
}) {
    const location = useLocation();
    const [filter, setFilter] = useState("");
    const [activeSection, setActiveSection] = useState("all");
    const filterInputRef = useRef(null);

    useEffect(() => {
        if (!isOpen) return;
        const timer = setTimeout(() => filterInputRef.current?.focus(), 40);
        const handleKeyDown = (e) => {
            if (e.key === "Escape") onClose();
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => {
            clearTimeout(timer);
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    const q = filter.trim().toLowerCase();
    const matchFilter = (item) =>
        !q ||
        item.name.toLowerCase().includes(q) ||
        (item.subtitle && item.subtitle.toLowerCase().includes(q));

    const filteredModules = secondaryModules.filter(matchFilter);
    const filteredMasters = masterItems.filter(matchFilter);
    const filteredReports = reportItems.filter(matchFilter);

    const isItemActive = (item) =>
        (item.matchPaths || [item.path]).some((p) =>
            p.endsWith("/") ? location.pathname.startsWith(p) : location.pathname === p || location.pathname.startsWith(`${p}/`)
        );

    const sections = [
        { key: "modules", label: "Modules", items: filteredModules, icon: "fa-solid fa-cubes" },
        { key: "masters", label: "Masters", items: filteredMasters, icon: "fa-solid fa-layer-group" },
        { key: "reports", label: "Reports", items: filteredReports, icon: "fa-solid fa-chart-pie" },
    ].filter((s) => s.items.length > 0);

    const visibleSections =
        activeSection === "all" ? sections : sections.filter((s) => s.key === activeSection);

    const totalVisible = filteredModules.length + filteredMasters.length + filteredReports.length;

    return (
        <div
            className="fixed inset-0 z-[75] flex items-center justify-center lg:items-start lg:justify-start lg:pl-[84px] lg:pt-14 bg-slate-950/50 backdrop-blur-[2px] animate-in fade-in duration-150"
            onClick={onClose}
        >
            <div
                className="w-full max-w-2xl mx-3 lg:mx-0 bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[82vh] animate-in zoom-in-95 duration-150"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/70 flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm">
                                <svg className="w-4 h-4" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                                    <circle cx="3" cy="3" r="1.4" />
                                    <circle cx="8" cy="3" r="1.4" />
                                    <circle cx="13" cy="3" r="1.4" />
                                    <circle cx="3" cy="8" r="1.4" />
                                    <circle cx="8" cy="8" r="1.4" />
                                    <circle cx="13" cy="8" r="1.4" />
                                    <circle cx="3" cy="13" r="1.4" />
                                    <circle cx="8" cy="13" r="1.4" />
                                    <circle cx="13" cy="13" r="1.4" />
                                </svg>
                            </div>
                            <div>
                                <h2 className="text-sm font-bold text-slate-900">All Apps, Masters &amp; Reports</h2>
                                <p className="text-[11px] text-slate-500">Jump to secondary modules, administration, and analytics</p>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={onClose}
                            className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 flex items-center justify-center transition-colors cursor-pointer"
                            title="Close (Esc)"
                        >
                            <i className="fa-solid fa-xmark text-sm"></i>
                        </button>
                    </div>

                    {/* Search & Category Pills */}
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <div className="flex items-center flex-1 bg-white border border-slate-200 rounded-xl px-3 py-1.5 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/15">
                            <i className="fa-solid fa-magnifying-glass text-xs text-slate-400 mr-2"></i>
                            <input
                                ref={filterInputRef}
                                type="text"
                                value={filter}
                                onChange={(e) => setFilter(e.target.value)}
                                placeholder="Filter modules, masters, or reports..."
                                className="w-full text-xs text-slate-800 placeholder:text-slate-400 bg-transparent focus:outline-none"
                            />
                            {filter && (
                                <button
                                    type="button"
                                    onClick={() => setFilter("")}
                                    className="text-slate-400 hover:text-slate-600 text-xs cursor-pointer"
                                >
                                    <i className="fa-solid fa-xmark"></i>
                                </button>
                            )}
                        </div>

                        <div className="flex items-center gap-1 overflow-x-auto">
                            {[
                                { key: "all", label: "All" },
                                ...(secondaryModules.length > 0 ? [{ key: "modules", label: "Modules" }] : []),
                                ...(masterItems.length > 0 ? [{ key: "masters", label: "Masters" }] : []),
                                ...(reportItems.length > 0 ? [{ key: "reports", label: "Reports" }] : []),
                            ].map((tab) => (
                                <button
                                    key={tab.key}
                                    type="button"
                                    onClick={() => setActiveSection(tab.key)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer shrink-0 ${
                                        activeSection === tab.key
                                            ? "bg-blue-600 text-white shadow-2xs"
                                            : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                {/* Launcher Grid */}
                <div className="flex-1 overflow-y-auto p-4 space-y-5 thin-scrollbar">
                    {totalVisible === 0 ? (
                        <div className="py-12 text-center text-slate-400">
                            <i className="fa-solid fa-grid-2 text-2xl text-slate-300 mb-2"></i>
                            <p className="text-xs font-semibold text-slate-600">No items match "{filter}"</p>
                        </div>
                    ) : (
                        visibleSections.map((section) => (
                            <div key={section.key}>
                                <div className="flex items-center gap-2 px-1 mb-2.5">
                                    <i className={`${section.icon} text-[11px] text-slate-400`}></i>
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                        {section.label}
                                    </span>
                                    <span className="text-[10px] font-semibold text-slate-400">
                                        ({section.items.length})
                                    </span>
                                </div>

                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                    {section.items.map((item) => {
                                        const active = isItemActive(item);
                                        return (
                                            <button
                                                key={item.id}
                                                type="button"
                                                onClick={() => {
                                                    onNavigate(item.path);
                                                    onClose();
                                                }}
                                                className={`group relative flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                                                    active
                                                        ? "bg-blue-50/90 border-blue-300 ring-1 ring-blue-500/20"
                                                        : "bg-white border-slate-200/80 hover:border-blue-300 hover:bg-slate-50"
                                                }`}
                                            >
                                                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-sm transition-transform group-hover:scale-105 ${item.accent || "bg-slate-100 text-slate-600"}`}>
                                                    <i className={item.icon}></i>
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center justify-between gap-1">
                                                        <span className={`text-xs font-bold truncate ${active ? "text-blue-700" : "text-slate-800 group-hover:text-blue-700"}`}>
                                                            {item.name}
                                                        </span>
                                                        {item.badge > 0 && (
                                                            <span className="px-1.5 py-0.5 rounded-full bg-blue-600 text-white text-[9px] font-extrabold leading-none shrink-0">
                                                                {item.badge > 99 ? "99+" : item.badge}
                                                            </span>
                                                        )}
                                                    </div>
                                                    {item.subtitle && (
                                                        <span className="text-[10px] text-slate-400 block truncate">
                                                            {item.subtitle}
                                                        </span>
                                                    )}
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        ))
                    )}
                </div>

                {/* Footer */}
                <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
                    <span>Click any tile to navigate</span>
                    <span>Press <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded text-[10px] font-semibold text-slate-500">ESC</kbd> to close</span>
                </div>
            </div>
        </div>
    );
}
