import { useState, useEffect } from "react";
import { TICKET_STATUS_META, TICKET_PRIORITY_META, formatDurationCompact } from "./ticketConstants";
import { ThemedButton } from "../ui/ThemedControls";

export function TicketStatusBadge({ status = "open", size = "sm" }) {
    const meta = TICKET_STATUS_META[status] || TICKET_STATUS_META.open;
    const pad = size === "xs" ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-0.5 text-xs";
    return (
        <span className={`inline-flex items-center gap-1.5 rounded-full font-semibold border ${meta.bg} ${meta.text} ${meta.border} ${pad}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
            {meta.label}
        </span>
    );
}

export function TicketPriorityBadge({ priority = "medium", size = "sm" }) {
    const meta = TICKET_PRIORITY_META[priority] || TICKET_PRIORITY_META.medium;
    const pad = size === "xs" ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-0.5 text-xs";
    return (
        <span className={`inline-flex items-center gap-1 rounded-full font-semibold border ${meta.bg} ${meta.text} ${meta.border} ${pad}`}>
            <i className={`fa-solid ${meta.icon} text-[10px]`} />
            {meta.label}
        </span>
    );
}

export function TicketSlaPill({ ticket }) {
    const [nowMs, setNowMs] = useState(() => Date.now());

    useEffect(() => {
        const timer = setInterval(() => setNowMs(Date.now()), 30000);
        return () => clearInterval(timer);
    }, []);

    if (!ticket) return null;
    const { status, sla_paused_at, resolution_breached, first_response_breached, resolution_due_at, sla_warning_sent_at } = ticket;

    if (["resolved", "closed", "merged"].includes(status)) {
        if (resolution_breached) {
            return (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                    <i className="fa-solid fa-triangle-exclamation text-[10px]" />
                    SLA Missed
                </span>
            );
        }
        return (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <i className="fa-solid fa-circle-check text-[10px]" />
                SLA Met
            </span>
        );
    }

    if (sla_paused_at || status === "pending_requester") {
        return (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                <i className="fa-solid fa-pause text-[10px]" />
                SLA Paused
            </span>
        );
    }

    if (resolution_breached || first_response_breached) {
        return (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-600 text-white shadow-2xs">
                <i className="fa-solid fa-clock text-[10px]" />
                SLA Breached
            </span>
        );
    }

    if (!resolution_due_at) {
        return <span className="text-xs text-[#94A3B8]">No SLA</span>;
    }

    const diffMs = new Date(resolution_due_at).getTime() - nowMs;
    const diffMins = Math.round(diffMs / 60000);

    if (diffMins <= 0) {
        return (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-600 text-white">
                <i className="fa-solid fa-clock text-[10px]" />
                Overdue
            </span>
        );
    }

    const isAtRisk = Boolean(sla_warning_sent_at) || diffMins <= 60;
    return (
        <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                isAtRisk
                    ? "bg-amber-50 text-amber-700 border-amber-200"
                    : "bg-slate-50 text-[#5B6573] border-[#E2E8F0]"
            }`}
            title={`Resolution due: ${new Date(resolution_due_at).toLocaleString()}`}
        >
            <i className="fa-regular fa-clock text-[10px]" />
            {formatDurationCompact(diffMins)} left
        </span>
    );
}

/**
 * Standard State Wrapper covering loading, permission-denied, error/retry, empty, and no-results
 */
export function TicketStateWrapper({
    loading,
    error,
    permissionDenied,
    isEmpty,
    hasActiveFilters,
    onRetry,
    onClearFilters,
    emptyTitle = "No tickets yet",
    emptyDescription = "Create your first support ticket to get started.",
    emptyAction = null,
    children
}) {
    if (permissionDenied) {
        return (
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-10 text-center shadow-2xs">
                <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center text-lg">
                    <i className="fa-solid fa-lock" />
                </div>
                <h3 className="text-base font-bold text-[#17212F]">Access Restricted</h3>
                <p className="text-sm text-[#5B6573] mt-1 max-w-md mx-auto">
                    You do not have permission to view this ticket resource. Contact your administrator if you need access.
                </p>
            </div>
        );
    }

    if (loading) {
        return (
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-10 text-center shadow-2xs">
                <div
                    className="w-9 h-9 mx-auto mb-3 border-4 border-t-transparent rounded-full animate-spin"
                    style={{ borderColor: "var(--org-rail-accent, #2878C7)", borderTopColor: "transparent" }}
                />
                <p className="text-sm font-medium text-[#5B6573]">Loading ticket workspace...</p>
            </div>
        );
    }

    if (error) {
        return (
            <div className="bg-white border border-rose-200 rounded-xl p-10 text-center shadow-2xs">
                <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center text-lg">
                    <i className="fa-solid fa-circle-exclamation" />
                </div>
                <h3 className="text-base font-bold text-[#17212F]">Unable to Load Data</h3>
                <p className="text-sm text-[#5B6573] mt-1">{error}</p>
                {onRetry && (
                    <ThemedButton
                        variant="primary"
                        size="md"
                        onClick={onRetry}
                        className="mt-4 rounded-lg text-sm"
                    >
                        <i className="fa-solid fa-rotate-right mr-1" />
                        Retry
                    </ThemedButton>
                )}
            </div>
        );
    }

    if (isEmpty && hasActiveFilters) {
        return (
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-10 text-center shadow-2xs">
                <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-slate-100 text-[#5B6573] flex items-center justify-center text-lg">
                    <i className="fa-solid fa-filter-circle-xmark" />
                </div>
                <h3 className="text-base font-bold text-[#17212F]">No matching tickets</h3>
                <p className="text-sm text-[#5B6573] mt-1">Try adjusting your queue selection, search query, or filters.</p>
                {onClearFilters && (
                    <button
                        onClick={onClearFilters}
                        className="mt-4 px-4 py-2 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] text-[#17212F] text-sm font-semibold cursor-pointer"
                    >
                        Clear Filters
                    </button>
                )}
            </div>
        );
    }

    if (isEmpty) {
        return (
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-12 text-center shadow-2xs">
                <div className="w-14 h-14 mx-auto mb-3 rounded-2xl org-accent-icon-box flex items-center justify-center text-xl">
                    <i className="fa-solid fa-ticket" />
                </div>
                <h3 className="text-base font-bold text-[#17212F]">{emptyTitle}</h3>
                <p className="text-sm text-[#5B6573] mt-1 max-w-md mx-auto">{emptyDescription}</p>
                {emptyAction && <div className="mt-5">{emptyAction}</div>}
            </div>
        );
    }

    return children;
}
