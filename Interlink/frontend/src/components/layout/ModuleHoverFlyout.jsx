import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from "react";
import { ArrowUpDown, ChevronDown, ChevronRight, Search, Star, X } from "lucide-react";
import { ThemedButton } from "../ui/ThemedControls";

/**
 * Shared hover-intent controller for LeftRail and RightRail flyouts.
 * Prevents accidental flicker on sweep and allows diagonal cursor movement into the popover.
 */
export function useHoverFlyout(hoverFlyouts = {}) {
    const [activeFlyout, setActiveFlyout] = useState(null); // { id, rect }
    const openTimerRef = useRef(null);
    const closeTimerRef = useRef(null);

    const clearTimers = useCallback(() => {
        if (openTimerRef.current) {
            clearTimeout(openTimerRef.current);
            openTimerRef.current = null;
        }
        if (closeTimerRef.current) {
            clearTimeout(closeTimerRef.current);
            closeTimerRef.current = null;
        }
    }, []);

    useEffect(() => () => clearTimers(), [clearTimers]);

    useEffect(() => {
        if (!activeFlyout) return undefined;
        const onKey = (e) => {
            if (e.key === "Escape") {
                clearTimers();
                setActiveFlyout(null);
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [activeFlyout, clearTimers]);

    const openForElement = useCallback(
        (moduleId, el) => {
            if (!moduleId || !hoverFlyouts?.[moduleId] || !el) return;
            if (typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches) {
                return;
            }
            if (closeTimerRef.current) {
                clearTimeout(closeTimerRef.current);
                closeTimerRef.current = null;
            }
            if (activeFlyout?.id === moduleId) return;
            if (openTimerRef.current) clearTimeout(openTimerRef.current);
            const rect = el.getBoundingClientRect();
            openTimerRef.current = setTimeout(() => {
                setActiveFlyout({ id: moduleId, rect });
            }, 110);
        },
        [hoverFlyouts, activeFlyout?.id]
    );

    const scheduleClose = useCallback(() => {
        if (openTimerRef.current) {
            clearTimeout(openTimerRef.current);
            openTimerRef.current = null;
        }
        if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
        closeTimerRef.current = setTimeout(() => {
            setActiveFlyout(null);
        }, 180);
    }, []);

    const cancelClose = useCallback(() => {
        if (closeTimerRef.current) {
            clearTimeout(closeTimerRef.current);
            closeTimerRef.current = null;
        }
    }, []);

    const closeNow = useCallback(() => {
        clearTimers();
        setActiveFlyout(null);
    }, [clearTimers]);

    return {
        activeFlyout,
        flyoutConfig: activeFlyout ? hoverFlyouts?.[activeFlyout.id] || null : null,
        openForElement,
        scheduleClose,
        cancelClose,
        closeNow,
    };
}

const SORT_MODES = [
    { key: "alphabetic", label: "Alphabetic" },
    { key: "recent", label: "Recently Updated" },
    { key: "priority", label: "Priority" },
];

const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 };

/**
 * Floating ProofHub-style temporary hover flyout for workspace/entity switchers
 * (Projects, Tasks, Calendar, Meetings, Notes, Attendance, Timesheets, etc.).
 * Supports opening rightward from LeftRail or leftward from RightRail.
 */
export default function ModuleHoverFlyout({
    config,
    anchorRect,
    side = "right",
    onMouseEnter,
    onMouseLeave,
    onNavigate,
    onClose,
}) {
    const flyoutRef = useRef(null);
    const caretRef = useRef(null);
    const [search, setSearch] = useState("");
    const [sortMode, setSortMode] = useState("alphabetic");
    const [listOpen, setListOpen] = useState(true);
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(() => Boolean(config?.loadItems));

    useEffect(() => {
        if (!config?.loadItems) {
            return undefined;
        }
        let active = true;
        config
            .loadItems()
            .then((res) => {
                if (active) setItems(Array.isArray(res) ? res : []);
            })
            .catch(() => {
                if (active) setItems([]);
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [config]);

    const processedItems = useMemo(() => {
        const q = search.trim().toLowerCase();
        let filtered = q
            ? items.filter(
                  (it) =>
                      (it.label || "").toLowerCase().includes(q) ||
                      (it.sublabel || "").toLowerCase().includes(q)
              )
            : [...items];

        if (config?.sortable) {
            if (sortMode === "alphabetic") {
                filtered.sort((a, b) => (a.label || "").localeCompare(b.label || ""));
            } else if (sortMode === "priority") {
                filtered.sort(
                    (a, b) =>
                        (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) ||
                        (a.label || "").localeCompare(b.label || "")
                );
            } else if (sortMode === "recent") {
                filtered.sort((a, b) =>
                    String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))
                );
            }
        }
        return filtered;
    }, [items, search, sortMode, config?.sortable]);

    useLayoutEffect(() => {
        const box = flyoutRef.current;
        const caret = caretRef.current;
        if (!box || !anchorRect) return;
        const viewportH = window.innerHeight || 800;
        const boxH = box.offsetHeight || 0;
        const top = Math.max(12, Math.min(anchorRect.top - 12, viewportH - boxH - 12));
        box.style.top = `${top}px`;

        if (caret) {
            const rawCaretTop = anchorRect.top + anchorRect.height / 2 - top - 6;
            if (rawCaretTop < 16 || rawCaretTop > boxH - 22) {
                caret.style.display = "none";
            } else {
                caret.style.display = "block";
                caret.style.top = `${Math.max(16, Math.min(rawCaretTop, boxH - 24))}px`;
            }
        }
    }, [anchorRect, items, loading, listOpen, search]);

    if (!config || !anchorRect) return null;

    const viewportH = typeof window !== "undefined" ? window.innerHeight : 800;
    const viewportW = typeof window !== "undefined" ? window.innerWidth : 1280;
    const initialTop = Math.max(12, anchorRect.top - 12);

    const positionStyle =
        side === "right"
            ? { top: `${initialTop}px`, left: `${anchorRect.right + 8}px`, maxHeight: `${viewportH - 24}px` }
            : { top: `${initialTop}px`, right: `${viewportW - anchorRect.left + 8}px`, maxHeight: `${viewportH - 24}px` };

    const activeSortLabel = SORT_MODES.find((s) => s.key === sortMode)?.label || "Alphabetic";

    const cycleSort = () => {
        const idx = SORT_MODES.findIndex((s) => s.key === sortMode);
        setSortMode(SORT_MODES[(idx + 1) % SORT_MODES.length].key);
    };

    const handleGo = (path) => {
        onClose?.();
        onNavigate(path);
    };

    return (
        <div
            ref={flyoutRef}
            role="dialog"
            aria-label={`${config.title} quick menu`}
            onMouseEnter={onMouseEnter}
            onMouseLeave={onMouseLeave}
            style={positionStyle}
            className="fixed z-[60] w-72 bg-white border border-[#E2E8F0] rounded-2xl shadow-2xl flex flex-col overflow-visible animate-in fade-in duration-150"
        >
            {/* Pointer Caret */}
            <span
                ref={caretRef}
                aria-hidden="true"
                className={`absolute w-3 h-3 bg-white rotate-45 border-[#E2E8F0] ${
                    side === "right"
                        ? "-left-1.5 border-l border-b"
                        : "-right-1.5 border-r border-t"
                }`}
            />

            {/* Header */}
            <div className="px-4 pt-3 pb-2 border-b border-[#EDF2F7] flex items-center justify-between shrink-0">
                <span className="text-xs font-bold uppercase tracking-wider text-[#5B6573]">
                    {config.title}
                </span>
                <button
                    type="button"
                    onClick={onClose}
                    className="w-6 h-6 rounded-md text-[#94A3B8] hover:text-[#17212F] hover:bg-[#F6F8FB] flex items-center justify-center cursor-pointer"
                    aria-label="Close flyout"
                >
                    <X className="w-3.5 h-3.5" />
                </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2 thin-scrollbar">
                {/* Preset Scopes / Views */}
                {config.presets?.length > 0 && (
                    <div className="space-y-0.5">
                        {config.presets.map((preset) => (
                            <button
                                key={preset.id}
                                type="button"
                                onClick={() => handleGo(preset.path)}
                                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-[13px] font-medium text-[#17212F] hover:bg-[#F6F8FB] hover:text-[var(--org-rail-accent)] transition-colors cursor-pointer text-left group"
                            >
                                <span className="flex items-center gap-2.5 min-w-0">
                                    <i className={`${preset.icon} text-xs w-4 text-center text-[#5B6573] group-hover:text-[var(--org-rail-accent)] shrink-0`}></i>
                                    <span className="truncate">{preset.label}</span>
                                </span>
                                {preset.badge > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                                        {preset.badge}
                                    </span>
                                )}
                            </button>
                        ))}
                    </div>
                )}

                {/* Quick Filters */}
                {config.quickFilters?.length > 0 && (
                    <div className="pt-1.5 border-t border-[#EDF2F7] space-y-0.5">
                        {config.quickFilters.map((qf) => (
                            <button
                                key={qf.id}
                                type="button"
                                onClick={() => handleGo(qf.path)}
                                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-[#5B6573] hover:bg-[#F6F8FB] hover:text-[#17212F] transition-colors cursor-pointer text-left"
                            >
                                <i className={`${qf.icon} text-xs w-4 text-center shrink-0`}></i>
                                <span className="truncate">{qf.label}</span>
                            </button>
                        ))}
                    </div>
                )}

                {/* Search + Sort Bar (ProofHub Projects Flyout style) */}
                {(config.searchable || config.sortable) && config.loadItems && (
                    <div className="pt-1.5 border-t border-[#EDF2F7]">
                        <div className="flex items-center bg-[#EDF2F7]/80 border border-[#E2E8F0] rounded-full overflow-hidden focus-within:bg-white focus-within:border-[var(--org-rail-accent)] transition-colors">
                            {config.sortable && (
                                <button
                                    type="button"
                                    onClick={cycleSort}
                                    title={`Sort: ${activeSortLabel} (click to switch)`}
                                    className="px-2.5 py-1.5 border-r border-[#E2E8F0] org-accent-text hover:bg-[var(--org-rail-accent-soft)] flex items-center justify-center cursor-pointer shrink-0"
                                >
                                    <ArrowUpDown className="w-3.5 h-3.5" />
                                </button>
                            )}
                            <div className="flex items-center flex-1 px-2.5 py-1.5 gap-1.5 min-w-0">
                                <Search className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                                <input
                                    type="text"
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder={config.searchPlaceholder || "Search"}
                                    className="w-full text-xs text-[#17212F] placeholder:text-[#94A3B8] bg-transparent focus:outline-none"
                                />
                                {search && (
                                    <button
                                        type="button"
                                        onClick={() => setSearch("")}
                                        className="text-[#94A3B8] hover:text-[#17212F] cursor-pointer"
                                    >
                                        <X className="w-3 h-3" />
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {/* Dynamic Items List */}
                {config.loadItems && (
                    <div className="space-y-1 pt-0.5">
                        <button
                            type="button"
                            onClick={() => setListOpen((v) => !v)}
                            className="w-full flex items-center justify-between px-2 py-1 text-xs font-semibold text-[#5B6573] hover:text-[#17212F] cursor-pointer"
                        >
                            <span className="flex items-center gap-1.5">
                                {listOpen ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                )}
                                <span>
                                    {config.sortable ? activeSortLabel : config.sectionLabel || "Items"}
                                </span>
                            </span>
                            {!loading && (
                                <span className="text-[10px] font-bold text-[#94A3B8]">
                                    {processedItems.length}
                                </span>
                            )}
                        </button>

                        {listOpen && (
                            <div className="space-y-0.5 pr-0.5">
                                {loading ? (
                                    <div className="space-y-1.5 px-2 py-2 animate-pulse">
                                        <div className="h-6 bg-slate-100 rounded-lg" />
                                        <div className="h-6 bg-slate-100 rounded-lg" />
                                        <div className="h-6 bg-slate-100 rounded-lg" />
                                    </div>
                                ) : processedItems.length === 0 ? (
                                    <p className="px-3 py-2 text-xs text-[#94A3B8]">
                                        {search ? `No results for "${search}"` : config.emptyText || "Nothing to show"}
                                    </p>
                                ) : (
                                    processedItems.map((item) => (
                                        <button
                                            key={item.id}
                                            type="button"
                                            title={item.sublabel ? `${item.label} (${item.sublabel})` : item.label}
                                            onClick={() => handleGo(item.path)}
                                            className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-[13px] font-medium text-[#17212F] hover:bg-[var(--org-rail-accent-soft)] hover:text-[var(--org-rail-accent)] transition-colors cursor-pointer text-left group"
                                        >
                                            <span className="flex items-center gap-2 min-w-0">
                                                <Star
                                                    className={`w-3.5 h-3.5 shrink-0 ${
                                                        item.starred
                                                            ? "text-emerald-500 fill-emerald-500/20"
                                                            : "text-[#94A3B8] group-hover:text-[var(--org-rail-accent)]"
                                                    }`}
                                                />
                                                <span className="truncate">{item.label}</span>
                                            </span>
                                            {item.sublabel && (
                                                <span className="text-[10px] font-mono text-[#94A3B8] shrink-0 uppercase">
                                                    {item.sublabel}
                                                </span>
                                            )}
                                        </button>
                                    ))
                                )}
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Footer Quick Create Action */}
            {config.footerAction && (
                <div className="px-2.5 py-2 border-t border-[#EDF2F7] bg-[#F6F8FB]/70 rounded-b-2xl shrink-0">
                    <ThemedButton
                        type="button"
                        onClick={() => handleGo(config.footerAction.path)}
                        variant="primary"
                        size="sm"
                        className="w-full rounded-xl"
                    >
                        {config.footerAction.icon && (
                            <i className={`${config.footerAction.icon} text-[11px]`}></i>
                        )}
                        <span>{config.footerAction.label}</span>
                    </ThemedButton>
                </div>
            )}
        </div>
    );
}
