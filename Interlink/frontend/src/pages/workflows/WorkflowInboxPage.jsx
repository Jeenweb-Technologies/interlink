import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
    Clock,
    AlertTriangle,
    UserCheck,
    Search,
    ArrowRight,
    Send
} from "lucide-react";
import { getWorkflowInbox } from "../../api/workflowApi";
import { PROCESS_TYPE_META } from "../../components/workflows/workflowTokens";
import {
    ProcessBadge,
    WorkflowStatusBadge,
    WorkflowLoadingSkeleton,
    WorkflowEmptyState,
    WorkflowNoSearchResults,
    WorkflowErrorState,
    WorkflowPermissionDenied,
    WorkflowNavHeader
} from "../../components/workflows/workflowUi";

const TABS = [
    { key: "pending_my_action", label: "Pending My Action" },
    { key: "delegated_to_me", label: "Delegated to Me" },
    { key: "escalated", label: "Escalated / SLA" },
    { key: "my_requests", label: "My Requests" }
];

const formatSlaRemaining = (dueAt) => {
    if (!dueAt) return "No SLA";
    const diffMs = new Date(dueAt).getTime() - Date.now();
    if (diffMs <= 0) return "Overdue";
    const hrs = Math.floor(diffMs / 3600000);
    const mins = Math.floor((diffMs % 3600000) / 60000);
    return hrs > 0 ? `${hrs}h ${mins}m left` : `${mins}m left`;
};

