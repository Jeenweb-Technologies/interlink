import { useState, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
    Clock,
    AlertTriangle,
    UserCheck,
    Search,
    ArrowRight,
    Send,
    CheckCircle2,
    XCircle,
    ExternalLink,
    Plus,
    CalendarOff,
    Eye,
    X
} from "lucide-react";
import {
    getWorkflowInbox,
    getWorkflowInstanceDetail,
    approveWorkflowTask,
    rejectWorkflowTask,
    requestWorkflowChanges,
    listWorkflowDelegations,
    startWorkflowInstance
} from "../../api/workflowApi";
import {
    PROCESS_TYPE_META,
    getCurrentWorkflowUserId,
    getSourceEntityRoute
} from "../../components/workflows/workflowTokens";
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
    { key: "pending_my_action", label: "Waiting on Me" },
    { key: "delegated_to_me", label: "Covering for Others" },
    { key: "escalated", label: "Overdue" },
    { key: "my_requests", label: "My Requests" }
];

const ADMIN_REQUEST_SUBTYPES = [
    { value: "SHIFT_CHANGE", label: "Shift / Schedule Change" },
    { value: "DEVICE_EXCEPTION", label: "Device Registration Exception" },
    { value: "ALLOWANCE_OVERRIDE", label: "Allowance / Policy Override" },
    { value: "GENERAL_ADMIN", label: "Other Administrative Request" }
];

const formatSlaRemaining = (dueAt) => {
    if (!dueAt) return "No deadline";
    const diffMs = new Date(dueAt).getTime() - Date.now();
    if (diffMs <= 0) return "Overdue";
    const hrs = Math.floor(diffMs / 3600000);
    const mins = Math.floor((diffMs % 3600000) / 60000);
    return hrs > 0 ? `Due in ${hrs}h ${mins}m` : `Due in ${mins}m`;
};

