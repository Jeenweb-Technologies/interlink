import { useEffect, useState, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
    Download,
    Info,
    CalendarClock,
    RefreshCw,
    ShieldAlert
} from "lucide-react";
import {
    getAnalyticsMeta,
    getAnalyticsDashboard,
    exportAnalyticsReport
} from "../../api/analyticsApi";
import DataTable from "../../components/DataTable";
import AnalyticsFilterBar from "../../components/analytics/AnalyticsFilterBar";
import MetricDefinitionsModal from "../../components/analytics/MetricDefinitionsModal";

const SCREEN_META = {
    work: { title: "Work Report", subtitle: "Cross-domain operational summary across your permitted workspaces." },
    projects: { title: "Project Report", subtitle: "Portfolio status and project milestone tracking." },
    tasks: { title: "Task Report", subtitle: "Task completion rate, overdue tasks, and assignee workload." },
    tickets: { title: "Ticket Report", subtitle: "Ticket volume, response/resolution times, and SLA compliance." },
    documents: { title: "Document Report", subtitle: "Document storage, classification inventory, access events, and pending reviews." },
    time: { title: "Time Report", subtitle: "Attendance exceptions, submitted/approved hours, and project time allocation." },
    expenses: { title: "Expense Report", subtitle: "Expense totals, approval aging, and reimbursement status." },
    performance: { title: "Performance Report", subtitle: "Performance cycle completion and goal progress." }
};

const EMPTY_FILTERS = {
    date_from: "",
    date_to: "",
    department_id: "",
    team_id: "",
    employee_id: "",
    project_id: "",
    status: "",
    label_id: "",
    priority: ""
};