export default function WorkflowInboxPage() {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [tab, setTab] = useState("pending_my_action");
    const [processFilter, setProcessFilter] = useState("");
    const [search, setSearch] = useState("");
    const [kpis, setKpis] = useState({
        pending_my_action: 0,
        delegated_to_me: 0,
        escalated: 0,
        my_requests: 0
    });
    const [items, setItems] = useState([]);

    const loadInbox = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            setPermissionDenied(false);
            const res = await getWorkflowInbox({
                tab,
                ...(processFilter ? { process_type: processFilter } : {}),
                ...(search.trim() ? { search: search.trim() } : {})
            });
            setKpis(res.data?.kpis || {
                pending_my_action: 0,
                delegated_to_me: 0,
                escalated: 0,
                my_requests: 0
            });
            setItems(res.data?.items || []);
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load approval inbox.");
        } finally {
            setLoading(false);
        }
    }, [tab, processFilter, search]);

    useEffect(() => {
        const t = setTimeout(() => loadInbox(), 120);
        return () => clearTimeout(t);
    }, [loadInbox]);

    if (permissionDenied) {
        return <WorkflowPermissionDenied onBack={() => navigate("/user/home")} />;
    }

    const hasActiveFilters = Boolean(processFilter || search.trim());

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-4" data-screen-id="WF-01">
            <WorkflowNavHeader
                screenId="WF-01"
                title="Central Approval Inbox"
                subtitle="Unified approval queue across Expense Claims, Timesheets, Document Review, Access Requests, and Administrative Requests."
                activePath="/workflows/inbox"
                onNavigate={navigate}
            />

            {/* KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {[
                    { key: "pending_my_action", label: "Pending My Action", val: kpis.pending_my_action, icon: Clock, tone: "text-[#2878C7] bg-blue-50" },
                    { key: "delegated_to_me", label: "Delegated to Me", val: kpis.delegated_to_me, icon: UserCheck, tone: "text-indigo-600 bg-indigo-50" },
                    { key: "escalated", label: "Escalated / SLA Breach", val: kpis.escalated, icon: AlertTriangle, tone: "text-rose-600 bg-rose-50" },
                    { key: "my_requests", label: "My Submitted Requests", val: kpis.my_requests, icon: Send, tone: "text-emerald-600 bg-emerald-50" }
                ].map((k) => {
                    const Icon = k.icon;
                    return (
                        <button
                            key={k.key}
                            type="button"
                            onClick={() => setTab(k.key)}
                            className={`bg-white rounded-2xl border p-4 text-left transition-all cursor-pointer ${
                                tab === k.key ? "border-[#2878C7] ring-2 ring-[#2878C7]/15" : "border-[#E2E8F0] hover:border-slate-300"
                            }`}
                        >
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-semibold text-[#5B6573]">{k.label}</span>
                                <span className={`w-8 h-8 rounded-xl flex items-center justify-center ${k.tone}`}>
                                    <Icon className="w-4 h-4" />
                                </span>
                            </div>
                            <div className="text-2xl font-bold text-[#17212F] mt-2">{k.val}</div>
                        </button>
                    );
                })}
            </div>

            {/* Filter & Tab Bar */}
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 flex-wrap">
                    {TABS.map((t) => (
                        <button
                            key={t.key}
                            type="button"
                            onClick={() => setTab(t.key)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                                tab === t.key ? "bg-[#17365D] text-white" : "bg-[#F6F8FB] text-[#5B6573] hover:text-[#17212F]"
                            }`}
                        >
                            {t.label}
                        </button>
                    ))}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    <select
                        value={processFilter}
                        onChange={(e) => setProcessFilter(e.target.value)}
                        className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-[#F6F8FB] text-xs font-semibold text-[#17212F]"
                    >
                        <option value="">All Processes</option>
                        {Object.values(PROCESS_TYPE_META).map((p) => (
                            <option key={p.key} value={p.key}>{p.label}</option>
                        ))}
                    </select>

                    <div className="relative">
                        <Search className="w-3.5 h-3.5 text-[#5B6573] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search code, title, requester..."
                            className="pl-8 pr-3 py-2 rounded-xl border border-[#E2E8F0] bg-[#F6F8FB] text-xs text-[#17212F] w-60 focus:outline-none focus:border-[#2878C7]"
                        />
                    </div>
                </div>
            </div>

            {/* Content States */}
            {loading ? (
                <WorkflowLoadingSkeleton count={4} />
            ) : error ? (
                <WorkflowErrorState message={error} onRetry={loadInbox} />
            ) : items.length === 0 ? (
                hasActiveFilters ? (
                    <WorkflowNoSearchResults
                        query={search}
                        onClear={() => {
                            setProcessFilter("");
                            setSearch("");
                        }}
                    />
                ) : (
                    <WorkflowEmptyState
                        title="Your approval queue is clear"
                        description="No workflow requests currently match this view."
                    />
                )
            ) : (
                <div className="space-y-3">
                    {items.map((item) => {
                        const slaText = formatSlaRemaining(item.step_sla_due_at || item.sla_due_at);
                        const isOverdue = slaText === "Overdue";
                        return (
                            <div
                                key={`${item.id}-${item.task_id || "req"}`}
                                className="bg-white rounded-2xl border border-[#E2E8F0] p-4 hover:border-[#2878C7]/50 transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                            >
                                <div className="space-y-2 min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-[11px] font-bold font-mono text-[#17365D] bg-[#F6F8FB] border border-[#E2E8F0] px-2 py-0.5 rounded-lg">
                                            {item.instance_code}
                                        </span>
                                        <ProcessBadge processType={item.process_type} />
                                        <WorkflowStatusBadge status={item.status} />
                                        <span className="text-[11px] font-semibold text-[#5B6573] bg-slate-50 border border-[#E2E8F0] px-2 py-0.5 rounded-full">
                                            v{item.version_number}
                                        </span>
                                        {item.delegated_from_name && (
                                            <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full">
                                                Delegated from {item.delegated_from_name}
                                            </span>
                                        )}
                                    </div>

                                    <h3
                                        onClick={() => navigate(`/workflows/requests/${item.id}`)}
                                        className="text-sm font-bold text-[#17212F] hover:text-[#2878C7] cursor-pointer truncate"
                                    >
                                        {item.request_title}
                                    </h3>

                                    <div className="flex items-center gap-4 flex-wrap text-xs text-[#5B6573]">
                                        <span>Requester: <strong className="text-[#17212F]">{item.requester_name}</strong></span>
                                        {item.department_name && <span>Dept: <strong className="text-[#17212F]">{item.department_name}</strong></span>}
                                        {item.active_step_name && (
                                            <span>Stage: <strong className="text-[#17212F]">{item.active_step_name}</strong></span>
                                        )}
                                        {item.request_amount !== null && item.request_amount !== undefined && (
                                            <span>Amount: <strong className="text-[#17212F]">{item.currency} {Number(item.request_amount).toLocaleString()}</strong></span>
                                        )}
                                        {item.request_quantity !== null && item.request_quantity !== undefined && (
                                            <span>Quantity: <strong className="text-[#17212F]">{item.request_quantity} {item.currency}</strong></span>
                                        )}
                                        <span className={`font-semibold ${isOverdue ? "text-rose-600" : "text-[#5B6573]"}`}>
                                            SLA: {slaText}
                                        </span>
                                    </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                                    <button
                                        type="button"
                                        onClick={() => navigate(`/workflows/requests/${item.id}`)}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold cursor-pointer"
                                    >
                                        Details
                                        <ArrowRight className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
