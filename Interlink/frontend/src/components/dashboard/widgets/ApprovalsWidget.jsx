import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import DashboardWidgetShell from "../DashboardWidgetShell";
import { ThemedButton } from "../../ui/ThemedControls";
import { getWorkflowInbox } from "../../../api/workflowApi";
import { formatDueBadge, TONE_BADGE_MAP } from "../dashboardHelpers";

export default function ApprovalsWidget({
    shellProps,
    refreshSignal = 0,
    onStatsChange
}) {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [items, setItems] = useState([]);
    const [totalCount, setTotalCount] = useState(0);

    const loadInbox = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const res = await getWorkflowInbox({ tab: "pending_my_action" });
            if (res.data?.success) {
                const list = res.data.items || [];
                const kpiCount = res.data.kpis?.pending_my_action;
                const count = typeof kpiCount === "number" ? kpiCount : list.length;
                setItems(list);
                setTotalCount(count);
                onStatsChange?.({ pendingCount: count });
            } else {
                setError("Could not load approvals.");
            }
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load approval inbox.");
        } finally {
            setLoading(false);
        }
    }, [onStatsChange]);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadInbox();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadInbox, refreshSignal]);

    return (
        <DashboardWidgetShell
            title="Pending Approvals"
            icon="fa-solid fa-stamp"
            accent="indigo"
            count={totalCount}
            loading={loading}
            error={error}
            onRetry={loadInbox}
            onRefresh={loadInbox}
            viewAllLabel="Inbox"
            onViewAll={() => navigate("/workflows/inbox")}
            footer={
                <>
                    <span>{totalCount > 6 ? `+${totalCount - 6} more in inbox` : "Synced with Approval Inbox"}</span>
                    <ThemedButton
                        variant="link"
                        onClick={() => navigate("/workflows/inbox")}
                        className="text-[11px]"
                    >
                        Open Inbox →
                    </ThemedButton>
                </>
            }
            {...shellProps}
        >
            <div className="divide-y divide-slate-100 max-h-[320px] overflow-y-auto">
                {items.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-400">
                        No approvals awaiting your action.
                    </div>
                ) : (
                    items.slice(0, 6).map((item) => {
                        const sla = formatDueBadge(item.step_sla_due_at || item.sla_due_at);
                        return (
                            <button
                                key={`${item.id}-${item.task_id || "req"}`}
                                type="button"
                                onClick={() => navigate(`/workflows/requests/${item.id}`)}
                                className="w-full text-left px-4 sm:px-5 py-3 hover:bg-slate-50/90 transition-colors cursor-pointer flex flex-col gap-1.5"
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <span className="text-xs font-semibold text-slate-800 line-clamp-1">
                                        {item.request_title || item.workflow_name}
                                    </span>
                                    <span
                                        className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                            item.status === "ESCALATED"
                                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                                : "bg-indigo-50 text-indigo-700 border-indigo-200"
                                        }`}
                                    >
                                        {item.status === "ESCALATED" ? "Escalated" : "Action Needed"}
                                    </span>
                                </div>
                                <div className="flex items-center justify-between gap-2 text-[11px]">
                                    <span className="text-slate-500 truncate">
                                        {item.requester_name ? `From ${item.requester_name}` : item.instance_code}
                                        {item.active_step_name ? ` · ${item.active_step_name}` : ""}
                                    </span>
                                    {(item.step_sla_due_at || item.sla_due_at) && (
                                        <span className={`shrink-0 px-2 py-0.5 rounded-full border font-medium ${TONE_BADGE_MAP[sla.tone]}`}>
                                            {sla.label}
                                        </span>
                                    )}
                                </div>
                            </button>
                        );
                    })
                )}
            </div>
        </DashboardWidgetShell>
    );
}
