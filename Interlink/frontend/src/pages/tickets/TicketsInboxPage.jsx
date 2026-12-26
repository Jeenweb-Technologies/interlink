import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import { useSubSidebarOverride } from "../../context/SubSidebarContext";
import { ThemedButton } from "../../components/ui/ThemedControls";
import {
    getTickets,
    getTicketMetadata,
    getTicketQueueSummary,
    updateTicket
} from "../../api/ticketApi";
import {
    TicketStatusBadge,
    TicketPriorityBadge,
    TicketSlaPill,
    TicketStateWrapper
} from "../../components/tickets/TicketBadges";

export default function TicketsInboxPage() {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [metadata, setMetadata] = useState({
        permissions: {},
        categories: [],
        queues: [],
        users: [],
        labels: []
    });
    const [queueSummary, setQueueSummary] = useState({ summary: {}, queues: [] });
    const [tickets, setTickets] = useState([]);
    const [pagination, setPagination] = useState({ total: 0, page: 1, totalPages: 1 });

    // Filters
    const [scope, setScope] = useState(() => searchParams.get("scope") || "all"); // all | my_requests | assigned_to_me | unassigned | escalated | sla_breached
    const [selectedQueueId, setSelectedQueueId] = useState(() => searchParams.get("queue") || "");
    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState("");
    const [priorityFilter, setPriorityFilter] = useState("");
    const [categoryFilter, setCategoryFilter] = useState("");
    const [page, setPage] = useState(1);

    const isAgent = Boolean(metadata.permissions?.isAgent || metadata.permissions?.isAdmin);

    const loadMetadataAndSummary = useCallback(async () => {
        try {
            const [metaRes, sumRes] = await Promise.all([
                getTicketMetadata(),
                getTicketQueueSummary()
            ]);
            if (metaRes.data?.data) setMetadata(metaRes.data.data);
            if (sumRes.data) setQueueSummary({ summary: sumRes.data.summary || {}, queues: sumRes.data.queues || [] });
        } catch (err) {
            if (err.response?.status === 403) {
                setPermissionDenied(true);
            }
        }
    }, []);

    const loadTickets = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const res = await getTickets({
                scope,
                queue_id: selectedQueueId || undefined,
                status: statusFilter || undefined,
                priority: priorityFilter || undefined,
                category_id: categoryFilter || undefined,
                search: search.trim() || undefined,
                page,
                limit: 25
            });
            setTickets(res.data?.tickets || []);
            setPagination(res.data?.pagination || { total: 0, page: 1, totalPages: 1 });
        } catch (err) {
            if (err.response?.status === 403) {
                setPermissionDenied(true);
            } else {
                setError(err.response?.data?.message || "Failed to load tickets.");
            }
        } finally {
            setLoading(false);
        }
    }, [scope, selectedQueueId, statusFilter, priorityFilter, categoryFilter, search, page]);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadMetadataAndSummary();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadMetadataAndSummary]);

    useEffect(() => {
        const timer = setTimeout(loadTickets, 200);
        return () => clearTimeout(timer);
    }, [loadTickets]);

    const handleQuickAssignToMe = async (e, ticket) => {
        e.stopPropagation();
        const user = JSON.parse(localStorage.getItem("user") || "{}");
        if (!user.id) return;
        try {
            await updateTicket(ticket.id, {
                assignee_id: user.id,
                status: ticket.status === "open" ? "in_progress" : ticket.status
            });
            toast.success(`${ticket.ticket_code} assigned to you`);
            loadTickets();
            loadMetadataAndSummary();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to assign ticket");
        }
    };

    const clearFilters = () => {
        setScope("all");
        setSelectedQueueId("");
        setSearch("");
        setStatusFilter("");
        setPriorityFilter("");
        setCategoryFilter("");
        setPage(1);
    };

    const hasActiveFilters = Boolean(
        scope !== "all" || selectedQueueId || search.trim() || statusFilter || priorityFilter || categoryFilter
    );

    const s = queueSummary.summary || {};

    useEffect(() => {
        const spScope = searchParams.get("scope");
        if (spScope) {
            setScope(spScope);
            setSelectedQueueId("");
            setStatusFilter("");
            setPage(1);
            const next = new URLSearchParams(searchParams);
            next.delete("scope");
            setSearchParams(next, { replace: true });
        }
    }, [searchParams, setSearchParams]);

    const ticketSubSidebarConfig = useMemo(() => {
        const viewItems = [
            { key: "all", label: "All Accessible Tickets", icon: "fa-solid fa-layer-group", count: Number(s.active_total || 0) },
            { key: "my_requests", label: "My Requests", icon: "fa-solid fa-user", count: Number(s.my_requests_count || 0) },
            ...(isAgent
                ? [
                      { key: "assigned_to_me", label: "Assigned to Me", icon: "fa-solid fa-user-check", count: Number(s.assigned_to_me_count || 0) },
                      { key: "unassigned", label: "Unassigned Triage", icon: "fa-solid fa-inbox", count: Number(s.unassigned || 0) },
                      { key: "escalated", label: "Escalated", icon: "fa-solid fa-fire", count: Number(s.escalated_count || 0) },
                      { key: "sla_breached", label: "SLA Breached", icon: "fa-solid fa-triangle-exclamation", count: Number(s.sla_breached_count || 0) },
                  ]
                : []),
        ].map((item) => ({
            id: `tkt-view-${item.key}`,
            label: item.label,
            icon: item.icon,
            count: item.count,
            active: scope === item.key && !selectedQueueId,
            onClick: () => {
                setScope(item.key);
                setSelectedQueueId("");
                setStatusFilter("");
                setPage(1);
            },
        }));

        const queueItems = (queueSummary.queues || []).map((q) => {
            const active = String(selectedQueueId) === String(q.id);
            const missingAgents =
                isAgent &&
                (q.assignment_strategy === "round_robin" || q.assignment_strategy === "least_loaded") &&
                Number(q.agent_count || 0) === 0;
            return {
                id: `tkt-queue-${q.id}`,
                label: q.name,
                title: missingAgents ? "Auto-assign enabled with 0 available agents" : q.name,
                icon: missingAgents ? "fa-solid fa-triangle-exclamation" : "fa-solid fa-headset",
                count: Number(q.active_count || 0),
                active,
                onClick: () => {
                    setSelectedQueueId(active ? "" : String(q.id));
                    setScope("all");
                    setPage(1);
                },
            };
        });

        return {
            excludeSectionIds: ["tkt-views"],
            sections: [
                {
                    id: "tkt-live-views",
                    label: "Views",
                    defaultOpen: true,
                    items: viewItems,
                },
                ...(queueItems.length > 0
                    ? [
                          {
                              id: "tkt-live-queues",
                              label: "Team Queues",
                              defaultOpen: true,
                              items: queueItems,
                          },
                      ]
                    : []),
            ],
        };
    }, [s, isAgent, scope, selectedQueueId, queueSummary.queues]);

    useSubSidebarOverride("tickets", ticketSubSidebarConfig);

    const autoAssignEmptyQueues = (queueSummary.queues || []).filter(
        (q) =>
            (q.assignment_strategy === "round_robin" || q.assignment_strategy === "least_loaded") &&
            Number(q.agent_count || 0) === 0
    );

    const kpiCards = [
        { label: "Unassigned", value: Number(s.unassigned || 0), scopeKey: "unassigned", color: "text-amber-600", bg: "bg-amber-50", icon: "fa-inbox" },
        { label: "Open", value: Number(s.open_count || 0), statusKey: "open", color: "org-accent-text", bg: "org-accent-icon-box", icon: "fa-envelope-open" },
        { label: "Pending Requester", value: Number(s.pending_count || 0), statusKey: "pending_requester", color: "text-amber-700", bg: "bg-amber-50", icon: "fa-hourglass-half" },
        { label: "Resolved / Closed", value: Number(s.resolved_count || 0), statusKey: "resolved,closed", color: "text-emerald-600", bg: "bg-emerald-50", icon: "fa-circle-check" },
        { label: "SLA Breached", value: Number(s.sla_breached_count || 0), scopeKey: "sla_breached", color: "text-rose-600", bg: "bg-rose-50", icon: "fa-triangle-exclamation" }
    ];

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-5">
            {/* Page Toolbar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl org-accent-icon-box border border-[var(--org-rail-accent-border,rgba(0,86,207,0.28))] flex items-center justify-center text-base shadow-2xs shrink-0">
                        <i className="fa-solid fa-ticket"></i>
                    </div>
                    <div>
                        <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight">Support Tickets &amp; Queues</h1>
                    </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    <ThemedButton
                        variant="primary"
                        size="md"
                        onClick={() => navigate("/tickets/new")}
                        className="rounded-lg shadow-xs"
                    >
                        <i className="fa-solid fa-plus" />
                        Create Ticket
                    </ThemedButton>
                </div>
            </div>

            {/* Auto-assign warning banner when active queues have 0 agents */}
            {isAgent && autoAssignEmptyQueues.length > 0 && (
                <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-amber-950">
                    <div className="flex items-start gap-2.5">
                        <i className="fa-solid fa-triangle-exclamation text-amber-600 mt-0.5 shrink-0" />
                        <div>
                            <p className="font-bold">
                                Auto-assign inactive on {autoAssignEmptyQueues.length} queue{autoAssignEmptyQueues.length === 1 ? "" : "s"} (0 agents)
                            </p>
                            <p className="text-amber-800">
                                {autoAssignEmptyQueues.map((q) => q.name).join(", ")} {autoAssignEmptyQueues.length === 1 ? "uses" : "use"} Round Robin or Least Loaded with 0 available agents, so new tickets remain unassigned.
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => navigate("/tickets/settings")}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold shrink-0 cursor-pointer self-start sm:self-center"
                    >
                        Configure Queue Agents
                    </button>
                </div>
            )}

            {/* KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                {kpiCards.map((k) => (
                    <button
                        key={k.label}
                        onClick={() => {
                            if (k.scopeKey) {
                                setScope(k.scopeKey);
                                setStatusFilter("");
                            } else if (k.statusKey) {
                                setScope("all");
                                setStatusFilter(k.statusKey);
                            }
                            setPage(1);
                        }}
                        className="bg-white border border-[#E2E8F0] hover:border-[var(--org-rail-accent-border,rgba(0,86,207,0.45))] rounded-xl p-3.5 text-left transition-all cursor-pointer shadow-2xs flex items-center justify-between"
                    >
                        <div>
                            <p className="text-xs font-medium text-[#5B6573]">{k.label}</p>
                            <p className="text-2xl font-bold text-[#17212F] mt-1">{k.value}</p>
                        </div>
                        <div className={`w-10 h-10 rounded-xl ${k.bg} ${k.color} flex items-center justify-center text-sm`}>
                            <i className={`fa-solid ${k.icon}`} />
                        </div>
                    </button>
                ))}
            </div>

            {/* Ticket Table Workspace (Views & Team Queues live in ModuleSubSidebar) */}
            <div className="space-y-4">
                <div className="w-full space-y-3">
                    {/* Filter Bar */}
                    <div className="bg-white border border-[#E2E8F0] rounded-xl p-3 shadow-2xs flex flex-wrap items-center gap-2.5">
                        <div className="relative flex-1 min-w-[200px]">
                            <i className="fa-solid fa-magnifying-glass text-xs text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => {
                                    setSearch(e.target.value);
                                    setPage(1);
                                }}
                                placeholder="Search by code (TKT-1001), subject, or requester..."
                                className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#F6F8FB] border border-[#E2E8F0] rounded-lg org-focus-accent"
                            />
                        </div>

                        <select
                            value={statusFilter}
                            onChange={(e) => {
                                setStatusFilter(e.target.value);
                                setPage(1);
                            }}
                            className="px-2.5 py-1.5 text-xs bg-[#F6F8FB] border border-[#E2E8F0] rounded-lg text-[#17212F] focus:outline-none"
                        >
                            <option value="">All Statuses</option>
                            <option value="open">Open</option>
                            <option value="in_progress">In Progress</option>
                            <option value="pending_requester">Pending Requester</option>
                            <option value="escalated">Escalated</option>
                            <option value="resolved">Resolved</option>
                            <option value="closed">Closed</option>
                            <option value="merged">Merged</option>
                        </select>

                        <select
                            value={priorityFilter}
                            onChange={(e) => {
                                setPriorityFilter(e.target.value);
                                setPage(1);
                            }}
                            className="px-2.5 py-1.5 text-xs bg-[#F6F8FB] border border-[#E2E8F0] rounded-lg text-[#17212F] focus:outline-none"
                        >
                            <option value="">All Priorities</option>
                            <option value="urgent">Urgent</option>
                            <option value="high">High</option>
                            <option value="medium">Medium</option>
                            <option value="low">Low</option>
                        </select>

                        <select
                            value={categoryFilter}
                            onChange={(e) => {
                                setCategoryFilter(e.target.value);
                                setPage(1);
                            }}
                            className="px-2.5 py-1.5 text-xs bg-[#F6F8FB] border border-[#E2E8F0] rounded-lg text-[#17212F] focus:outline-none"
                        >
                            <option value="">All Categories</option>
                            {metadata.categories.map((c) => (
                                <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                        </select>

                        {hasActiveFilters && (
                            <ThemedButton
                                variant="soft"
                                tone="accent"
                                size="sm"
                                onClick={clearFilters}
                                className="px-2.5 rounded-lg"
                            >
                                Reset
                            </ThemedButton>
                        )}
                    </div>

                    {/* Table Container */}
                    <TicketStateWrapper
                        loading={loading}
                        error={error}
                        permissionDenied={permissionDenied}
                        isEmpty={tickets.length === 0}
                        hasActiveFilters={hasActiveFilters}
                        onRetry={loadTickets}
                        onClearFilters={clearFilters}
                        emptyTitle="No support tickets in this queue"
                        emptyDescription="Submit an internal support ticket for IT, HR, Facilities, or Finance assistance."
                        emptyAction={
                            <ThemedButton
                                variant="primary"
                                size="md"
                                onClick={() => navigate("/tickets/new")}
                                className="rounded-lg"
                            >
                                <i className="fa-solid fa-plus mr-1" />
                                Raise First Ticket
                            </ThemedButton>
                        }
                    >
                        <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-2xs overflow-hidden">
                            <div className="overflow-x-auto">
                                <table className="w-full text-left border-collapse">
                                    <thead className="org-themed-thead">
                                        <tr className="bg-[#F6F8FB] border-b border-[#E2E8F0] text-[11px] font-bold uppercase tracking-wider text-[#5B6573]">
                                            <th className="py-3 px-4">Ticket</th>
                                            <th className="py-3 px-3">Category / Queue</th>
                                            <th className="py-3 px-3">Status</th>
                                            <th className="py-3 px-3">Priority</th>
                                            <th className="py-3 px-3">Assignee</th>
                                            <th className="py-3 px-3">SLA Target</th>
                                            <th className="py-3 px-4 text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[#EDF2F7] text-xs">
                                        {tickets.map((t) => (
                                            <tr
                                                key={t.id}
                                                onClick={() => navigate(`/tickets/${t.id}`)}
                                                className="hover:bg-[#F8FAFC] transition-colors cursor-pointer group"
                                            >
                                                <td className="py-3 px-4 max-w-[300px]">
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-mono text-[11px] font-bold org-accent-text">
                                                            {t.ticket_code}
                                                        </span>
                                                        {t.reopened_count > 0 && (
                                                            <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 text-[10px] font-semibold border border-amber-200">
                                                                Reopened ×{t.reopened_count}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="font-semibold text-[#17212F] group-hover:text-[var(--org-rail-accent,#2878C7)] truncate mt-0.5">
                                                        {t.subject}
                                                    </p>
                                                    <div className="flex items-center gap-2 mt-1 text-[11px] text-[#5B6573] flex-wrap">
                                                        <span>By {t.requester_name}</span>
                                                        {t.comment_count > 0 && (
                                                            <span>• <i className="fa-regular fa-comment mr-0.5" />{t.comment_count}</span>
                                                        )}
                                                        {t.linked_task_count > 0 && (
                                                            <span>• <i className="fa-solid fa-list-check mr-0.5 text-emerald-600" />{t.linked_task_count} task</span>
                                                        )}
                                                        {Array.isArray(t.labels) &&
                                                            t.labels.slice(0, 2).map((lbl) => (
                                                                <span
                                                                    key={lbl.id}
                                                                    className="px-1.5 py-0.2 rounded text-[10px] font-semibold"
                                                                    style={{ backgroundColor: `${lbl.color}18`, color: lbl.color }}
                                                                >
                                                                    {lbl.name}
                                                                </span>
                                                            ))}
                                                    </div>
                                                </td>

                                                <td className="py-3 px-3">
                                                    <p className="font-semibold text-[#17212F]">{t.category_name || "General"}</p>
                                                    <p className="text-[11px] text-[#5B6573]">{t.queue_name || "Unrouted"}</p>
                                                </td>

                                                <td className="py-3 px-3 whitespace-nowrap">
                                                    <TicketStatusBadge status={t.status} size="xs" />
                                                </td>

                                                <td className="py-3 px-3 whitespace-nowrap">
                                                    <TicketPriorityBadge priority={t.priority} size="xs" />
                                                </td>

                                                <td className="py-3 px-3">
                                                    {t.assignee_name ? (
                                                        <span className="font-medium text-[#17212F]">{t.assignee_name}</span>
                                                    ) : (
                                                        <span className="text-[#94A3B8] italic">Unassigned</span>
                                                    )}
                                                </td>

                                                <td className="py-3 px-3 whitespace-nowrap">
                                                    <TicketSlaPill ticket={t} />
                                                </td>

                                                <td className="py-3 px-4 text-right whitespace-nowrap">
                                                    {isAgent && !t.assignee_id && !["resolved", "closed", "merged"].includes(t.status) && (
                                                        <ThemedButton
                                                            variant="soft"
                                                            tone="accent"
                                                            size="xs"
                                                            onClick={(e) => handleQuickAssignToMe(e, t)}
                                                            className="px-2.5 rounded-md text-[11px]"
                                                        >
                                                            Claim
                                                        </ThemedButton>
                                                    )}
                                                    <i className="fa-solid fa-chevron-right text-slate-300 group-hover:text-[var(--org-rail-accent,#2878C7)] ml-2" />
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>

                            {/* Pagination */}
                            {pagination.totalPages > 1 && (
                                <div className="px-4 py-3 border-t border-[#EDF2F7] bg-[#F6F8FB] flex items-center justify-between text-xs text-[#5B6573]">
                                    <span>
                                        Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} tickets)
                                    </span>
                                    <div className="flex items-center gap-1.5">
                                        <button
                                            disabled={page <= 1}
                                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                                            className="px-2.5 py-1 rounded border border-[#E2E8F0] bg-white disabled:opacity-50 cursor-pointer"
                                        >
                                            Prev
                                        </button>
                                        <button
                                            disabled={page >= pagination.totalPages}
                                            onClick={() => setPage((p) => p + 1)}
                                            className="px-2.5 py-1 rounded border border-[#E2E8F0] bg-white disabled:opacity-50 cursor-pointer"
                                        >
                                            Next
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </TicketStateWrapper>
                </div>
            </div>
        </div>
    );
}
