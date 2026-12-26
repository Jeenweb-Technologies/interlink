import { useState, useEffect, useRef, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { usePermission } from "../../context/PermissionContext";
import { buildNavigationModel } from "./navigationConfig";
import { searchAllRecords } from "../../api/searchApi";
import { getProjects } from "../../api/projectApi";
import { getTasks } from "../../api/taskApi";

const EMPTY_RESULTS = {
    projects: [],
    tasks: [],
    tickets: [],
    expense_claims: [],
    notes: [],
    users: [],
    documents: [],
    user_types: [],
    audit_logs: [],
    chat_messages: [],
};

/**
 * Centered interactive spotlight search bar rendered directly on the Dashboard.
 */
export default function DashboardSearchBar({ user = {}, isAdmin = false, isDeveloper = false }) {
    const navigate = useNavigate();
    const { hasModule, hasPermission } = usePermission();

    const [query, setQuery] = useState("");
    const [isOpen, setIsOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [rawResults, setRawResults] = useState(EMPTY_RESULTS);
    const [rawTotal, setRawTotal] = useState(0);
    const [recentSearches, setRecentSearches] = useState(() => {
        try {
            return JSON.parse(localStorage.getItem("interlink_recent_searches") || "[]");
        } catch {
            return [];
        }
    });

    const containerRef = useRef(null);
    const inputRef = useRef(null);

    const nav = useMemo(
        () =>
            buildNavigationModel({
                isAdmin,
                isDeveloper,
                hasModule,
                hasPermission,
            }),
        [isAdmin, isDeveloper, hasModule, hasPermission]
    );

    useEffect(() => {
        const handleOutside = (e) => {
            if (containerRef.current && !containerRef.current.contains(e.target)) {
                setIsOpen(false);
            }
        };
        const handleKey = (e) => {
            if (e.key === "Escape") {
                setIsOpen(false);
                inputRef.current?.blur();
            }
        };
        document.addEventListener("mousedown", handleOutside);
        window.addEventListener("keydown", handleKey);
        return () => {
            document.removeEventListener("mousedown", handleOutside);
            window.removeEventListener("keydown", handleKey);
        };
    }, []);

    const trimmed = query.trim();
    const hasMinQuery = !isDeveloper && trimmed.length >= 2;

    useEffect(() => {
        if (!isOpen || !hasMinQuery) return;

        let cancelled = false;
        const timer = setTimeout(async () => {
            setLoading(true);
            try {
                const res = await searchAllRecords(trimmed);
                if (cancelled) return;
                if (res?.data?.success && res.data.results) {
                    setRawResults({ ...EMPTY_RESULTS, ...res.data.results });
                    setRawTotal(res.data.total || 0);
                } else {
                    const [projRes, taskRes] = await Promise.allSettled([
                        hasModule("projects") ? getProjects({ search: trimmed }) : Promise.resolve(null),
                        hasModule("tasks") ? getTasks({ search: trimmed }) : Promise.resolve(null),
                    ]);
                    if (cancelled) return;
                    const projs =
                        projRes.status === "fulfilled" && projRes.value?.data
                            ? projRes.value.data.projects || (Array.isArray(projRes.value.data) ? projRes.value.data : [])
                            : [];
                    const tsks =
                        taskRes.status === "fulfilled" && taskRes.value?.data
                            ? taskRes.value.data.tasks || (Array.isArray(taskRes.value.data) ? taskRes.value.data : [])
                            : [];
                    setRawResults({
                        ...EMPTY_RESULTS,
                        projects: projs.slice(0, 5).map((p) => ({ id: p.id, title: p.name, subtitle: p.code, status: p.status })),
                        tasks: tsks.slice(0, 5).map((t) => ({ id: t.id, title: t.title, subtitle: t.task_code, priority: t.priority })),
                    });
                    setRawTotal(projs.length + tsks.length);
                }
            } catch {
                // ignore transient errors
            } finally {
                if (!cancelled) setLoading(false);
            }
        }, 200);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [trimmed, isDeveloper, isOpen, hasModule, hasMinQuery]);

    const results = hasMinQuery ? rawResults : EMPTY_RESULTS;
    const total = hasMinQuery ? rawTotal : 0;

    const filteredPages = useMemo(() => {
        if (!trimmed) return nav.searchPages.slice(0, 6);
        const q = trimmed.toLowerCase();
        return nav.searchPages
            .filter((p) => p.title.toLowerCase().includes(q) || p.category.toLowerCase().includes(q))
            .slice(0, 6);
    }, [nav.searchPages, trimmed]);

    const handleSelect = (path) => {
        if (trimmed) {
            setRecentSearches((prev) => {
                const updated = [
                    trimmed,
                    ...prev.filter((item) => item.toLowerCase() !== trimmed.toLowerCase()),
                ].slice(0, 6);
                localStorage.setItem("interlink_recent_searches", JSON.stringify(updated));
                return updated;
            });
        }
        setIsOpen(false);
        navigate(path);
    };

    const hasQuery = trimmed.length > 0;

    return (
        <div ref={containerRef} className="relative w-full max-w-2xl mx-auto">
            <div
                className={`flex items-center gap-3 px-4 py-3 bg-white rounded-2xl border transition-all duration-150 ${
                    isOpen
                        ? "shadow-lg"
                        : "border-slate-200/90 shadow-xs hover:border-slate-300 hover:shadow-sm"
                }`}
                style={
                    isOpen
                        ? {
                              borderColor: "var(--org-rail-accent, #2878C7)",
                              boxShadow: "0 0 0 4px var(--org-rail-accent-soft-badge, rgba(0, 86, 207, 0.12))",
                          }
                        : undefined
                }
            >
                <i
                    className={`fa-solid ${
                        loading ? "fa-circle-notch fa-spin org-accent-text" : "fa-magnifying-glass text-slate-400"
                    } text-sm shrink-0`}
                ></i>
                <input
                    ref={inputRef}
                    type="text"
                    value={query}
                    onFocus={() => setIsOpen(true)}
                    onChange={(e) => {
                        setQuery(e.target.value);
                        if (!isOpen) setIsOpen(true);
                    }}
                    placeholder={`Search projects, tasks, tickets, docs, or jump anywhere${user?.name ? "" : "..."}...`}
                    aria-label="Search workspace"
                    className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
                {query && (
                    <button
                        type="button"
                        onClick={() => {
                            setQuery("");
                            inputRef.current?.focus();
                        }}
                        className="px-2 py-0.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                    >
                        Clear
                    </button>
                )}
                <kbd className="hidden sm:inline-flex items-center shrink-0 whitespace-nowrap px-2 py-0.5 text-[10px] font-semibold text-slate-400 bg-slate-50 border border-slate-200 rounded-md">
                    Ctrl + K
                </kbd>
            </div>

            {isOpen && (
                <div className="absolute left-0 right-0 top-full mt-2 bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden z-40 max-h-[65vh] flex flex-col animate-in fade-in slide-in-from-top-1 duration-150">
                    {/* Recent searches strip */}
                    {!hasQuery && recentSearches.length > 0 && (
                        <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-100 flex items-center gap-2 flex-wrap">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Recent:</span>
                            {recentSearches.map((term, idx) => (
                                <button
                                    key={idx}
                                    type="button"
                                    onClick={() => setQuery(term)}
                                    className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-xs text-slate-600 hover:border-blue-400 hover:text-blue-600 transition-colors cursor-pointer"
                                >
                                    {term}
                                </button>
                            ))}
                            <button
                                type="button"
                                onClick={() => {
                                    setRecentSearches([]);
                                    localStorage.removeItem("interlink_recent_searches");
                                }}
                                className="text-[11px] text-slate-400 hover:text-rose-500 ml-auto cursor-pointer"
                            >
                                Clear
                            </button>
                        </div>
                    )}

                    <div className="overflow-y-auto p-3.5 space-y-4 thin-scrollbar">
                        {hasQuery && total === 0 && filteredPages.length === 0 && !loading && (
                            <div className="py-8 text-center text-slate-400">
                                <i className="fa-solid fa-magnifying-glass text-2xl text-slate-200 mb-2"></i>
                                <p className="text-sm font-semibold text-slate-600">No matches found for &ldquo;{query}&rdquo;</p>
                                <p className="text-xs text-slate-400 mt-0.5">Try searching project names, tasks, tickets, or page titles.</p>
                            </div>
                        )}

                        {hasQuery && !isDeveloper && (
                            <>
                                <SearchGroup
                                    title="Projects"
                                    icon="fa-solid fa-diagram-project text-blue-500"
                                    items={results.projects}
                                    onSelect={(p) => handleSelect(`/projects/${p.id}`)}
                                    getSubtitle={(p) => `${p.subtitle ? `Code: ${p.subtitle}` : ""}${p.status ? ` • ${p.status}` : ""}`}
                                    getBadge={(p) => p.status || "Project"}
                                />
                                <SearchGroup
                                    title="Tasks"
                                    icon="fa-solid fa-list-check text-emerald-500"
                                    items={results.tasks}
                                    onSelect={() => handleSelect("/tasks")}
                                    getSubtitle={(t) => `${t.subtitle ? `${t.subtitle} • ` : ""}Priority: ${t.priority || "Normal"}`}
                                    getBadge={(t) => t.status || "Task"}
                                />
                                <SearchGroup
                                    title="Support Tickets"
                                    icon="fa-solid fa-ticket text-blue-600"
                                    items={results.tickets}
                                    onSelect={(tk) => handleSelect(`/tickets/${tk.id}`)}
                                    getSubtitle={(tk) => `${tk.subtitle || ""} • Priority: ${tk.priority || "Medium"}`}
                                    getBadge={(tk) => String(tk.status || "open").replace(/_/g, " ")}
                                />
                                <SearchGroup
                                    title="Documents"
                                    icon="fa-solid fa-file-lines text-amber-500"
                                    items={results.documents}
                                    onSelect={(d) => handleSelect(d.source === "edms" ? `/documents/${d.id}` : `/projects/${d.project_id}`)}
                                    getSubtitle={(d) => d.subtitle || ""}
                                    getBadge={() => "Document"}
                                />
                                <SearchGroup
                                    title="Notes"
                                    icon="fa-solid fa-note-sticky text-amber-500"
                                    items={results.notes}
                                    onSelect={() => handleSelect("/notes")}
                                    getSubtitle={(n) => n.subtitle || ""}
                                    getBadge={(n) => n.priority || "Note"}
                                />
                                <SearchGroup
                                    title="Expense Claims"
                                    icon="fa-solid fa-receipt text-emerald-600"
                                    items={results.expense_claims}
                                    onSelect={(ex) => handleSelect(`/expenses/${ex.id}`)}
                                    getSubtitle={(ex) => ex.subtitle || ""}
                                    getBadge={(ex) => ex.status || "Claim"}
                                />
                                <SearchGroup
                                    title="Users"
                                    icon="fa-solid fa-users text-purple-500"
                                    items={results.users}
                                    onSelect={() => handleSelect("/admin/dashboard")}
                                    getSubtitle={(u) => u.subtitle || ""}
                                    getBadge={(u) => u.role || "Member"}
                                />
                                <SearchGroup
                                    title="Chat Messages"
                                    icon="fa-solid fa-comments text-blue-600"
                                    items={results.chat_messages}
                                    onSelect={(cm) => handleSelect(`/chat?convId=${cm.conversation_id}&msgId=${cm.id}`)}
                                    getSubtitle={(cm) => cm.subtitle || ""}
                                    getBadge={() => "Message"}
                                />
                            </>
                        )}

                        {filteredPages.length > 0 && (
                            <div>
                                <div className="px-1 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                    {hasQuery ? "Matching Pages" : "Quick Navigation"}
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                    {filteredPages.map((page) => (
                                        <button
                                            key={page.id}
                                            type="button"
                                            onClick={() => handleSelect(page.path)}
                                            className="px-3 py-2 rounded-xl border border-slate-100 org-accent-hover-card transition-colors cursor-pointer flex items-center justify-between group text-left"
                                        >
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <i className={`${page.icon} text-xs w-4 text-center shrink-0`}></i>
                                                <span className="text-xs font-medium text-slate-700 group-hover:text-slate-900 truncate">
                                                    {page.title}
                                                </span>
                                            </div>
                                            <span className="text-[10px] text-slate-400 font-semibold px-1.5 py-0.5 rounded bg-slate-100 shrink-0 ml-2">
                                                {page.category}
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {!hasQuery && nav.quickActions.length > 0 && (
                            <div>
                                <div className="px-1 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                    Quick Actions
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                    {nav.quickActions.slice(0, 4).map((action) => (
                                        <button
                                            key={action.id}
                                            type="button"
                                            onClick={() => handleSelect(action.path)}
                                            className="px-3 py-2 rounded-xl border border-slate-100 org-accent-hover-card transition-colors cursor-pointer flex items-center justify-between group text-left"
                                        >
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <i className={`${action.icon} text-sm shrink-0`}></i>
                                                <div className="min-w-0">
                                                    <span className="text-xs font-semibold text-slate-800 block truncate">
                                                        {action.title}
                                                    </span>
                                                    <span className="text-[10px] text-slate-400 block truncate">
                                                        {action.subtitle}
                                                    </span>
                                                </div>
                                            </div>
                                            <i className="fa-solid fa-arrow-right text-[10px] text-slate-300 group-hover:text-blue-500 shrink-0 ml-2"></i>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

function SearchGroup({ title, icon, items = [], onSelect, getSubtitle, getBadge }) {
    if (!items || items.length === 0) return null;
    return (
        <div>
            <div className="px-1 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <i className={`${icon} text-[10px]`}></i>
                <span>{title} ({items.length})</span>
            </div>
            <div className="space-y-1">
                {items.slice(0, 5).map((item) => {
                    const sub = getSubtitle(item);
                    const badge = getBadge(item);
                    return (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => onSelect(item)}
                            className="w-full px-3 py-2 rounded-xl border border-transparent org-accent-hover-card transition-colors cursor-pointer flex items-center justify-between group text-left"
                        >
                            <div className="min-w-0 pr-3">
                                <span className="text-xs font-semibold text-slate-800 block truncate">
                                    {item.title}
                                </span>
                                {sub && (
                                    <span className="text-[11px] text-slate-400 block truncate">{sub}</span>
                                )}
                            </div>
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 shrink-0 capitalize">
                                {badge}
                            </span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