export default function WorkflowInboxPage() {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const currentUserId = getCurrentWorkflowUserId();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);

    const validTabs = ["pending_my_action", "delegated_to_me", "escalated", "my_requests"];
    const urlTab = searchParams.get("tab");
    const tab = validTabs.includes(urlTab) ? urlTab : "pending_my_action";
    const setTab = useCallback(
        (nextTab) => {
            const next = new URLSearchParams(searchParams);
            if (!nextTab || nextTab === "pending_my_action") next.delete("tab");
            else next.set("tab", nextTab);
            setSearchParams(next, { replace: true });
        },
        [searchParams, setSearchParams]
    );
    const [processFilter, setProcessFilter] = useState(() => searchParams.get("process_type") || "");
    const [search, setSearch] = useState("");
    const [kpis, setKpis] = useState({
        pending_my_action: 0,
        delegated_to_me: 0,
        escalated: 0,
        my_requests: 0
    });
    const [items, setItems] = useState([]);
    const [activeBackup, setActiveBackup] = useState(null);

    const [actingKey, setActingKey] = useState(null);
    const [selectedKeys, setSelectedKeys] = useState([]);
    const [bulkBusy, setBulkBusy] = useState(false);

    const [actionModal, setActionModal] = useState(null); // { item, mode: 'REQUEST_CHANGES' | 'REJECT' }
    const [actionNote, setActionNote] = useState("");

    const [newReqModal, setNewReqModal] = useState(false);
    const [submittingReq, setSubmittingReq] = useState(false);
    const [newReqForm, setNewReqForm] = useState({
        subtype: "SHIFT_CHANGE",
        title: "",
        reason: ""
    });

    const [previewItem, setPreviewItem] = useState(null);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [previewData, setPreviewData] = useState(null);

    const loadInbox = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            setPermissionDenied(false);
            const [res, delRes] = await Promise.all([
                getWorkflowInbox({
                    tab,
                    ...(processFilter ? { process_type: processFilter } : {}),
                    ...(search.trim() ? { search: search.trim() } : {})
                }),
                listWorkflowDelegations().catch(() => ({ data: { delegations: [] } }))
            ]);

            setKpis(res.data?.kpis || {
                pending_my_action: 0,
                delegated_to_me: 0,
                escalated: 0,
                my_requests: 0
            });
            setItems(res.data?.items || []);
            setSelectedKeys([]);

            const now = Date.now();
            const myActiveDel = (delRes.data?.delegations || []).find(
                (d) =>
                    Number(d.delegator_id) === currentUserId &&
                    new Date(d.start_at).getTime() <= now &&
                    new Date(d.end_at).getTime() >= now
            );
            setActiveBackup(myActiveDel || null);
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load approvals.");
        } finally {
            setLoading(false);
        }
    }, [tab, processFilter, search, currentUserId]);

    useEffect(() => {
        const t = setTimeout(() => loadInbox(), 120);
        return () => clearTimeout(t);
    }, [loadInbox]);

    const notifySidebarRefresh = () => {
        window.dispatchEvent(new Event("approvals_updated"));
    };

    const openQuickPreview = async (item) => {
        setPreviewItem(item);
        setPreviewLoading(true);
        setPreviewData(null);
        try {
            const res = await getWorkflowInstanceDetail(item.id);
            setPreviewData(res.data || null);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to load preview.");
            setPreviewItem(null);
        } finally {
            setPreviewLoading(false);
        }
    };

    const handleQuickApprove = async (item) => {
        if (!item?.task_id) return;
        const key = `${item.id}-${item.task_id}`;
        try {
            setActingKey(key);
            await approveWorkflowTask(item.id, item.task_id, "");
            toast.success("Approved.");
            notifySidebarRefresh();
            loadInbox();
        } catch (err) {
            toast.error(err.response?.data?.message || "Could not approve request.");
        } finally {
            setActingKey(null);
        }
    };

    const actionableItems = items.filter(
        (item) =>
            tab !== "my_requests" &&
            Boolean(item.task_id) &&
            Number(item.requester_id) !== currentUserId
    );

    const toggleSelectItem = (key) => {
        setSelectedKeys((prev) =>
            prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
        );
    };

    const handleSelectAll = () => {
        const allKeys = actionableItems.map((it) => `${it.id}-${it.task_id}`);
        if (allKeys.length > 0 && selectedKeys.length === allKeys.length) {
            setSelectedKeys([]);
        } else {
            setSelectedKeys(allKeys);
        }
    };

    const handleBulkApprove = async () => {
        const targets = actionableItems.filter((it) => selectedKeys.includes(`${it.id}-${it.task_id}`));
        if (targets.length === 0) return;

        setBulkBusy(true);
        let okCount = 0;
        let failCount = 0;
        let lastErr = "";

        for (const item of targets) {
            try {
                await approveWorkflowTask(item.id, item.task_id, "");
                okCount += 1;
            } catch (err) {
                failCount += 1;
                lastErr = err.response?.data?.message || "Some requests could not be approved.";
            }
        }

        setBulkBusy(false);
        if (okCount > 0) {
            toast.success(`Approved ${okCount} request${okCount > 1 ? "s" : ""}.`);
            notifySidebarRefresh();
        }
        if (failCount > 0) {
            toast.error(`${failCount} failed: ${lastErr}`);
        }
        loadInbox();
    };

    const handleModalSubmit = async (e) => {
        e.preventDefault();
        if (!actionModal?.item?.task_id) return;
        if (!actionNote.trim()) {
            toast.error("Please add a short reason.");
            return;
        }
        const { item, mode } = actionModal;
        const key = `${item.id}-${item.task_id}`;
        try {
            setActingKey(key);
            if (mode === "REJECT") {
                await rejectWorkflowTask(item.id, item.task_id, actionNote.trim());
                toast.success("Request rejected.");
            } else {
                await requestWorkflowChanges(item.id, item.task_id, actionNote.trim());
                toast.success("Sent back for changes.");
            }
            setActionModal(null);
            setActionNote("");
            notifySidebarRefresh();
            loadInbox();
        } catch (err) {
            toast.error(err.response?.data?.message || "Action failed.");
        } finally {
            setActingKey(null);
        }
    };

    const handleSubmitNewRequest = async (e) => {
        e.preventDefault();
        if (!newReqForm.title.trim()) {
            toast.error("Please enter a request title.");
            return;
        }
        try {
            setSubmittingReq(true);
            await startWorkflowInstance({
                process_type: "ADMIN_REQUEST",
                title: newReqForm.title.trim(),
                payload: {
                    subtype: newReqForm.subtype,
                    reason: newReqForm.reason.trim()
                }
            });
            toast.success("Request submitted for approval.");
            setNewReqModal(false);
            setNewReqForm({ subtype: "SHIFT_CHANGE", title: "", reason: "" });
            setTab("my_requests");
            notifySidebarRefresh();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to submit request.");
        } finally {
            setSubmittingReq(false);
        }
    };

    if (permissionDenied) {
        return <WorkflowPermissionDenied onBack={() => navigate("/user/home")} />;
    }

    const hasActiveFilters = Boolean(processFilter || search.trim());

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-4" data-screen-id="WF-01">
            <WorkflowNavHeader
                title="Approvals"
                subtitle="Review requests waiting for your decision or track requests you submitted."
                activePath="/workflows/inbox"
                onNavigate={navigate}
                rightSlot={
                    <button
                        type="button"
                        onClick={() => setNewReqModal(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold cursor-pointer"
                    >
                        <Plus className="w-3.5 h-3.5" />
                        New Request
                    </button>
                }
            />

            {activeBackup && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900">
                    <div className="flex items-center gap-2 font-medium">
                        <CalendarOff className="w-4 h-4 text-amber-700 shrink-0" />
                        <span>
                            Out-of-Office backup is active: your incoming approvals are routing to{" "}
                            <strong>{activeBackup.delegatee_name}</strong> until{" "}
                            <strong>{new Date(activeBackup.end_at).toLocaleDateString()}</strong>.
                        </span>
                    </div>
                    <button
                        type="button"
                        onClick={() => navigate("/workflows/delegations")}
                        className="px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-amber-900 font-bold hover:bg-amber-100/60 cursor-pointer shrink-0"
                    >
                        Manage Backup
                    </button>
                </div>
            )}

            {/* KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {[
                    { key: "pending_my_action", label: "Waiting on Me", val: kpis.pending_my_action, icon: Clock, tone: "text-[#2878C7] bg-blue-50" },
                    { key: "delegated_to_me", label: "Covering for Others", val: kpis.delegated_to_me, icon: UserCheck, tone: "text-indigo-600 bg-indigo-50" },
                    { key: "escalated", label: "Overdue", val: kpis.escalated, icon: AlertTriangle, tone: "text-rose-600 bg-rose-50" },
                    { key: "my_requests", label: "My Requests", val: kpis.my_requests, icon: Send, tone: "text-emerald-600 bg-emerald-50" }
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
                        onChange={(e) => {
                            const val = e.target.value;
                            setProcessFilter(val);
                            const next = new URLSearchParams(searchParams);
                            if (val) next.set("process_type", val);
                            else next.delete("process_type");
                            setSearchParams(next, { replace: true });
                        }}
                        className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-[#F6F8FB] text-xs font-semibold text-[#17212F]"
                    >
                        <option value="">All Categories</option>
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
                            placeholder="Search title, person, or ID..."
                            className="pl-8 pr-3 py-2 rounded-xl border border-[#E2E8F0] bg-[#F6F8FB] text-xs text-[#17212F] w-60 focus:outline-none focus:border-[#2878C7]"
                        />
                    </div>
                </div>
            </div>

            {/* Bulk Selection Bar */}
            {actionableItems.length > 1 && (
                <div className="bg-white rounded-2xl border border-[#E2E8F0] px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                    <label className="inline-flex items-center gap-2 font-semibold text-[#17212F] cursor-pointer">
                        <input
                            type="checkbox"
                            checked={selectedKeys.length === actionableItems.length && actionableItems.length > 0}
                            onChange={handleSelectAll}
                        />
                        Select all actionable ({actionableItems.length})
                    </label>
                    {selectedKeys.length > 0 && (
                        <button
                            type="button"
                            disabled={bulkBusy}
                            onClick={handleBulkApprove}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-50 cursor-pointer"
                        >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {bulkBusy ? "Approving..." : `Approve Selected (${selectedKeys.length})`}
                        </button>
                    )}
                </div>
            )}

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
                            const next = new URLSearchParams(searchParams);
                            next.delete("process_type");
                            setSearchParams(next, { replace: true });
                        }}
                    />
                ) : (
                    <WorkflowEmptyState
                        title="All caught up"
                        description="There are no requests in this view right now."
                    />
                )
            ) : (
                <div className="space-y-3">
                    {items.map((item) => {
                        const slaText = formatSlaRemaining(item.step_sla_due_at || item.sla_due_at);
                        const isOverdue = slaText === "Overdue";
                        const itemKey = `${item.id}-${item.task_id || "req"}`;
                        const sourceLink = getSourceEntityRoute(item.source_entity_type, item.source_entity_id);
                        const canQuickAct =
                            tab !== "my_requests" &&
                            Boolean(item.task_id) &&
                            Number(item.requester_id) !== currentUserId;
                        const isBusy = actingKey === itemKey || bulkBusy;
                        const isSelected = selectedKeys.includes(itemKey);

                        return (
                            <div
                                key={itemKey}
                                className={`bg-white rounded-2xl border p-4 hover:border-[#2878C7]/50 transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
                                    isSelected ? "border-[#2878C7] ring-2 ring-[#2878C7]/15" : "border-[#E2E8F0]"
                                }`}
                            >
                                <div className="flex items-start gap-3 min-w-0">
                                    {canQuickAct && actionableItems.length > 1 && (
                                        <input
                                            type="checkbox"
                                            checked={isSelected}
                                            onChange={() => toggleSelectItem(itemKey)}
                                            className="mt-1 cursor-pointer"
                                        />
                                    )}
                                    <div className="space-y-2 min-w-0">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="text-[11px] font-bold font-mono text-[#17365D] bg-[#F6F8FB] border border-[#E2E8F0] px-2 py-0.5 rounded-lg">
                                                {item.instance_code}
                                            </span>
                                            <ProcessBadge processType={item.process_type} />
                                            <WorkflowStatusBadge status={item.status} />
                                            {item.delegated_from_name && (
                                                <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full">
                                                    Covering for {item.delegated_from_name}
                                                </span>
                                            )}
                                        </div>

                                        <h3
                                            onClick={() => openQuickPreview(item)}
                                            className="text-sm font-bold text-[#17212F] hover:text-[#2878C7] cursor-pointer truncate"
                                        >
                                            {item.request_title}
                                        </h3>

                                        <div className="flex items-center gap-4 flex-wrap text-xs text-[#5B6573]">
                                            <span>Submitted by <strong className="text-[#17212F]">{item.requester_name}</strong></span>
                                            {item.department_name && <span>Dept: <strong className="text-[#17212F]">{item.department_name}</strong></span>}
                                            {item.active_step_name && (
                                                <span>Current step: <strong className="text-[#17212F]">{item.active_step_name}</strong></span>
                                            )}
                                            {item.request_amount !== null && item.request_amount !== undefined && (
                                                <span>Amount: <strong className="text-[#17212F]">{item.currency} {Number(item.request_amount).toLocaleString()}</strong></span>
                                            )}
                                            {item.request_quantity !== null && item.request_quantity !== undefined && (
                                                <span>Hours / Qty: <strong className="text-[#17212F]">{item.request_quantity} {item.currency}</strong></span>
                                            )}
                                            <span className={`font-semibold ${isOverdue ? "text-rose-600" : "text-[#5B6573]"}`}>
                                                {slaText}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                                    {sourceLink && (
                                        <button
                                            type="button"
                                            onClick={() => navigate(sourceLink.path)}
                                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[#E2E8F0] bg-[#F6F8FB] hover:bg-slate-200/70 text-[#17212F] text-xs font-bold cursor-pointer"
                                        >
                                            {sourceLink.label}
                                            <ExternalLink className="w-3 h-3" />
                                        </button>
                                    )}

                                    {canQuickAct && (
                                        <>
                                            <button
                                                type="button"
                                                disabled={isBusy}
                                                onClick={() => handleQuickApprove(item)}
                                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                                            >
                                                <CheckCircle2 className="w-3.5 h-3.5" />
                                                Approve
                                            </button>
                                            <button
                                                type="button"
                                                disabled={isBusy}
                                                onClick={() => {
                                                    setActionNote("");
                                                    setActionModal({ item, mode: "REQUEST_CHANGES" });
                                                }}
                                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold disabled:opacity-50 cursor-pointer"
                                            >
                                                <XCircle className="w-3.5 h-3.5" />
                                                Decline / Return
                                            </button>
                                        </>
                                    )}

                                    <button
                                        type="button"
                                        onClick={() => openQuickPreview(item)}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-[#17212F] text-xs font-bold cursor-pointer"
                                    >
                                        <Eye className="w-3.5 h-3.5 text-[#2878C7]" />
                                        Preview
                                    </button>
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

            {/* Quick Decline / Request Changes Modal */}
            {actionModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form
                        onSubmit={handleModalSubmit}
                        className="bg-white rounded-2xl border border-[#E2E8F0] max-w-md w-full p-5 space-y-4 shadow-xl"
                    >
                        <div className="flex items-center justify-between gap-2">
                            <h3 className="text-sm font-bold text-[#17212F]">
                                Respond to {actionModal.item.instance_code}
                            </h3>
                            <button
                                type="button"
                                onClick={() => setActionModal(null)}
                                className="text-[#5B6573] hover:text-[#17212F] cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <p className="text-xs text-[#5B6573] truncate">{actionModal.item.request_title}</p>

                        <div className="grid grid-cols-2 gap-2 text-xs">
                            <button
                                type="button"
                                onClick={() => setActionModal((prev) => ({ ...prev, mode: "REQUEST_CHANGES" }))}
                                className={`py-2 px-3 rounded-xl border font-bold cursor-pointer ${
                                    actionModal.mode === "REQUEST_CHANGES"
                                        ? "bg-amber-50 border-amber-300 text-amber-800"
                                        : "bg-[#F6F8FB] border-[#E2E8F0] text-[#5B6573]"
                                }`}
                            >
                                Send Back for Changes
                            </button>
                            <button
                                type="button"
                                onClick={() => setActionModal((prev) => ({ ...prev, mode: "REJECT" }))}
                                className={`py-2 px-3 rounded-xl border font-bold cursor-pointer ${
                                    actionModal.mode === "REJECT"
                                        ? "bg-rose-50 border-rose-300 text-rose-700"
                                        : "bg-[#F6F8FB] border-[#E2E8F0] text-[#5B6573]"
                                }`}
                            >
                                Reject Request
                            </button>
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-[#17212F] mb-1">
                                Reason / Note for {actionModal.item.requester_name}
                            </label>
                            <textarea
                                rows={3}
                                value={actionNote}
                                onChange={(e) => setActionNote(e.target.value)}
                                placeholder="Explain what needs to be updated or why this is rejected..."
                                className="w-full rounded-xl border border-[#E2E8F0] p-2.5 text-xs text-[#17212F] focus:outline-none focus:border-[#2878C7]"
                                required
                            />
                        </div>

                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setActionModal(null)}
                                className="px-3.5 py-2 rounded-xl border border-[#E2E8F0] text-xs font-bold text-[#5B6573] cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={Boolean(actingKey)}
                                className={`px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer disabled:opacity-50 ${
                                    actionModal.mode === "REJECT"
                                        ? "bg-rose-600 hover:bg-rose-700"
                                        : "bg-amber-600 hover:bg-amber-700"
                                }`}
                            >
                                {actionModal.mode === "REJECT" ? "Confirm Reject" : "Request Changes"}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* New Administrative Request Modal */}
            {newReqModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form
                        onSubmit={handleSubmitNewRequest}
                        className="bg-white rounded-2xl border border-[#E2E8F0] max-w-md w-full p-5 space-y-4 shadow-xl"
                    >
                        <div className="flex items-center justify-between gap-2">
                            <h3 className="text-sm font-bold text-[#17212F]">New Administrative Request</h3>
                            <button
                                type="button"
                                onClick={() => setNewReqModal(false)}
                                className="text-[#5B6573] hover:text-[#17212F] cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="space-y-3 text-xs">
                            <div>
                                <label className="block font-bold text-[#17212F] mb-1">Request Type</label>
                                <select
                                    value={newReqForm.subtype}
                                    onChange={(e) => setNewReqForm({ ...newReqForm, subtype: e.target.value })}
                                    className="w-full rounded-xl border border-[#E2E8F0] p-2.5 bg-[#F6F8FB]"
                                >
                                    {ADMIN_REQUEST_SUBTYPES.map((st) => (
                                        <option key={st.value} value={st.value}>{st.label}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block font-bold text-[#17212F] mb-1">Summary Title</label>
                                <input
                                    type="text"
                                    value={newReqForm.title}
                                    onChange={(e) => setNewReqForm({ ...newReqForm, title: e.target.value })}
                                    placeholder="e.g., Shift change for Friday Dec 12"
                                    className="w-full rounded-xl border border-[#E2E8F0] p-2.5"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block font-bold text-[#17212F] mb-1">Details / Reason</label>
                                <textarea
                                    rows={3}
                                    value={newReqForm.reason}
                                    onChange={(e) => setNewReqForm({ ...newReqForm, reason: e.target.value })}
                                    placeholder="Add any dates, context, or justification for your manager..."
                                    className="w-full rounded-xl border border-[#E2E8F0] p-2.5"
                                />
                            </div>
                        </div>

                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setNewReqModal(false)}
                                className="px-3.5 py-2 rounded-xl border border-[#E2E8F0] text-xs font-bold text-[#5B6573] cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={submittingReq}
                                className="px-4 py-2 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                                {submittingReq ? "Submitting..." : "Submit Request"}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Quick Preview Slide-Over Drawer */}
            {previewItem && createPortal(
                <div
                    className="fixed inset-0 z-[70] bg-slate-900/40 flex justify-end"
                    onClick={() => setPreviewItem(null)}
                >
                    <div
                        className="bg-white w-full max-w-lg h-full shadow-2xl border-l border-[#E2E8F0] flex flex-col justify-between overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="p-5 border-b border-[#E2E8F0] flex items-start justify-between gap-3">
                            <div className="space-y-1.5 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-[11px] font-bold font-mono text-[#17365D] bg-[#F6F8FB] border border-[#E2E8F0] px-2 py-0.5 rounded-lg">
                                        {previewItem.instance_code}
                                    </span>
                                    <ProcessBadge processType={previewItem.process_type} />
                                    <WorkflowStatusBadge status={previewData?.instance?.status || previewItem.status} />
                                </div>
                                <h3 className="text-base font-bold text-[#17212F] break-words">
                                    {previewData?.instance?.request_title || previewItem.request_title}
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setPreviewItem(null)}
                                className="p-1.5 rounded-lg text-[#5B6573] hover:bg-slate-100 cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="p-5 overflow-y-auto flex-1 space-y-4 text-xs">
                            {previewLoading ? (
                                <WorkflowLoadingSkeleton count={2} />
                            ) : previewData?.instance ? (
                                <>
                                    <div className="grid grid-cols-2 gap-3 bg-[#F6F8FB] rounded-xl border border-[#E2E8F0] p-3.5">
                                        <div>
                                            <div className="text-[#5B6573]">Submitted by</div>
                                            <div className="font-bold text-[#17212F] mt-0.5">{previewData.instance.requester_name}</div>
                                        </div>
                                        <div>
                                            <div className="text-[#5B6573]">Department</div>
                                            <div className="font-bold text-[#17212F] mt-0.5">{previewData.instance.department_name || "—"}</div>
                                        </div>
                                        <div>
                                            <div className="text-[#5B6573]">Amount / Hours</div>
                                            <div className="font-bold text-[#17212F] mt-0.5">
                                                {previewData.instance.request_amount !== null && previewData.instance.request_amount !== undefined
                                                    ? `${previewData.instance.currency} ${Number(previewData.instance.request_amount).toLocaleString()}`
                                                    : previewData.instance.request_quantity !== null && previewData.instance.request_quantity !== undefined
                                                    ? `${previewData.instance.request_quantity} ${previewData.instance.currency}`
                                                    : "—"}
                                            </div>
                                        </div>
                                        <div>
                                            <div className="text-[#5B6573]">Submitted on</div>
                                            <div className="font-bold text-[#17212F] mt-0.5">
                                                {previewData.instance.started_at
                                                    ? new Date(previewData.instance.started_at).toLocaleDateString()
                                                    : "—"}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Context details from source snapshot */}
                                    {previewData.instance.payload_snapshot_json && Object.keys(previewData.instance.payload_snapshot_json).length > 0 && (
                                        <div className="bg-white rounded-xl border border-[#E2E8F0] p-3.5 space-y-2">
                                            <div className="font-bold text-[#17212F]">Request Details</div>
                                            <div className="space-y-1.5 text-[#5B6573]">
                                                {previewData.instance.payload_snapshot_json.claim_code && (
                                                    <div>Claim ID: <strong className="text-[#17212F]">{previewData.instance.payload_snapshot_json.claim_code}</strong></div>
                                                )}
                                                {previewData.instance.payload_snapshot_json.period_start_date && (
                                                    <div>
                                                        Period: <strong className="text-[#17212F]">
                                                            {String(previewData.instance.payload_snapshot_json.period_start_date).slice(0, 10)} to {String(previewData.instance.payload_snapshot_json.period_end_date || "").slice(0, 10)}
                                                        </strong>
                                                        {previewData.instance.payload_snapshot_json.billable_hours !== undefined && (
                                                            <span> ({previewData.instance.payload_snapshot_json.billable_hours}h billable)</span>
                                                        )}
                                                    </div>
                                                )}
                                                {previewData.instance.payload_snapshot_json.doc_code && (
                                                    <div>Document: <strong className="text-[#17212F]">{previewData.instance.payload_snapshot_json.doc_code}</strong></div>
                                                )}
                                                {Array.isArray(previewData.instance.payload_snapshot_json.requested_permissions) && (
                                                    <div>Requested access: <strong className="text-[#17212F]">{previewData.instance.payload_snapshot_json.requested_permissions.join(", ")}</strong></div>
                                                )}
                                                {previewData.instance.payload_snapshot_json.subtype && (
                                                    <div>Category: <strong className="text-[#17212F]">{String(previewData.instance.payload_snapshot_json.subtype).replace(/_/g, " ")}</strong></div>
                                                )}
                                                {(previewData.instance.payload_snapshot_json.justification || previewData.instance.payload_snapshot_json.reason) && (
                                                    <div className="bg-[#F6F8FB] rounded-lg p-2.5 text-[#17212F] border border-[#E2E8F0] mt-1">
                                                        {previewData.instance.payload_snapshot_json.justification || previewData.instance.payload_snapshot_json.reason}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* Compact Step Summary */}
                                    <div className="space-y-2">
                                        <div className="font-bold text-[#17212F]">Approval Steps</div>
                                        {(previewData.steps || []).map((st) => (
                                            <div key={st.id} className="rounded-xl border border-[#E2E8F0] bg-[#F6F8FB] p-3 space-y-1.5">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="font-bold text-[#17212F]">
                                                        {st.step_order}. {st.step_name}
                                                    </span>
                                                    <WorkflowStatusBadge status={st.status} />
                                                </div>
                                                {(st.tasks || []).map((t) => (
                                                    <div key={t.id} className="flex items-center justify-between text-[11px] text-[#5B6573]">
                                                        <span>{t.assigned_user_name || t.assigned_role_name || "Approver"}</span>
                                                        <WorkflowStatusBadge status={t.status} />
                                                    </div>
                                                ))}
                                            </div>
                                        ))}
                                    </div>
                                </>
                            ) : null}
                        </div>

                        <div className="p-4 border-t border-[#E2E8F0] bg-[#F6F8FB] flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                                {getSourceEntityRoute(previewItem.source_entity_type, previewItem.source_entity_id) && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const route = getSourceEntityRoute(previewItem.source_entity_type, previewItem.source_entity_id);
                                            setPreviewItem(null);
                                            navigate(route.path);
                                        }}
                                        className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-[#17212F] text-xs font-bold cursor-pointer"
                                    >
                                        {getSourceEntityRoute(previewItem.source_entity_type, previewItem.source_entity_id).label}
                                        <ExternalLink className="w-3 h-3" />
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => {
                                        const targetId = previewItem.id;
                                        setPreviewItem(null);
                                        navigate(`/workflows/requests/${targetId}`);
                                    }}
                                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-[#17365D] text-xs font-bold cursor-pointer"
                                >
                                    Open Full Page
                                </button>
                            </div>

                            {previewData?.actionGuard?.hasPendingTask && Number(previewItem.requester_id) !== currentUserId && (
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        disabled={!previewData.actionGuard.canRequestChanges && !previewData.actionGuard.canReject}
                                        onClick={() => {
                                            const item = previewItem;
                                            setPreviewItem(null);
                                            setActionNote("");
                                            setActionModal({ item, mode: "REQUEST_CHANGES" });
                                        }}
                                        className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer"
                                    >
                                        Decline / Return
                                    </button>
                                    <button
                                        type="button"
                                        disabled={!previewData.actionGuard.canApprove}
                                        onClick={async () => {
                                            const item = previewItem;
                                            setPreviewItem(null);
                                            await handleQuickApprove(item);
                                        }}
                                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
                                    >
                                        Approve
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
}
