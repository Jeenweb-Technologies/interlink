import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { Search, BarChart3, Clock, CheckCircle2, AlertTriangle } from "lucide-react";
import {
    getWorkflowHistory,
    getWorkflowReportsSummary
} from "../../api/workflowApi";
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

export default function WorkflowReportsPage() {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [filters, setFilters] = useState({
        process_type: "",
        status: "",
        search: "",
        start_date: "",
        end_date: ""
    });

    const [history, setHistory] = useState([]);
    const [summary, setSummary] = useState({});
    const [byProcess, setByProcess] = useState([]);
    const [bottlenecks, setBottlenecks] = useState([]);

    const loadReports = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            setPermissionDenied(false);
            const cleanParams = Object.fromEntries(
                Object.entries(filters).filter(([, v]) => String(v || "").trim() !== "")
            );
            const [histRes, sumRes] = await Promise.all([
                getWorkflowHistory(cleanParams),
                getWorkflowReportsSummary(cleanParams)
            ]);
            setHistory(histRes.data?.history || []);
            setSummary(sumRes.data?.summary || {});
            setByProcess(sumRes.data?.byProcess || []);
            setBottlenecks(sumRes.data?.bottlenecks || []);
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load workflow history & reports.");
        } finally {
            setLoading(false);
        }
    }, [filters]);

    useEffect(() => {
        const t = setTimeout(() => loadReports(), 150);
        return () => clearTimeout(t);
    }, [loadReports]);

    if (permissionDenied) {
        return <WorkflowPermissionDenied onBack={() => navigate("/workflows/inbox")} />;
    }

    const hasFilters = Object.values(filters).some((v) => String(v || "").trim() !== "");

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-4" data-screen-id="WF-06">
            <WorkflowNavHeader
                screenId="WF-06"
                title="Workflow History & Reports"
                subtitle="Audit-ready execution history, SLA compliance rate, average turnaround time, and bottleneck stage analytics."
                activePath="/workflows/reports"
                onNavigate={navigate}
            />

            {/* Filter Bar */}
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 flex flex-wrap items-center gap-2.5 text-xs">
                <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-3.5 h-3.5 text-[#5B6573] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                        type="text"
                        value={filters.search}
                        onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                        placeholder="Search instance code, title, requester..."
                        className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]"
                    />
                </div>
                <select
                    value={filters.process_type}
                    onChange={(e) => setFilters({ ...filters, process_type: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]"
                >
                    <option value="">All Processes</option>
                    {Object.values(PROCESS_TYPE_META).map((p) => (
                        <option key={p.key} value={p.key}>{p.label}</option>
                    ))}
                </select>
                <select
                    value={filters.status}
                    onChange={(e) => setFilters({ ...filters, status: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]"
                >
                    <option value="">All Statuses</option>
                    <option value="IN_PROGRESS">In Progress</option>
                    <option value="CHANGES_REQUESTED">Changes Requested</option>
                    <option value="ESCALATED">Escalated</option>
                    <option value="APPROVED">Approved</option>
                    <option value="REJECTED">Rejected</option>
                </select>
                <input
                    type="date"
                    value={filters.start_date}
                    onChange={(e) => setFilters({ ...filters, start_date: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]"
                />
                <input
                    type="date"
                    value={filters.end_date}
                    onChange={(e) => setFilters({ ...filters, end_date: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]"
                />
            </div>

            {loading ? (
                <WorkflowLoadingSkeleton count={4} />
            ) : error ? (
                <WorkflowErrorState message={error} onRetry={loadReports} />
            ) : (
                <>
                    {/* KPI Summary Cards */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4">
                            <div className="flex items-center justify-between text-xs text-[#5B6573] font-semibold">
                                <span>Total Workflows</span>
                                <BarChart3 className="w-4 h-4 text-[#2878C7]" />
                            </div>
                            <div className="text-2xl font-bold text-[#17212F] mt-2">{summary.total_requests || 0}</div>
                        </div>
                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4">
                            <div className="flex items-center justify-between text-xs text-[#5B6573] font-semibold">
                                <span>SLA Compliance</span>
                                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            </div>
                            <div className="text-2xl font-bold text-[#17212F] mt-2">
                                {summary.sla_compliance_pct !== null && summary.sla_compliance_pct !== undefined ? `${summary.sla_compliance_pct}%` : "100%"}
                            </div>
                        </div>
                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4">
                            <div className="flex items-center justify-between text-xs text-[#5B6573] font-semibold">
                                <span>Avg Turnaround</span>
                                <Clock className="w-4 h-4 text-indigo-600" />
                            </div>
                            <div className="text-2xl font-bold text-[#17212F] mt-2">
                                {summary.avg_turnaround_hours ? `${summary.avg_turnaround_hours}h` : "—"}
                            </div>
                        </div>
                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4">
                            <div className="flex items-center justify-between text-xs text-[#5B6573] font-semibold">
                                <span>Escalated</span>
                                <AlertTriangle className="w-4 h-4 text-rose-600" />
                            </div>
                            <div className="text-2xl font-bold text-[#17212F] mt-2">{summary.escalated_count || 0}</div>
                        </div>
                    </div>

                    {/* Breakdown & Bottlenecks */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-3">
                            <h3 className="text-sm font-bold text-[#17212F]">Volume & Turnaround by Process</h3>
                            {byProcess.length === 0 ? (
                                <p className="text-xs text-[#5B6573]">No process breakdown available yet.</p>
                            ) : (
                                <div className="space-y-2">
                                    {byProcess.map((row) => (
                                        <div key={row.process_type} className="flex items-center justify-between text-xs bg-[#F6F8FB] rounded-xl px-3 py-2 border border-[#E2E8F0]">
                                            <ProcessBadge processType={row.process_type} />
                                            <div className="flex items-center gap-4 text-[#5B6573]">
                                                <span>Total: <strong className="text-[#17212F]">{row.total}</strong></span>
                                                <span>Approved: <strong className="text-emerald-700">{row.approved}</strong></span>
                                                <span>Avg: <strong className="text-[#17212F]">{row.avg_hours || 0}h</strong></span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-3">
                            <h3 className="text-sm font-bold text-[#17212F]">Top Bottleneck Stages</h3>
                            {bottlenecks.length === 0 ? (
                                <p className="text-xs text-[#5B6573]">No step latency records available yet.</p>
                            ) : (
                                <div className="space-y-2">
                                    {bottlenecks.map((b, i) => (
                                        <div key={i} className="flex items-center justify-between text-xs bg-[#F6F8FB] rounded-xl px-3 py-2 border border-[#E2E8F0]">
                                            <div>
                                                <div className="font-bold text-[#17212F]">{b.step_name}</div>
                                                <div className="text-[11px] text-[#5B6573]">{b.process_type}</div>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <span className="text-rose-600 font-semibold">{b.breach_count} breaches</span>
                                                <span className="font-bold text-[#17365D]">{b.avg_step_hours || 0}h avg</span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* History Table */}
                    {history.length === 0 ? (
                        hasFilters ? (
                            <WorkflowNoSearchResults
                                query={filters.search}
                                onClear={() => setFilters({ process_type: "", status: "", search: "", start_date: "", end_date: "" })}
                            />
                        ) : (
                            <WorkflowEmptyState
                                title="No workflow history yet"
                                description="Submitted expense, timesheet, document, access, and admin requests will appear here."
                                icon={BarChart3}
                            />
                        )
                    ) : (
                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 overflow-x-auto">
                            <table className="w-full text-xs text-left">
                                <thead>
                                    <tr className="border-b border-[#E2E8F0] text-[#5B6573]">
                                        <th className="py-2.5 px-3">Code</th>
                                        <th className="py-2.5 px-3">Process</th>
                                        <th className="py-2.5 px-3">Title</th>
                                        <th className="py-2.5 px-3">Requester</th>
                                        <th className="py-2.5 px-3">Version</th>
                                        <th className="py-2.5 px-3">Status</th>
                                        <th className="py-2.5 px-3">Duration</th>
                                        <th className="py-2.5 px-3">Started</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {history.map((row) => (
                                        <tr
                                            key={row.id}
                                            onClick={() => navigate(`/workflows/requests/${row.id}`)}
                                            className="border-b border-[#E2E8F0]/60 hover:bg-[#F6F8FB] cursor-pointer"
                                        >
                                            <td className="py-2.5 px-3 font-mono font-bold text-[#17365D]">{row.instance_code}</td>
                                            <td className="py-2.5 px-3"><ProcessBadge processType={row.process_type} /></td>
                                            <td className="py-2.5 px-3 font-semibold text-[#17212F]">{row.request_title}</td>
                                            <td className="py-2.5 px-3 text-[#5B6573]">{row.requester_name}</td>
                                            <td className="py-2.5 px-3">v{row.version_number}</td>
                                            <td className="py-2.5 px-3"><WorkflowStatusBadge status={row.status} /></td>
                                            <td className="py-2.5 px-3 text-[#5B6573]">
                                                {row.duration_minutes !== null ? `${Math.round(row.duration_minutes / 60 * 10) / 10}h` : "—"}
                                            </td>
                                            <td className="py-2.5 px-3 text-[#5B6573]">{new Date(row.started_at).toLocaleDateString()}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
