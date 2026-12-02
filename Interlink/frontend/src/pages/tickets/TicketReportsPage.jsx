import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { getTicketReports, getTicketMetadata } from "../../api/ticketApi";
import { TicketStateWrapper } from "../../components/tickets/TicketBadges";
import { formatDurationCompact } from "../../components/tickets/ticketConstants";

export default function TicketReportsPage() {
    const navigate = useNavigate();

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [days, setDays] = useState(30);
    const [queueId, setQueueId] = useState("");
    const [categoryId, setCategoryId] = useState("");
    const [metadata, setMetadata] = useState({ queues: [], categories: [] });
    const [reports, setReports] = useState(null);

    const loadReports = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const [repRes, metaRes] = await Promise.all([
                getTicketReports({
                    days,
                    queue_id: queueId || undefined,
                    category_id: categoryId || undefined
                }),
                getTicketMetadata()
            ]);
            setReports(repRes.data?.reports || null);
            if (metaRes.data?.data) {
                setMetadata({
                    queues: metaRes.data.data.queues || [],
                    categories: metaRes.data.data.categories || []
                });
            }
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load ticket reports.");
        } finally {
            setLoading(false);
        }
    }, [days, queueId, categoryId]);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadReports();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadReports]);

    const exportCsv = () => {
        if (!reports) return;
        const rows = [
            ["Metric", "Value"],
            ["Window (Days)", reports.days],
            ["Total Tickets", reports.kpi.total_tickets],
            ["Resolved Tickets", reports.kpi.resolved_tickets],
            ["SLA Compliance (%)", reports.kpi.sla_compliance_pct],
            ["Avg First Response (mins)", Math.round(reports.kpi.avg_first_response_mins || 0)],
            ["Avg Resolution (mins)", Math.round(reports.kpi.avg_resolution_mins || 0)],
            ["Reopen Rate (%)", reports.kpi.reopen_rate_pct],
            ["Escalation Rate (%)", reports.kpi.escalation_rate_pct],
            ["KB Deflections", reports.kpi.deflected_count],
            ["KB Deflection Rate (%)", reports.kpi.deflection_rate_pct]
        ];
        const csv = rows.map((r) => r.join(",")).join("\n");
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `ticket-report-${days}d.csv`;
        link.click();
        URL.revokeObjectURL(url);
    };

    const kpi = reports?.kpi || {};

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-5">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => navigate("/tickets")}
                        className="w-9 h-9 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] flex items-center justify-center text-[#5B6573] cursor-pointer"
                    >
                        <i className="fa-solid fa-arrow-left" />
                    </button>
                    <div>
                        <h1 className="text-2xl font-bold text-[#17212F] tracking-tight">Ticket Reports &amp; SLA Analytics</h1>
                        <p className="text-sm text-[#5B6573]">
                            Monitor SLA compliance, resolution velocity, escalations, reopens, and KB self-service deflection.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    <select
                        value={days}
                        onChange={(e) => setDays(Number(e.target.value))}
                        className="px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-lg font-semibold"
                    >
                        <option value={7}>Last 7 Days</option>
                        <option value={30}>Last 30 Days</option>
                        <option value={90}>Last 90 Days</option>
                        <option value={365}>Last 12 Months</option>
                    </select>
                    <select
                        value={queueId}
                        onChange={(e) => setQueueId(e.target.value)}
                        className="px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-lg font-semibold"
                    >
                        <option value="">All Queues</option>
                        {metadata.queues.map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}
                    </select>
                    <select
                        value={categoryId}
                        onChange={(e) => setCategoryId(e.target.value)}
                        className="px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-lg font-semibold"
                    >
                        <option value="">All Categories</option>
                        {metadata.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <button
                        onClick={exportCsv}
                        disabled={!reports}
                        className="px-3.5 py-2 rounded-lg bg-[#17365D] hover:bg-[#102642] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                        <i className="fa-solid fa-download mr-1.5" />
                        Export CSV
                    </button>
                </div>
            </div>

            <TicketStateWrapper
                loading={loading}
                error={error}
                permissionDenied={permissionDenied}
                isEmpty={!reports}
                onRetry={loadReports}
            >
                {reports && (
                    <>
                        {/* KPI Cards */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                            {[
                                { label: "Total Tickets", value: Number(kpi.total_tickets || 0), sub: `${Number(kpi.active_tickets || 0)} active` },
                                { label: "SLA Compliance", value: `${kpi.sla_compliance_pct ?? 100}%`, sub: `${Number(kpi.sla_breached_count || 0)} breached` },
                                { label: "Avg First Response", value: formatDurationCompact(kpi.avg_first_response_mins), sub: "Agent public reply" },
                                { label: "Avg Resolution", value: formatDurationCompact(kpi.avg_resolution_mins), sub: "Excl. paused SLA" },
                                { label: "Reopen Rate", value: `${kpi.reopen_rate_pct ?? 0}%`, sub: `${Number(kpi.reopened_tickets || 0)} reopened` },
                                { label: "KB Deflection", value: `${kpi.deflection_rate_pct ?? 0}%`, sub: `${Number(kpi.deflected_count || 0)} self-resolved` }
                            ].map((card) => (
                                <div key={card.label} className="bg-white border border-[#E2E8F0] rounded-xl p-4 shadow-2xs">
                                    <p className="text-[11px] font-semibold text-[#5B6573]">{card.label}</p>
                                    <p className="text-2xl font-bold text-[#17212F] mt-1">{card.value}</p>
                                    <p className="text-[11px] text-[#94A3B8] mt-1">{card.sub}</p>
                                </div>
                            ))}
                        </div>

                        {/* Breakdowns Grid */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                            {/* By Category */}
                            <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-2xs space-y-3">
                                <h3 className="text-sm font-bold text-[#17212F]">Volume &amp; Breaches by Category</h3>
                                {reports.byCategory.length === 0 ? (
                                    <p className="text-xs text-[#94A3B8] py-4">No ticket activity in selected window.</p>
                                ) : (
                                    <div className="space-y-2.5">
                                        {reports.byCategory.map((row) => {
                                            const maxTotal = Math.max(...reports.byCategory.map((x) => Number(x.total || 1)), 1);
                                            const pct = Math.round((Number(row.total) / maxTotal) * 100);
                                            return (
                                                <div key={row.name} className="space-y-1 text-xs">
                                                    <div className="flex justify-between">
                                                        <span className="font-semibold text-[#17212F]">{row.name}</span>
                                                        <span className="text-[#5B6573]">
                                                            {row.total} total • <span className="text-rose-600">{row.breached} breached</span>
                                                        </span>
                                                    </div>
                                                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                                                        <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: row.color || "#2878C7" }} />
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {/* By Queue */}
                            <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-2xs space-y-3">
                                <h3 className="text-sm font-bold text-[#17212F]">Queue Workload &amp; Resolution</h3>
                                {reports.byQueue.length === 0 ? (
                                    <p className="text-xs text-[#94A3B8] py-4">No queue data in selected window.</p>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-left text-xs border-collapse">
                                            <thead>
                                                <tr className="border-b border-[#E2E8F0] text-[11px] font-bold uppercase text-[#5B6573]">
                                                    <th className="py-2">Queue</th>
                                                    <th className="py-2 text-right">Total</th>
                                                    <th className="py-2 text-right">Resolved</th>
                                                    <th className="py-2 text-right">Breached</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-[#EDF2F7]">
                                                {reports.byQueue.map((q) => (
                                                    <tr key={q.name}>
                                                        <td className="py-2 font-semibold text-[#17212F]">{q.name}</td>
                                                        <td className="py-2 text-right">{q.total}</td>
                                                        <td className="py-2 text-right text-emerald-600 font-semibold">{q.resolved}</td>
                                                        <td className="py-2 text-right text-rose-600 font-semibold">{q.breached}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Agent Resolution Leaderboard */}
                        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-2xs space-y-3">
                            <h3 className="text-sm font-bold text-[#17212F]">Agent Performance</h3>
                            {reports.agentLeaderboard.length === 0 ? (
                                <p className="text-xs text-[#94A3B8] py-4">No assigned agent activity in selected window.</p>
                            ) : (
                                <div className="overflow-x-auto">
                                    <table className="w-full text-left text-xs border-collapse">
                                        <thead>
                                            <tr className="bg-[#F6F8FB] border-b border-[#E2E8F0] text-[11px] font-bold uppercase text-[#5B6573]">
                                                <th className="py-2.5 px-3">Agent</th>
                                                <th className="py-2.5 px-3 text-right">Assigned</th>
                                                <th className="py-2.5 px-3 text-right">Resolved</th>
                                                <th className="py-2.5 px-3 text-right">SLA Breached</th>
                                                <th className="py-2.5 px-3 text-right">Avg Resolution</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-[#EDF2F7]">
                                            {reports.agentLeaderboard.map((ag) => (
                                                <tr key={ag.id}>
                                                    <td className="py-2.5 px-3 font-semibold text-[#17212F]">{ag.name}</td>
                                                    <td className="py-2.5 px-3 text-right">{ag.assigned_count}</td>
                                                    <td className="py-2.5 px-3 text-right text-emerald-600 font-semibold">{ag.resolved_count}</td>
                                                    <td className="py-2.5 px-3 text-right text-rose-600 font-semibold">{ag.breached_count}</td>
                                                    <td className="py-2.5 px-3 text-right text-[#5B6573]">{formatDurationCompact(ag.avg_resolution_mins)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    </>
                )}
            </TicketStateWrapper>
        </div>
    );
}
