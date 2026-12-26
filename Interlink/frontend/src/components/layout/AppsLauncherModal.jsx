import { useState, useEffect, useRef, useMemo } from "react";
import { useLocation } from "react-router-dom";
import { ThemedButton } from "../ui/ThemedControls";

/**
 * 3x3 Dot ("All Apps & Masters") Launcher Modal/Popover.
 * Houses secondary modules, Masters/Administration, Analytics/Reports,
 * and a Left Sidebar Customizer where users can choose which modules
 * appear in the Left Sidebar and adjust their sequence.
 */
export default function AppsLauncherModal({
    isOpen,
    onClose,
    onNavigate,
    secondaryModules = [],
    masterItems = [],
    reportItems = [],
    customizableModules = [],
    activeLeftRailIds = [],
    defaultLeftRailIds = [],
    onSaveSidebarPreferences = null,
}) {
    const location = useLocation();
    const [filter, setFilter] = useState("");
    const [activeSection, setActiveSection] = useState("all");
    const [isCustomizing, setIsCustomizing] = useState(false);
    const [draftIds, setDraftIds] = useState(activeLeftRailIds);
    const [draggedId, setDraggedId] = useState(null);
    const [savingPrefs, setSavingPrefs] = useState(false);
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

    const catalogMap = useMemo(
        () => new Map(customizableModules.map((item) => [item.id, item])),
        [customizableModules]
    );

    if (!isOpen) return null;

    const q = filter.trim().toLowerCase();
    const matchFilter = (item) =>
        !q ||
        item.name.toLowerCase().includes(q) ||
        (item.subtitle && item.subtitle.toLowerCase().includes(q)) ||
        (item.groupLabel && item.groupLabel.toLowerCase().includes(q));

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

    // ─── Left Sidebar Customizer Helpers ──────────────────────────────────────
    const openCustomizer = () => {
        setDraftIds(activeLeftRailIds.filter((id) => catalogMap.has(id)));
        setFilter("");
        setIsCustomizing(true);
    };

    const handleToggleModule = (id) => {
        setDraftIds((prev) =>
            prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
        );
    };

    const handleMove = (index, direction) => {
        setDraftIds((prev) => {
            const target = index + direction;
            if (target < 0 || target >= prev.length) return prev;
            const next = [...prev];
            [next[index], next[target]] = [next[target], next[index]];
            return next;
        });
    };

    const handleDropOnItem = (targetId) => {
        if (!draggedId || draggedId === targetId) {
            setDraggedId(null);
            return;
        }
        setDraftIds((prev) => {
            const fromIdx = prev.indexOf(draggedId);
            const toIdx = prev.indexOf(targetId);
            if (fromIdx === -1 || toIdx === -1) return prev;
            const next = [...prev];
            const [moved] = next.splice(fromIdx, 1);
            next.splice(toIdx, 0, moved);
            return next;
        });
        setDraggedId(null);
    };

    const handleResetDefault = () => {
        setDraftIds(defaultLeftRailIds.filter((id) => catalogMap.has(id)));
    };

    const handleSaveLayout = async () => {
        if (!onSaveSidebarPreferences) return;
        setSavingPrefs(true);
        try {
            await onSaveSidebarPreferences(draftIds);
            setIsCustomizing(false);
        } finally {
            setSavingPrefs(false);
        }
    };

    const selectedItems = draftIds.map((id) => catalogMap.get(id)).filter(Boolean);
    const draftSet = new Set(draftIds);
    const availableItems = customizableModules.filter(
        (item) => !draftSet.has(item.id) && matchFilter(item)
    );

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
                            <div
                                className="w-8 h-8 rounded-xl text-white flex items-center justify-center shadow-sm"
                                style={{ backgroundColor: "var(--org-rail-accent)" }}
                            >
                                {isCustomizing ? (
                                    <i className="fa-solid fa-sliders text-xs"></i>
                                ) : (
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
                                )}
                            </div>
                            <div>
                                <h2 className="text-sm font-bold text-slate-900">
                                    {isCustomizing ? "Customize Left Sidebar" : "All Apps, Masters & Reports"}
                                </h2>
                                <p className="text-[11px] text-slate-500">
                                    {isCustomizing
                                        ? "Choose which modules appear in the left sidebar and drag or use arrows to reorder"
                                        : "Jump to modules, administration, analytics, or adjust your left sidebar"}
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                            {onSaveSidebarPreferences && customizableModules.length > 0 && !isCustomizing && (
                                <button
                                    type="button"
                                    onClick={openCustomizer}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-[var(--org-rail-accent-soft)] hover:border-[var(--org-rail-accent-border)] hover:text-[var(--org-rail-accent)] text-xs font-semibold text-slate-700 transition-colors cursor-pointer shadow-2xs"
                                    title="Customize Left Sidebar modules & order"
                                >
                                    <i className="fa-solid fa-sliders text-[11px] org-accent-text"></i>
                                    <span>Customize Left Bar</span>
                                </button>
                            )}

                            {isCustomizing && (
                                <button
                                    type="button"
                                    onClick={() => setIsCustomizing(false)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-600 transition-colors cursor-pointer"
                                >
                                    <i className="fa-solid fa-arrow-left text-[10px]"></i>
                                    <span>Back to Apps</span>
                                </button>
                            )}

                            <button
                                type="button"
                                onClick={onClose}
                                className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 flex items-center justify-center transition-colors cursor-pointer"
                                title="Close (Esc)"
                            >
                                <i className="fa-solid fa-xmark text-sm"></i>
                            </button>
                        </div>
                    </div>

                    {/* Search & Category Pills */}
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <div className="flex items-center flex-1 bg-white border border-slate-200 rounded-xl px-3 py-1.5 org-focus-within-accent">
                            <i className="fa-solid fa-magnifying-glass text-xs text-slate-400 mr-2"></i>
                            <input
                                ref={filterInputRef}
                                type="text"
                                value={filter}
                                onChange={(e) => setFilter(e.target.value)}
                                placeholder={
                                    isCustomizing
                                        ? "Filter available modules to add..."
                                        : "Filter modules, masters, or reports..."
                                }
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

                        {!isCustomizing && (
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
                                                ? "text-white shadow-2xs"
                                                : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                                        }`}
                                        style={activeSection === tab.key ? { backgroundColor: "var(--org-rail-accent)" } : undefined}
                                    >
                                        {tab.label}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                </div>

                {/* Body */}
                {isCustomizing ? (
                    <div className="flex-1 overflow-y-auto p-4 space-y-5 thin-scrollbar">
                        {/* Active Left Sidebar Sequence */}
                        <div>
                            <div className="flex items-center justify-between px-1 mb-2.5">
                                <div className="flex items-center gap-2">
                                    <i className="fa-solid fa-bars-staggered text-[11px] org-accent-text"></i>
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                                        Shown in Left Sidebar ({selectedItems.length})
                                    </span>
                                </div>
                                <span className="text-[11px] text-slate-400">
                                    Drag or use arrows to reorder
                                </span>
                            </div>

                            {selectedItems.length === 0 ? (
                                <div className="p-6 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 text-center text-xs text-slate-500">
                                    No modules selected for the left sidebar. Add modules from the list below.
                                </div>
                            ) : (
                                <div className="space-y-1.5">
                                    {selectedItems.map((item, idx) => (
                                        <div
                                            key={item.id}
                                            draggable
                                            onDragStart={() => setDraggedId(item.id)}
                                            onDragOver={(e) => e.preventDefault()}
                                            onDrop={() => handleDropOnItem(item.id)}
                                            onDragEnd={() => setDraggedId(null)}
                                            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border bg-white transition-all cursor-grab active:cursor-grabbing ${
                                                draggedId === item.id
                                                    ? "opacity-50 border-[var(--org-rail-accent)] bg-[var(--org-rail-accent-soft)]"
                                                    : "border-slate-200/90 hover:border-[var(--org-rail-accent-border)] shadow-2xs"
                                            }`}
                                        >
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <i className="fa-solid fa-grip-vertical text-xs text-slate-300 shrink-0"></i>
                                                <span className="text-[10px] font-bold text-slate-400 w-4 text-center shrink-0">
                                                    {idx + 1}
                                                </span>
                                                <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-xs ${item.accent || "bg-slate-100 text-slate-600"}`}>
                                                    <i className={item.icon}></i>
                                                </div>
                                                <div className="min-w-0">
                                                    <span className="text-xs font-bold text-slate-800 block truncate">
                                                        {item.name}
                                                    </span>
                                                    <span className="text-[10px] text-slate-400 block truncate">
                                                        {item.groupLabel} &bull; Label: {item.label}
                                                    </span>
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-1 shrink-0">
                                                <button
                                                    type="button"
                                                    onClick={() => handleMove(idx, -1)}
                                                    disabled={idx === 0}
                                                    className="w-7 h-7 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
                                                    title="Move up"
                                                >
                                                    <i className="fa-solid fa-arrow-up text-[10px]"></i>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleMove(idx, 1)}
                                                    disabled={idx === selectedItems.length - 1}
                                                    className="w-7 h-7 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
                                                    title="Move down"
                                                >
                                                    <i className="fa-solid fa-arrow-down text-[10px]"></i>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleToggleModule(item.id)}
                                                    className="w-7 h-7 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 flex items-center justify-center transition-colors cursor-pointer ml-1"
                                                    title="Remove from Left Sidebar"
                                                >
                                                    <i className="fa-solid fa-minus text-[10px]"></i>
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Available Modules to Add */}
                        <div>
                            <div className="flex items-center gap-2 px-1 mb-2.5">
                                <i className="fa-solid fa-cubes text-[11px] text-slate-400"></i>
                                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                    Available Modules ({availableItems.length})
                                </span>
                            </div>

                            {availableItems.length === 0 ? (
                                <div className="p-5 rounded-xl border border-slate-200 bg-slate-50 text-center text-xs text-slate-400">
                                    {filter ? `No available modules match "${filter}"` : "All permitted modules are already in your left sidebar."}
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {availableItems.map((item) => (
                                        <button
                                            key={item.id}
                                            type="button"
                                            onClick={() => handleToggleModule(item.id)}
                                            className="group flex items-center justify-between gap-2.5 p-2.5 rounded-xl border border-slate-200/80 bg-white hover:border-[var(--org-rail-accent-border)] hover:bg-[var(--org-rail-accent-soft)] text-left transition-all cursor-pointer"
                                        >
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-xs ${item.accent || "bg-slate-100 text-slate-600"}`}>
                                                    <i className={item.icon}></i>
                                                </div>
                                                <div className="min-w-0">
                                                    <span className="text-xs font-bold text-slate-800 block truncate">
                                                        {item.name}
                                                    </span>
                                                    <span className="text-[10px] text-slate-400 block truncate">
                                                        {item.groupLabel}
                                                    </span>
                                                </div>
                                            </div>
                                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 group-hover:bg-[var(--org-rail-accent)] text-slate-600 group-hover:text-white text-[10px] font-bold transition-colors shrink-0">
                                                <i className="fa-solid fa-plus text-[9px]"></i>
                                                Add
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                ) : (
                    /* Launcher Grid */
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
                                                            ? "bg-[var(--org-rail-accent-soft)] border-[var(--org-rail-accent-border)] ring-1 ring-[var(--org-rail-accent)]/20"
                                                            : "bg-white border-slate-200/80 hover:border-[var(--org-rail-accent-border)] hover:bg-slate-50"
                                                    }`}
                                                >
                                                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-sm transition-transform group-hover:scale-105 ${item.accent || "bg-slate-100 text-slate-600"}`}>
                                                        <i className={item.icon}></i>
                                                    </div>
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex items-center justify-between gap-1">
                                                            <span className={`text-xs font-bold truncate ${active ? "org-accent-text" : "text-slate-800 group-hover:text-[var(--org-rail-accent)]"}`}>
                                                                {item.name}
                                                            </span>
                                                            {item.badge > 0 && (
                                                                <span
                                                                    className="px-1.5 py-0.5 rounded-full text-white text-[9px] font-extrabold leading-none shrink-0"
                                                                    style={{ backgroundColor: "var(--org-rail-accent)" }}
                                                                >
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
                )}

                {/* Footer */}
                {isCustomizing ? (
                    <div className="px-4 py-3 bg-slate-50 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
                        <button
                            type="button"
                            onClick={handleResetDefault}
                            className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-600 transition-colors cursor-pointer"
                        >
                            Reset Default
                        </button>

                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setIsCustomizing(false)}
                                className="px-3.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-600 transition-colors cursor-pointer"
                            >
                                Cancel
                            </button>
                            <ThemedButton
                                type="button"
                                onClick={handleSaveLayout}
                                disabled={savingPrefs}
                                loading={savingPrefs}
                                variant="primary"
                                size="sm"
                                className="rounded-xl"
                            >
                                <span>{savingPrefs ? "Saving..." : "Save Layout"}</span>
                            </ThemedButton>
                        </div>
                    </div>
                ) : (
                    <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
                        <span>Click any tile to navigate</span>
                        <span>Press <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded text-[10px] font-semibold text-slate-500">ESC</kbd> to close</span>
                    </div>
                )}
            </div>
        </div>
    );
}