const formatBytes = (bytes) => {
    const num = Number(bytes || 0);
    if (num < 1024) return `${num} B`;
    if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
    if (num < 1024 * 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(2)} MB`;
    return `${(num / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

const formatDateVal = (v) => {
    if (!v) return "—";
    const dt = new Date(v);
    return Number.isNaN(dt.getTime()) ? String(v) : dt.toLocaleDateString();
};

export default function AnalyticsDashboardPage({ dashboardKey = "work" }) {
    const navigate = useNavigate();

    const [metaLoading, setMetaLoading] = useState(true);
    const [meta, setMeta] = useState(null);
    const [filters, setFilters] = useState(EMPTY_FILTERS);

    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);
    const [data, setData] = useState(null);

    const [formulasOpen, setFormulasOpen] = useState(false);
    const [exportingFormat, setExportingFormat] = useState("");

    useEffect(() => {
        let active = true;
        (async () => {
            setMetaLoading(true);
            try {
                const res = await getAnalyticsMeta();
                if (!active) return;
                if (res.data?.success) {
                    const m = res.data.data;
                    setMeta(m);
                    if (!m.permittedDashboards?.includes(dashboardKey)) {
                        setPermissionDenied(true);
                    }
                }
            } catch (err) {
                if (!active) return;
                if (err.response?.status === 403) setPermissionDenied(true);
                else setError(err.response?.data?.message || "Failed to load report metadata.");
            } finally {
                if (active) setMetaLoading(false);
            }
        })();
        return () => { active = false; };
    }, [dashboardKey]);

    const loadDashboard = useCallback(async () => {
        if (!meta || !dashboardKey) return;
        setLoading(true);
        setError("");
        try {
            const clean = Object.fromEntries(
                Object.entries(filters).filter(([, v]) => v !== "" && v !== null && v !== undefined)
            );
            const res = await getAnalyticsDashboard(dashboardKey, clean);
            if (res.data?.success) {
                setData(res.data.data);
                setPermissionDenied(false);
            }
        } catch (err) {
            if (err.response?.status === 403) {
                setError(err.response?.data?.message || "Forbidden for selected filter or report.");
            } else {
                setError(err.response?.data?.message || "Failed to load report.");
            }
        } finally {
            setLoading(false);
        }
    }, [meta, dashboardKey, filters]);

    useEffect(() => {
        if (meta && !permissionDenied) {
            const timer = setTimeout(() => { loadDashboard(); }, 0);
            return () => clearTimeout(timer);
        }
    }, [meta, permissionDenied, loadDashboard]);

    const handleExport = async (format) => {
        setExportingFormat(format);
        try {
            const clean = Object.fromEntries(
                Object.entries(filters).filter(([, v]) => v !== "" && v !== null && v !== undefined)
            );
            const res = await exportAnalyticsReport({
                dashboard_key: dashboardKey,
                format,
                filters: clean
            });
            const ext = format.toLowerCase();
            const blob = new Blob([res.data], { type: res.headers["content-type"] });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `interlink-${dashboardKey}-report-${new Date().toISOString().slice(0, 10)}.${ext}`;
            a.click();
            URL.revokeObjectURL(url);
            toast.success(`Exported ${format} report`);
        } catch (err) {
            toast.error(err.response?.data?.message || `Failed to export ${format}`);
        } finally {
            setExportingFormat("");
        }
    };

    const screenMeta = SCREEN_META[dashboardKey] || SCREEN_META.work;

    if (metaLoading) {
        return (
            <div className="min-h-screen bg-[#F6F8FB] p-6 flex items-center justify-center text-sm text-[#5B6573]">
                Loading {screenMeta.title}...
            </div>
        );
    }

    if (permissionDenied) {
        return (
            <div className="min-h-screen bg-[#F6F8FB] p-6">
                <div className="max-w-xl mx-auto bg-white border border-rose-200 rounded-2xl p-6 text-center space-y-2">
                    <ShieldAlert className="w-8 h-8 text-rose-600 mx-auto" />
                    <h2 className="text-base font-bold text-[#17212F]">Access Denied</h2>
                    <p className="text-xs text-[#5B6573]">
                        You do not have permission to view {screenMeta.title}.
                    </p>
                </div>
            </div>
        );
    }

    const permittedFilters = meta?.permittedFiltersByDashboard?.[dashboardKey]?.permitted || [];
    const kpis = data?.summary_kpis || {};
    const breakdowns = data?.breakdowns || {};
    const rows = data?.rows || [];

    return (
        <div className="min-h-screen bg-[#F6F8FB] p-4 sm:p-6 space-y-5">
            {/* Header */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white border border-[#E2E8F0] rounded-2xl p-4 sm:p-5">
                <div>
                    <div className="flex items-center gap-2 flex-wrap">
                        <h1 className="text-xl font-bold text-[#17212F]">{screenMeta.title}</h1>
                        {data?.effective_scope && (
                            <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-blue-50 text-[#2878C7] border border-blue-200">
                                Scope: {data.effective_scope.replace("_", " / ")}
                            </span>
                        )}
                    </div>
                    <p className="text-xs text-[#5B6573] mt-0.5">{screenMeta.subtitle}</p>
                    {data?.freshness && (
                        <p className="text-[11px] text-[#5B6573] mt-1">
                            Freshness: <span className="font-semibold">{data.freshness.mode}</span> • Data As Of:{" "}
                            <span className="font-semibold">{new Date(data.freshness.data_as_of).toLocaleString()}</span>
                        </p>
                    )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    <button
                        type="button"
                        onClick={() => setFormulasOpen(true)}
                        className="px-3 py-2 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-semibold text-[#17212F] flex items-center gap-1.5 cursor-pointer"
                    >
                        <Info className="w-3.5 h-3.5 text-[#2878C7]" />
                        Metric Formulas
                    </button>

                    {meta?.canManageSchedules && (
                        <button
                            type="button"
                            onClick={() => navigate("/reports/schedules")}
                            className="px-3 py-2 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-semibold text-[#17212F] flex items-center gap-1.5 cursor-pointer"
                        >
                            <CalendarClock className="w-3.5 h-3.5 text-[#2878C7]" />
                            Scheduled Reports &amp; Logs
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={loadDashboard}
                        disabled={loading}
                        className="px-3 py-2 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-semibold text-[#17212F] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                        Refresh
                    </button>

                    {["CSV", "XLSX", "PDF"].map((fmt) => (
                        <button
                            key={fmt}
                            type="button"
                            disabled={loading || !!exportingFormat}
                            onClick={() => handleExport(fmt)}
                            className="px-3 py-2 rounded-lg bg-[#17365D] hover:bg-[#102642] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                            <Download className="w-3.5 h-3.5" />
                            {exportingFormat === fmt ? "Exporting..." : fmt}
                        </button>
                    ))}
                </div>
            </div>

            {/* Unified Filter Bar */}
            <AnalyticsFilterBar
                dashboardKey={dashboardKey}
                filters={filters}
                onChange={setFilters}
                onReset={() => setFilters(EMPTY_FILTERS)}
                permittedFilters={permittedFilters}
                options={meta?.options || {}}
            />

            {error && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-xl p-4 text-xs font-semibold">
                    {error}
                </div>
            )}

            {loading ? (
                <div className="bg-white border border-[#E2E8F0] rounded-xl p-10 text-center text-xs text-[#5B6573]">
                    Computing {screenMeta.title} metrics...
                </div>
            ) : data ? (
                <div className="space-y-5">
                    {/* KPI Grid */}
                    <DomainKpiCards dashboard={dashboardKey} kpis={kpis} />

                    {/* Domain Breakdowns */}
                    <DomainBreakdowns dashboard={dashboardKey} breakdowns={breakdowns} baseCurrency={kpis.base_currency} />

                    {/* Domain Detail Table */}
                    <DomainDetailTable dashboard={dashboardKey} rows={rows} baseCurrency={kpis.base_currency} />
                </div>
            ) : null}

            <MetricDefinitionsModal
                open={formulasOpen}
                onClose={() => setFormulasOpen(false)}
                definitions={data?.metric_definitions || []}
                freshness={data?.freshness}
            />
        </div>
    );
}

function KpiCard({ label, value, sub }) {
    return (
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
            <div className="text-[11px] font-semibold text-[#5B6573]">{label}</div>
            <div className="text-xl font-bold text-[#17212F] mt-1">{value}</div>
            {sub && <div className="text-[11px] text-[#94A3B8] mt-1">{sub}</div>}
        </div>
    );
}

function DomainKpiCards({ dashboard, kpis }) {
    if (dashboard === "work") {
        return (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {kpis.projects_active !== null && <KpiCard label="Active Projects" value={kpis.projects_active} />}
                {kpis.tasks_completion_rate_pct !== null && (
                    <KpiCard label="Task Completion" value={`${kpis.tasks_completion_rate_pct}%`} sub={`${kpis.tasks_overdue ?? 0} overdue`} />
                )}
                {kpis.tickets_sla_compliance_pct !== null && (
                    <KpiCard label="Ticket SLA Compliance" value={`${kpis.tickets_sla_compliance_pct}%`} />
                )}
                {kpis.documents_pending_reviews !== null && (
                    <KpiCard label="Pending Document Reviews" value={kpis.documents_pending_reviews} />
                )}
                {kpis.time_approved_hours !== null && (
                    <KpiCard label="Approved Hours" value={`${kpis.time_approved_hours} h`} />
                )}
                {kpis.expenses_total_claimed !== null && (
                    <KpiCard label="Expenses Claimed" value={kpis.expenses_total_claimed} />
                )}
                {kpis.performance_cycle_completion_pct !== null && (
                    <KpiCard label="Performance Cycle Completion" value={`${kpis.performance_cycle_completion_pct}%`} />
                )}
            </div>
        );
    }

    if (dashboard === "projects") {
        return (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <KpiCard label="Total Projects" value={kpis.total_projects ?? 0} sub={`${kpis.active_projects ?? 0} active`} />
                <KpiCard label="Completed Projects" value={kpis.completed_projects ?? 0} />
                <KpiCard label="Total Milestones" value={kpis.total_milestones ?? 0} />
                <KpiCard label="Milestones Achieved" value={kpis.milestones_achieved ?? 0} />
                <KpiCard label="Milestones Pending" value={kpis.milestones_pending ?? 0} />
                <KpiCard label="Milestones Delayed" value={kpis.milestones_delayed ?? 0} />
            </div>
        );
    }

    if (dashboard === "tasks") {
        return (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <KpiCard label="Total Tasks" value={kpis.total_tasks ?? 0} />
                <KpiCard label="Task Completion Rate" value={`${kpis.task_completion_rate_pct ?? 0}%`} />
                <KpiCard label="Completed Tasks" value={kpis.completed_tasks ?? 0} />
                <KpiCard label="Open Tasks" value={kpis.open_tasks ?? 0} />
                <KpiCard label="Overdue Tasks" value={kpis.overdue_tasks ?? 0} />
            </div>
        );
    }

    if (dashboard === "tickets") {
        return (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <KpiCard label="Total Tickets" value={kpis.total_tickets ?? 0} sub={`${kpis.active_tickets ?? 0} active`} />
                <KpiCard label="Resolved / Closed" value={kpis.resolved_tickets ?? 0} />
                <KpiCard label="SLA Compliance" value={`${kpis.sla_compliance_pct ?? 100}%`} sub={`${kpis.sla_breached_count ?? 0} breached`} />
                <KpiCard label="Avg First Response" value={kpis.avg_first_response_mins !== null ? `${kpis.avg_first_response_mins} min` : "—"} />
                <KpiCard label="Avg Resolution" value={kpis.avg_resolution_mins !== null ? `${kpis.avg_resolution_mins} min` : "—"} />
            </div>
        );
    }

    if (dashboard === "documents") {
        return (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <KpiCard label="Documents" value={kpis.total_documents ?? 0} />
                <KpiCard label="Storage Used" value={formatBytes(kpis.total_storage_bytes)} sub={`Quota: ${formatBytes(kpis.total_quota_bytes)}`} />
                <KpiCard label="Access Events" value={kpis.total_access_events ?? 0} />
                <KpiCard label="Pending Reviews" value={kpis.pending_reviews_count ?? 0} />
            </div>
        );
    }

    if (dashboard === "time") {
        return (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <KpiCard label="Attendance Exceptions" value={kpis.attendance_exceptions_count ?? 0} sub={`${kpis.late_arrivals_count ?? 0} late`} />
                <KpiCard label="Submitted Hours" value={`${kpis.submitted_hours ?? 0} h`} />
                <KpiCard label="Approved Hours" value={`${kpis.approved_hours ?? 0} h`} />
                <KpiCard label="Draft Hours" value={`${kpis.draft_hours ?? 0} h`} />
                <KpiCard label="Project Allocated Hours" value={`${kpis.total_allocated_project_hours ?? 0} h`} />
            </div>
        );
    }

    if (dashboard === "expenses") {
        const c = kpis.base_currency || "INR";
        return (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <KpiCard label="Total Claimed" value={`${c} ${kpis.total_claimed ?? 0}`} sub={`${kpis.total_claims ?? 0} claim(s)`} />
                <KpiCard label="Approved" value={`${c} ${kpis.total_approved ?? 0}`} />
                <KpiCard label="Paid (Reimbursed)" value={`${c} ${kpis.total_paid ?? 0}`} />
                <KpiCard label="Rejected" value={`${c} ${kpis.total_rejected ?? 0}`} />
                <KpiCard label="Pending Approval" value={kpis.pending_approval_count ?? 0} />
                <KpiCard label="Avg Approval Aging" value={`${kpis.avg_approval_aging_days ?? 0} d`} />
            </div>
        );
    }

    if (dashboard === "performance") {
        return (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <KpiCard label="Total Reviews" value={kpis.total_reviews ?? 0} />
                <KpiCard label="Released Reviews" value={kpis.released_reviews ?? 0} />
                <KpiCard label="Cycle Completion" value={`${kpis.cycle_completion_pct ?? 0}%`} />
                <KpiCard label="Active Goals" value={kpis.total_goals ?? 0} sub={`${kpis.completed_goals ?? 0} completed`} />
                <KpiCard label="Avg Goal Progress" value={`${kpis.avg_goal_progress_pct ?? 0}%`} />
            </div>
        );
    }

    return null;
}

function ReportDataTable({ title, tableId, columns, rows, searchPlaceholder = "Search..." }) {
    const dtColumns = useMemo(() => columns, [columns]);
    return (
        <DataTable
            title={title}
            tableId={tableId}
            columns={dtColumns}
            data={rows || []}
            searchPlaceholder={searchPlaceholder}
        />
    );
}

function DomainBreakdowns({ dashboard, breakdowns, baseCurrency }) {
    if (dashboard === "projects") {
        return (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <ReportDataTable
                    title="Projects by Status"
                    tableId="report_projects_status"
                    columns={[
                        { key: "status", label: "Status" },
                        { key: "count", label: "Count" }
                    ]}
                    rows={breakdowns.byStatus || []}
                />
                <ReportDataTable
                    title="Milestones by Status"
                    tableId="report_projects_milestones"
                    columns={[
                        { key: "status", label: "Milestone Status" },
                        { key: "count", label: "Count" }
                    ]}
                    rows={breakdowns.milestonesByStatus || []}
                />
            </div>
        );
    }

    if (dashboard === "tasks") {
        return (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <ReportDataTable
                    title="Tasks by Status"
                    tableId="report_tasks_status"
                    columns={[
                        { key: "status", label: "Status" },
                        { key: "count", label: "Count" }
                    ]}
                    rows={breakdowns.byStatus || []}
                />
                <ReportDataTable
                    title="Assignee Workload"
                    tableId="report_tasks_workload"
                    columns={[
                        { key: "employee_name", label: "Employee" },
                        { key: "department_name", label: "Department", render: (r) => r.department_name || "—" },
                        { key: "active_tasks", label: "Active Tasks" },
                        { key: "total_estimated_hours", label: "Est. Hours" },
                        { key: "total_actual_hours", label: "Actual Hours" }
                    ]}
                    rows={breakdowns.workload || []}
                />
            </div>
        );
    }

    if (dashboard === "tickets") {
        return (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <ReportDataTable
                    title="Tickets by Status"
                    tableId="report_tickets_status"
                    columns={[
                        { key: "status", label: "Status" },
                        { key: "count", label: "Count" }
                    ]}
                    rows={breakdowns.byStatus || []}
                />
                <ReportDataTable
                    title="Tickets by Queue"
                    tableId="report_tickets_queue"
                    columns={[
                        { key: "queue_name", label: "Queue" },
                        { key: "total", label: "Total" },
                        { key: "resolved", label: "Resolved" },
                        { key: "breached", label: "Breached" }
                    ]}
                    rows={breakdowns.byQueue || []}
                />
            </div>
        );
    }

    if (dashboard === "documents") {
        return (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <ReportDataTable
                    title="Classification Inventory"
                    tableId="report_documents_classification"
                    columns={[
                        { key: "classification_key", label: "Classification" },
                        { key: "doc_count", label: "Documents" },
                        { key: "total_bytes", label: "Size", render: (r) => formatBytes(r.total_bytes) }
                    ]}
                    rows={breakdowns.byClassification || []}
                />
                <ReportDataTable
                    title="Access Events"
                    tableId="report_documents_access_events"
                    columns={[
                        { key: "action", label: "Action" },
                        { key: "outcome", label: "Outcome" },
                        { key: "event_count", label: "Count" }
                    ]}
                    rows={breakdowns.byAccessEvent || []}
                />
                <ReportDataTable
                    title="Storage by Space"
                    tableId="report_documents_spaces"
                    columns={[
                        { key: "space_name", label: "Space" },
                        { key: "doc_count", label: "Docs" },
                        { key: "used_bytes", label: "Used", render: (r) => formatBytes(r.used_bytes) },
                        { key: "quota_bytes", label: "Quota", render: (r) => formatBytes(r.quota_bytes) }
                    ]}
                    rows={breakdowns.bySpace || []}
                />
            </div>
        );
    }

    if (dashboard === "time") {
        return (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <ReportDataTable
                    title="Timesheet Hours by Status"
                    tableId="report_time_timesheets"
                    columns={[
                        { key: "status", label: "Status" },
                        { key: "timesheet_count", label: "Timesheets" },
                        { key: "total_hours", label: "Total Hours" },
                        { key: "billable_hours", label: "Billable Hours" }
                    ]}
                    rows={breakdowns.timesheetByStatus || []}
                />
                <ReportDataTable
                    title="Project Time Allocation"
                    tableId="report_time_project_alloc"
                    columns={[
                        { key: "project_name", label: "Project", render: (r) => `${r.project_code} — ${r.project_name}` },
                        { key: "total_hours", label: "Total Hours" },
                        { key: "billable_hours", label: "Billable" },
                        { key: "non_billable_hours", label: "Non-Billable" }
                    ]}
                    rows={breakdowns.projectTimeAllocation || []}
                />
            </div>
        );
    }

    if (dashboard === "expenses") {
        const c = baseCurrency || "INR";
        return (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <ReportDataTable
                    title="Approval Aging Buckets (Pending Claims)"
                    tableId="report_expenses_aging"
                    columns={[
                        { key: "bucket", label: "Age Bucket" },
                        { key: "count", label: "Pending Claims" }
                    ]}
                    rows={breakdowns.approvalAgingBuckets || []}
                />
                <ReportDataTable
                    title="Reimbursement Status"
                    tableId="report_expenses_reimbursement"
                    columns={[
                        { key: "reimbursement_status", label: "Reimbursement Status" },
                        { key: "claim_count", label: "Claims" },
                        { key: "total_amount", label: `Amount (${c})`, render: (r) => Number(r.total_amount || 0).toFixed(2) }
                    ]}
                    rows={breakdowns.byReimbursementStatus || []}
                />
            </div>
        );
    }

    if (dashboard === "performance") {
        return (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <ReportDataTable
                    title="Review Cycle Status"
                    tableId="report_performance_reviews"
                    columns={[
                        { key: "status", label: "Review Status", render: (r) => String(r.status || "").replace(/_/g, " ") },
                        { key: "count", label: "Count" }
                    ]}
                    rows={breakdowns.reviewsByStatus || []}
                />
                <ReportDataTable
                    title="Goal Progress by Status"
                    tableId="report_performance_goals"
                    columns={[
                        { key: "status", label: "Goal Status", render: (r) => String(r.status || "").replace(/_/g, " ") },
                        { key: "count", label: "Count" }
                    ]}
                    rows={breakdowns.goalsByStatus || []}
                />
            </div>
        );
    }

    return null;
}

function DomainDetailTable({ dashboard, rows }) {
    const columns = useMemo(() => {
        if (!rows || rows.length === 0) {
            return [{ key: "empty", label: "Details", sortable: false }];
        }
        return Object.keys(rows[0]).map((col) => ({
            key: col,
            label: col.replace(/_/g, " "),
            render: (row) => {
                const val = row[col];
                if (val === null || val === undefined) return "—";
                if (typeof val === "boolean") return val ? "Yes" : "No";
                if (col.endsWith("_at") || col.endsWith("_date")) return formatDateVal(val);
                if (typeof val === "object") return JSON.stringify(val);
                return String(val);
            }
        }));
    }, [rows]);

    return (
        <DataTable
            title={`${SCREEN_META[dashboard]?.title || dashboard} Records`}
            tableId={`report_${dashboard}_details`}
            columns={columns}
            data={rows || []}
            searchPlaceholder={`Search ${(SCREEN_META[dashboard]?.title || dashboard).toLowerCase()} records...`}
        />
    );
}
