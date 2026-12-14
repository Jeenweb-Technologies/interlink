import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import DashboardWidgetShell from "../DashboardWidgetShell";
import { getTicketQueueSummary } from "../../../api/ticketApi";

export default function TicketsSummaryWidget({
    shellProps,
    refreshSignal = 0
}) {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [summary, setSummary] = useState({});

    const loadSummary = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const res = await getTicketQueueSummary();
            if (res.data?.success) {
                setSummary(res.data.summary || {});
            }
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load ticket summary.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadSummary();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadSummary, refreshSignal]);

    const cards = [
        { label: "Active", value: Number(summary.active_total || 0), cls: "bg-blue-50 text-blue-700 border-blue-200" },
        { label: "Assigned to Me", value: Number(summary.assigned_to_me_count || 0), cls: "bg-indigo-50 text-indigo-700 border-indigo-200" },
        { label: "Escalated", value: Number(summary.escalated_count || 0), cls: "bg-amber-50 text-amber-700 border-amber-200" },
        { label: "SLA Breached", value: Number(summary.sla_breached_count || 0), cls: "bg-rose-50 text-rose-700 border-rose-200" }
    ];

    return (
        <DashboardWidgetShell
            title="Support Tickets"
            icon="fa-solid fa-ticket"
            accent="rose"
            count={Number(summary.active_total || 0)}
            loading={loading}
            error={error}
            onRetry={loadSummary}
            onRefresh={loadSummary}
            viewAllLabel="Tickets"
            onViewAll={() => navigate("/tickets")}
            footer={
                <>
                    <span>{Number(summary.my_requests_count || 0)} my requests</span>
                    <button
                        type="button"
                        onClick={() => navigate("/tickets/new")}
                        className="text-[#0056cf] font-semibold hover:underline cursor-pointer"
                    >
                        + New Ticket
                    </button>
                </>
            }
            {...shellProps}
        >
            <div className="p-4 grid grid-cols-2 gap-3">
                {cards.map((c) => (
                    <button
                        key={c.label}
                        type="button"
                        onClick={() => navigate("/tickets")}
                        className={`p-3 rounded-lg border text-left transition-transform hover:-translate-y-0.5 cursor-pointer ${c.cls}`}
                    >
                        <div className="text-xl font-bold">{c.value}</div>
                        <div className="text-[11px] font-semibold opacity-90">{c.label}</div>
                    </button>
                ))}
            </div>
        </DashboardWidgetShell>
    );
}
