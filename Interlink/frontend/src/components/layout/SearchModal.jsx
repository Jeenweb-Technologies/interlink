import { useState, useEffect, useRef, useMemo } from "react";
import { searchAllRecords } from "../../api/searchApi";
import { getProjects } from "../../api/projectApi";
import { getTasks } from "../../api/taskApi";

const SEARCH_TABS = [
    { key: "all", label: "All" },
    { key: "pages", label: "Pages" },
    { key: "projects", label: "Projects" },
    { key: "tasks", label: "Tasks" },
    { key: "tickets", label: "Tickets" },
    { key: "documents", label: "Documents" },
    { key: "notes", label: "Notes" },
    { key: "users", label: "Users" },
    { key: "messages", label: "Messages" },
    { key: "expenses", label: "Expenses" },
];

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
 * Large centered Spotlight / Command-Palette search modal (Ctrl+K, TopBar bar, or LeftRail icon).
 */
export default function SearchModal({
    isOpen,
    onClose,
    onNavigate,
    isDeveloper,
    hasModule,
    searchPages = [],
    quickActions = [],
}) {
    const [searchQuery, setSearchQuery] = useState("");
    const [activeTab, setActiveTab] = useState("all");
    const [loadingSearch, setLoadingSearch] = useState(false);
    const [rawSearchResults, setRawSearchResults] = useState(EMPTY_RESULTS);
    const [rawSearchTotal, setRawSearchTotal] = useState(0);
    const [recentSearches, setRecentSearches] = useState(() => {
        try {
            return JSON.parse(localStorage.getItem("interlink_recent_searches") || "[]");
        } catch {
            return [];
        }
    });

    const inputRef = useRef(null);

    useEffect(() => {
        if (!isOpen) return;
        const timer = setTimeout(() => inputRef.current?.focus(), 30);
        return () => clearTimeout(timer);
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e) => {
            if (e.key === "Escape") {
                e.preventDefault();
                onClose();
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isOpen, onClose]);

    const hasMinQuery = !isDeveloper && searchQuery.trim().length >= 2;

    // Debounced live universal search across all records
    useEffect(() => {
        if (!isOpen || !hasMinQuery) {
            return;
        }

        let cancelled = false;
        const timer = setTimeout(async () => {
            setLoadingSearch(true);
            try {
                const res = await searchAllRecords(searchQuery.trim());
                if (cancelled) return;
                if (res?.data?.success && res.data.results) {
                    setRawSearchResults({ ...EMPTY_RESULTS, ...res.data.results });
                    setRawSearchTotal(res.data.total || 0);
                } else {
                    const [projRes, taskRes] = await Promise.allSettled([
                        hasModule("projects") ? getProjects({ search: searchQuery.trim() }) : Promise.resolve(null),
                        hasModule("tasks") ? getTasks({ search: searchQuery.trim() }) : Promise.resolve(null),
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
                    setRawSearchResults({
                        ...EMPTY_RESULTS,
                        projects: projs.slice(0, 6).map((p) => ({ id: p.id, title: p.name, subtitle: p.code, status: p.status })),
                        tasks: tsks.slice(0, 6).map((t) => ({ id: t.id, title: t.title, subtitle: t.task_code, priority: t.priority })),
                    });
                    setRawSearchTotal(projs.length + tsks.length);
                }
            } catch (err) {
                console.error("Search error:", err);
            } finally {
                if (!cancelled) setLoadingSearch(false);
            }
        }, 200);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [searchQuery, isDeveloper, isOpen, hasModule, hasMinQuery]);

    const searchResults = hasMinQuery ? rawSearchResults : EMPTY_RESULTS;
    const searchTotal = hasMinQuery ? rawSearchTotal : 0;

    const filteredPages = useMemo(() => {
        if (!searchQuery.trim()) return searchPages.slice(0, 6);
        const q = searchQuery.toLowerCase();
        return searchPages.filter(
            (p) => p.title.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)
        );
    }, [searchPages, searchQuery]);

    const handleSelect = (path) => {
        if (searchQuery.trim()) {
            setRecentSearches((prev) => {
                const updated = [
                    searchQuery.trim(),
                    ...prev.filter((q) => q.toLowerCase() !== searchQuery.trim().toLowerCase()),
                ].slice(0, 6);
                localStorage.setItem("interlink_recent_searches", JSON.stringify(updated));
                return updated;
            });
        }
        onClose();
        onNavigate(path);
    };

    if (!isOpen) return null;

    const showCategory = (key) => activeTab === "all" || activeTab === key;
    const hasQuery = searchQuery.trim().length > 0;

    return (
        <div
            className="fixed inset-0 z-[80] flex items-start justify-center pt-10 sm:pt-16 px-3 sm:px-6 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150"
            onClick={onClose}
        >
            <div
                className="w-full max-w-3xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[82vh] animate-in zoom-in-95 slide-in-from-top-2 duration-150"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Big Search Input Bar */}
                <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-200 bg-white">
                    <i className={`fa-solid fa-magnifying-glass text-base shrink-0 ${loadingSearch ? "text-blue-600" : "text-slate-400"}`}></i>
                    <input
                        ref={inputRef}
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search projects, tasks, tickets, people, notes, documents, or jump to any page..."
                        className="flex-1 min-w-0 bg-transparent text-sm sm:text-base text-slate-900 placeholder:text-slate-400 focus:outline-none"
                    />
                    {loadingSearch && (
                        <i className="fa-solid fa-circle-notch fa-spin text-blue-600 text-sm shrink-0"></i>
                    )}
                    {searchQuery && (
                        <button
                            type="button"
                            onClick={() => {
                                setSearchQuery("");
                                inputRef.current?.focus();
                            }}
                            className="px-2 py-1 rounded-lg text-xs font-semibold text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                            Clear
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-500 transition-colors cursor-pointer shrink-0"
                    >
                        ESC
                    </button>
                </div>

                {/* Category Filter Tabs */}
                {!isDeveloper && (
                    <div className="px-4 py-2 bg-slate-50/90 border-b border-slate-100 flex items-center gap-1.5 overflow-x-auto thin-scrollbar">
                        {SEARCH_TABS.map((tab) => (
                            <button
                                key={tab.key}
                                type="button"
                                onClick={() => setActiveTab(tab.key)}
                                className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                                    activeTab === tab.key
                                        ? "bg-blue-600 text-white shadow-2xs"
                                        : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                                }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                )}

                {/* Recent Searches Strip */}
                {!hasQuery && recentSearches.length > 0 && (
                    <div className="px-5 py-2.5 bg-slate-50/60 border-b border-slate-100 flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Recent:</span>
                        {recentSearches.map((term, idx) => (
                            <button
                                key={idx}
                                type="button"
                                onClick={() => setSearchQuery(term)}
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
                            Clear history
                        </button>
                    </div>
                )}

                {/* Modal Results Body */}
                <div className="flex-1 overflow-y-auto p-4 space-y-4 thin-scrollbar">
                    {hasQuery && !isDeveloper && searchTotal === 0 && filteredPages.length === 0 && !loadingSearch && (
                        <div className="py-12 text-center text-slate-400">
                            <i className="fa-solid fa-magnifying-glass text-3xl text-slate-200 mb-3"></i>
                            <p className="text-sm font-semibold text-slate-600">No matches found for "{searchQuery}"</p>
                            <p className="text-xs text-slate-400 mt-1">Try searching project names, task titles, ticket codes, people, or page names.</p>
                        </div>
                    )}

                    {hasQuery && isDeveloper && filteredPages.length === 0 && (
                        <div className="py-12 text-center text-slate-400">
                            <i className="fa-solid fa-folder-open text-3xl text-slate-200 mb-3"></i>
                            <p className="text-sm font-semibold text-slate-600">No developer pages found for "{searchQuery}"</p>
                        </div>
                    )}

                    {/* Live Record Results */}
                    {hasQuery && !isDeveloper && (
                        <>
                            {showCategory("projects") && searchResults.projects?.length > 0 && (
                                <ResultGroup
                                    title={`Projects (${searchResults.projects.length})`}
                                    icon="fa-solid fa-diagram-project text-blue-500"
                                    items={searchResults.projects}
                                    onSelect={(p) => handleSelect(`/projects/${p.id}`)}
                                    getSubtitle={(p) => `${p.subtitle ? `Code: ${p.subtitle}` : ""}${p.status ? ` • ${p.status}` : ""}`}
                                    getBadge={(p) => ({ label: p.status || "Project", cls: "bg-blue-100 text-blue-700" })}
                                />
                            )}

                            {showCategory("tasks") && searchResults.tasks?.length > 0 && (
                                <ResultGroup
                                    title={`Tasks (${searchResults.tasks.length})`}
                                    icon="fa-solid fa-list-check text-emerald-500"
                                    items={searchResults.tasks}
                                    onSelect={() => handleSelect("/tasks")}
                                    getSubtitle={(t) => `${t.subtitle ? `${t.subtitle} • ` : ""}Priority: ${t.priority || "Normal"}`}
                                    getBadge={(t) => ({ label: t.status || "Task", cls: "bg-emerald-100 text-emerald-700" })}
                                />
                            )}

                            {showCategory("tickets") && searchResults.tickets?.length > 0 && (
                                <ResultGroup
                                    title={`Support Tickets (${searchResults.tickets.length})`}
                                    icon="fa-solid fa-ticket text-blue-600"
                                    items={searchResults.tickets}
                                    onSelect={(tk) => handleSelect(`/tickets/${tk.id}`)}
                                    getSubtitle={(tk) => `${tk.subtitle || ""} • Priority: ${tk.priority || "Medium"}`}
                                    getBadge={(tk) => ({ label: String(tk.status || "open").replace(/_/g, " "), cls: "bg-blue-100 text-blue-700" })}
                                />
                            )}

                            {showCategory("expenses") && searchResults.expense_claims?.length > 0 && (
                                <ResultGroup
                                    title={`Expense Claims (${searchResults.expense_claims.length})`}
                                    icon="fa-solid fa-receipt text-emerald-600"
                                    items={searchResults.expense_claims}
                                    onSelect={(ex) => handleSelect(`/expenses/${ex.id}`)}
                                    getSubtitle={(ex) => ex.subtitle || ""}
                                    getBadge={(ex) => ({ label: ex.status || "Claim", cls: "bg-emerald-100 text-emerald-700" })}
                                />
                            )}

                            {showCategory("notes") && searchResults.notes?.length > 0 && (
                                <ResultGroup
                                    title={`Notes (${searchResults.notes.length})`}
                                    icon="fa-solid fa-note-sticky text-amber-500"
                                    items={searchResults.notes}
                                    onSelect={() => handleSelect("/notes")}
                                    getSubtitle={(n) => n.subtitle || ""}
                                    getBadge={(n) => ({ label: n.priority || "Note", cls: "bg-amber-100 text-amber-700" })}
                                />
                            )}

                            {showCategory("users") && searchResults.users?.length > 0 && (
                                <ResultGroup
                                    title={`Users (${searchResults.users.length})`}
                                    icon="fa-solid fa-users text-purple-500"
                                    items={searchResults.users}
                                    onSelect={() => handleSelect("/admin/dashboard")}
                                    getSubtitle={(u) => u.subtitle || ""}
                                    getBadge={(u) => ({ label: u.role || "Member", cls: "bg-purple-100 text-purple-700" })}
                                />
                            )}

                            {showCategory("documents") && searchResults.documents?.length > 0 && (
                                <ResultGroup
                                    title={`Documents (${searchResults.documents.length})`}
                                    icon="fa-solid fa-file-lines text-amber-500"
                                    items={searchResults.documents}
                                    onSelect={(d) => handleSelect(d.source === "edms" ? `/documents/${d.id}` : `/projects/${d.project_id}`)}
                                    getSubtitle={(d) => d.subtitle || ""}
                                    getBadge={() => ({ label: "Document", cls: "bg-amber-100 text-amber-700" })}
                                />
                            )}

                            {activeTab === "all" && searchResults.user_types?.length > 0 && (
                                <ResultGroup
                                    title={`Roles & User Types (${searchResults.user_types.length})`}
                                    icon="fa-solid fa-user-shield text-sky-500"
                                    items={searchResults.user_types}
                                    onSelect={() => handleSelect("/admin/user-types")}
                                    getSubtitle={(ut) => ut.subtitle || ""}
                                    getBadge={() => ({ label: "Role Master", cls: "bg-sky-100 text-sky-700" })}
                                />
                            )}

                            {activeTab === "all" && searchResults.audit_logs?.length > 0 && (
                                <ResultGroup
                                    title={`Activity Logs (${searchResults.audit_logs.length})`}
                                    icon="fa-solid fa-clock-rotate-left text-rose-500"
                                    items={searchResults.audit_logs}
                                    onSelect={() => handleSelect("/admin/report")}
                                    getSubtitle={(log) => log.subtitle || ""}
                                    getBadge={() => ({ label: "Audit", cls: "bg-rose-100 text-rose-700" })}
                                />
                            )}

                            {showCategory("messages") && searchResults.chat_messages?.length > 0 && (
                                <ResultGroup
                                    title={`Chat Messages (${searchResults.chat_messages.length})`}
                                    icon="fa-solid fa-comments text-blue-600"
                                    items={searchResults.chat_messages}
                                    onSelect={(cm) => handleSelect(`/chat?convId=${cm.conversation_id}&msgId=${cm.id}`)}
                                    getSubtitle={(cm) => cm.subtitle || ""}
                                    getBadge={() => ({ label: "Message", cls: "bg-blue-100 text-blue-700" })}
                                />
                            )}
                        </>
                    )}

                    {/* Navigation Pages */}
                    {showCategory("pages") && filteredPages.length > 0 && (
                        <div>
                            <div className="px-1 pb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                                {hasQuery ? "Matching Pages" : "Quick Navigation"}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                {filteredPages.map((page) => (
                                    <button
                                        key={page.id}
                                        type="button"
                                        onClick={() => handleSelect(page.path)}
                                        className="px-3 py-2.5 rounded-xl border border-slate-100 hover:border-blue-200 hover:bg-blue-50/50 transition-colors cursor-pointer flex items-center justify-between group text-left"
                                    >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <i className={`${page.icon} text-sm w-4 text-center shrink-0`}></i>
                                            <span className="text-xs sm:text-sm font-medium text-slate-700 group-hover:text-slate-900 truncate">
                                                {page.title}
                                            </span>
                                        </div>
                                        <span className="text-[10px] text-slate-400 font-semibold px-2 py-0.5 rounded bg-slate-100 shrink-0 ml-2">
                                            {page.category}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Quick Actions (when query is empty) */}
                    {!hasQuery && activeTab === "all" && quickActions.length > 0 && (
                        <div>
                            <div className="px-1 pb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                                Quick Actions
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {quickActions.map((action) => (
                                    <button
                                        key={action.id}
                                        type="button"
                                        onClick={() => handleSelect(action.path)}
                                        className="px-3.5 py-2.5 rounded-xl border border-slate-100 hover:border-blue-200 hover:bg-slate-50 transition-colors cursor-pointer flex items-center justify-between group text-left"
                                    >
                                        <div className="flex items-center gap-3 min-w-0">
                                            <i className={`${action.icon} text-base shrink-0`}></i>
                                            <div className="min-w-0">
                                                <span className="text-xs sm:text-sm font-semibold text-slate-800 block truncate">
                                                    {action.title}
                                                </span>
                                                <span className="text-[11px] text-slate-400 block truncate">
                                                    {action.subtitle}
                                                </span>
                                            </div>
                                        </div>
                                        <i className="fa-solid fa-arrow-right text-xs text-slate-300 group-hover:text-blue-500 transition-colors shrink-0 ml-2"></i>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="px-5 py-2.5 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-400 flex items-center justify-between">
                    <span>Universal Search &bull; Projects, Tasks, Tickets, People, Notes &amp; Docs</span>
                    <span className="hidden sm:inline">Shortcut: Ctrl + K</span>
                </div>
            </div>
        </div>
    );
}

function ResultGroup({ title, icon, items, onSelect, getSubtitle, getBadge }) {
    return (
        <div>
            <div className="px-1 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <i className={`${icon} text-[11px]`}></i>
                {title}
            </div>
            <div className="space-y-1">
                {items.map((item) => {
                    const badge = getBadge(item);
                    const sub = getSubtitle(item);
                    return (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => onSelect(item)}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-transparent hover:border-blue-200 hover:bg-blue-50/60 transition-colors cursor-pointer flex items-center justify-between group text-left"
                        >
                            <div className="min-w-0 pr-3">
                                <span className="text-xs sm:text-sm font-semibold text-slate-800 group-hover:text-blue-700 block truncate">
                                    {item.title}
                                </span>
                                {sub && (
                                    <span className="text-[11px] text-slate-400 block truncate">
                                        {sub}
                                    </span>
                                )}
                            </div>
                            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-md shrink-0 capitalize ${badge.cls}`}>
                                {badge.label}
                            </span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
