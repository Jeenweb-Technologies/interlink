import {
    Lock,
    TriangleAlert,
    Inbox,
    RotateCw,
    SearchX,
    CheckCircle2
} from "lucide-react";
import { PROCESS_TYPE_META, STATUS_BADGE_MAP } from "./workflowTokens";

export function ProcessBadge({ processType }) {
    const meta = PROCESS_TYPE_META[processType] || {
        label: processType || "Workflow",
        badgeClass: "bg-slate-100 text-[#5B6573] border-[#E2E8F0]"
    };
    return (
        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${meta.badgeClass}`}>
            {meta.label}
        </span>
    );
}

export function WorkflowStatusBadge({ status }) {
    const cls = STATUS_BADGE_MAP[status] || "bg-slate-100 text-[#5B6573] border-[#E2E8F0]";
    return (
        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${cls}`}>
            {String(status || "PENDING").replace(/_/g, " ")}
        </span>
    );
}

export function WorkflowLoadingSkeleton({ count = 4 }) {
    return (
        <div className="space-y-3 animate-pulse" data-ui-state="loading">
            {Array.from({ length: count }).map((_, idx) => (
                <div key={idx} className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                        <div className="h-4 w-48 bg-slate-200 rounded" />
                        <div className="h-5 w-24 bg-slate-100 rounded-full" />
                    </div>
                    <div className="h-3 w-2/3 bg-slate-100 rounded" />
                    <div className="flex gap-2">
                        <div className="h-5 w-20 bg-slate-100 rounded-full" />
                        <div className="h-5 w-28 bg-slate-100 rounded-full" />
                    </div>
                </div>
            ))}
        </div>
    );
}

export function WorkflowEmptyState({ title, description, actionLabel, onAction, icon: IconComp = Inbox }) {
    return (
        <div
            className="bg-white rounded-2xl border border-[#E2E8F0] p-10 text-center flex flex-col items-center justify-center space-y-3"
            data-ui-state="empty"
        >
            <div className="w-12 h-12 rounded-2xl bg-[#F6F8FB] border border-[#E2E8F0] text-[#2878C7] flex items-center justify-center">
                <IconComp className="w-6 h-6" />
            </div>
            <div>
                <h3 className="text-base font-bold text-[#17212F]">{title}</h3>
                <p className="text-xs text-[#5B6573] max-w-md mt-1">{description}</p>
            </div>
            {actionLabel && onAction && (
                <button
                    type="button"
                    onClick={onAction}
                    className="px-4 py-2 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold transition-colors cursor-pointer"
                >
                    {actionLabel}
                </button>
            )}
        </div>
    );
}

export function WorkflowNoSearchResults({ query = "", onClear }) {
    return (
        <div
            className="bg-white rounded-2xl border border-[#E2E8F0] p-10 text-center flex flex-col items-center justify-center space-y-3"
            data-ui-state="no-search-results"
        >
            <div className="w-12 h-12 rounded-2xl bg-[#F6F8FB] border border-[#E2E8F0] text-[#5B6573] flex items-center justify-center">
                <SearchX className="w-6 h-6" />
            </div>
            <div>
                <h3 className="text-sm font-bold text-[#17212F]">No matching workflows found</h3>
                <p className="text-xs text-[#5B6573] mt-1">
                    {query ? `No results matched "${query}".` : "Try adjusting your active filters or search query."}
                </p>
            </div>
            {onClear && (
                <button
                    type="button"
                    onClick={onClear}
                    className="px-4 py-2 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold transition-colors cursor-pointer"
                >
                    Reset Filters
                </button>
            )}
        </div>
    );
}

export function WorkflowErrorState({ message = "Unable to load workflow data.", onRetry }) {
    return (
        <div
            className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-3"
            data-ui-state="error"
        >
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
                <TriangleAlert className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-[#17212F]">Failed to load</h3>
            <p className="text-xs text-[#5B6573] max-w-md mx-auto">{message}</p>
            {onRetry && (
                <button
                    type="button"
                    onClick={onRetry}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold transition-colors cursor-pointer"
                >
                    <RotateCw className="w-3.5 h-3.5" />
                    Retry
                </button>
            )}
        </div>
    );
}

export function WorkflowPermissionDenied({
    message = "You do not have permission to access this workflow screen.",
    onBack
}) {
    return (
        <div className="min-h-full bg-[#F6F8FB] p-6 flex items-center justify-center" data-ui-state="permission-denied">
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-8 max-w-md w-full text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                    <Lock className="w-6 h-6" />
                </div>
                <h2 className="text-base font-bold text-[#17212F]">Access Restricted</h2>
                <p className="text-xs text-[#5B6573]">{message}</p>
                {onBack && (
                    <button
                        type="button"
                        onClick={onBack}
                        className="px-4 py-2 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold cursor-pointer"
                    >
                        Back to Approval Inbox
                    </button>
                )}
            </div>
        </div>
    );
}

export function WorkflowSuccessBanner({ message, onDismiss }) {
    if (!message) return null;
    return (
        <div
            className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3"
            data-ui-state="success"
        >
            <div className="flex items-center gap-2 text-emerald-800 text-xs font-semibold">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                <span>{message}</span>
            </div>
            {onDismiss && (
                <button
                    type="button"
                    onClick={onDismiss}
                    className="text-emerald-700 hover:text-emerald-900 text-xs font-bold cursor-pointer"
                >
                    Dismiss
                </button>
            )}
        </div>
    );
}

export function WorkflowNavHeader({ screenId, title, subtitle, activePath, onNavigate, rightSlot = null }) {
    const tabs = [
        { label: "Approval Inbox", path: "/workflows/inbox" },
        { label: "Templates", path: "/workflows/templates" },
        { label: "Designer", path: "/workflows/designer" },
        { label: "Delegations", path: "/workflows/delegations" },
        { label: "History & Reports", path: "/workflows/reports" }
    ];

    return (
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 sm:p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#17365D] text-white">
                            {screenId}
                        </span>
                        <h1 className="text-lg font-bold text-[#17212F]">{title}</h1>
                    </div>
                    <p className="text-xs text-[#5B6573]">{subtitle}</p>
                </div>
                {rightSlot && <div className="flex items-center gap-2 flex-wrap">{rightSlot}</div>}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap border-t border-[#E2E8F0] pt-3">
                {tabs.map((tab) => {
                    const isActive = activePath === tab.path || activePath.startsWith(`${tab.path}/`);
                    return (
                        <button
                            key={tab.path}
                            type="button"
                            onClick={() => onNavigate(tab.path)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                                isActive
                                    ? "bg-[#17365D] text-white"
                                    : "bg-[#F6F8FB] text-[#5B6573] hover:text-[#17212F] hover:bg-slate-200/70"
                            }`}
                        >
                            {tab.label}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
