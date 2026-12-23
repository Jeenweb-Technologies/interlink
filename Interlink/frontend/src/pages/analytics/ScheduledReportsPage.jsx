import { useEffect, useState, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { ArrowLeft, Plus, Trash2, Power, History } from "lucide-react";
import DataTable from "../../components/DataTable";
import { ThemedButton } from "../../components/ui/ThemedControls";
import { usePermission } from "../../context/PermissionContext";
import {
    getAnalyticsMeta,
    getApprovedRecipients,
    listScheduledReports,
    createScheduledReport,
    updateScheduledReport,
    deleteScheduledReport,
    listScheduleRuns,
    getAnalyticsExportLogs
} from "../../api/analyticsApi";

const formatUtcTimestamp = (val) => {
    if (!val) return "—";
    const str = typeof val === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(val.trim())
        ? `${val.trim().replace(" ", "T")}Z`
        : val;
    const dt = new Date(str);
    return Number.isNaN(dt.getTime()) ? String(val) : `${dt.toLocaleString("en-GB", { timeZone: "UTC" })} UTC`;
};

const ALL_DASHBOARD_KEYS = ["work", "projects", "tasks", "tickets", "documents", "time", "expenses", "performance"];

export default function ScheduledReportsPage() {
    const navigate = useNavigate();
    const { isAdmin, hasPermission } = usePermission();
    const canReadAnalytics = isAdmin || hasPermission("analytics_reports", "read");

    const [loading, setLoading] = useState(true);
    const [meta, setMeta] = useState(null);
    const [schedules, setSchedules] = useState([]);
    const [exportLogs, setExportLogs] = useState([]);
    const [approvedRecipients, setApprovedRecipients] = useState([]);

    const [selectedRuns, setSelectedRuns] = useState(null);
    const [runsScheduleName, setRunsScheduleName] = useState("");
    const [activeView, setActiveView] = useState("schedules");

    const [formOpen, setFormOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState({
        name: "",
        dashboard_key: "work",
        export_format: "PDF",
        frequency: "WEEKLY",
        day_of_week: 1,
        day_of_month: 1,
        run_time_utc: "08:00",
        recipient_user_ids: []
    });

    const loadAll = useCallback(async () => {
        setLoading(true);
        try {
            const [mRes, sRes, lRes] = await Promise.all([
                canReadAnalytics ? getAnalyticsMeta().catch((err) => (err.response?.status === 403 ? null : Promise.reject(err))) : Promise.resolve(null),
                listScheduledReports(),
                canReadAnalytics ? getAnalyticsExportLogs().catch((err) => (err.response?.status === 403 ? null : Promise.reject(err))) : Promise.resolve(null)
            ]);
            if (mRes?.data?.success) setMeta(mRes.data.data);
            if (sRes.data?.success) setSchedules(sRes.data.data || []);
            if (lRes?.data?.success) setExportLogs(lRes.data.data || []);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to load scheduled reports.");
        } finally {
            setLoading(false);
        }
    }, [canReadAnalytics]);

    useEffect(() => {
        const timer = setTimeout(() => { loadAll(); }, 0);
        return () => clearTimeout(timer);
    }, [loadAll]);

    useEffect(() => {
        if (!formOpen) return;
        getApprovedRecipients(form.dashboard_key)
            .then((res) => {
                if (res.data?.success) {
                    setApprovedRecipients(res.data.data || []);
                }
            })
            .catch(() => setApprovedRecipients([]));
    }, [formOpen, form.dashboard_key]);

    const toggleRecipient = (userId) => {
        setForm((prev) => {
            const exists = prev.recipient_user_ids.includes(userId);
            return {
                ...prev,
                recipient_user_ids: exists
                    ? prev.recipient_user_ids.filter((id) => id !== userId)
                    : [...prev.recipient_user_ids, userId]
            };
        });
    };

    const handleCreate = async (e) => {
        e.preventDefault();
        if (!form.name.trim()) return toast.error("Schedule name is required.");
        if (form.recipient_user_ids.length === 0) return toast.error("Select at least one approved recipient.");

        setSaving(true);
        try {
            await createScheduledReport(form);
            toast.success("Scheduled report created.");
            setFormOpen(false);
            setForm({
                name: "",
                dashboard_key: "work",
                export_format: "PDF",
                frequency: "WEEKLY",
                day_of_week: 1,
                day_of_month: 1,
                run_time_utc: "08:00",
                recipient_user_ids: []
            });
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create schedule.");
        } finally {
            setSaving(false);
        }
    };

    const handleToggleActive = useCallback(async (sched) => {
        try {
            await updateScheduledReport(sched.id, { is_active: !sched.is_active });
            toast.success(sched.is_active ? "Schedule paused." : "Schedule activated.");
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update schedule.");
        }
    }, [loadAll]);

    const handleDelete = useCallback(async (sched) => {
        try {
            await deleteScheduledReport(sched.id);
            toast.success("Schedule deleted.");
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to delete schedule.");
        }
    }, [loadAll]);

    const handleViewRuns = useCallback(async (sched) => {
        try {
            const res = await listScheduleRuns(sched.id);
            setSelectedRuns(res.data?.data || []);
            setRunsScheduleName(sched.name);
            setActiveView("runs");
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to load run history.");
        }
    }, []);

    const canWrite = Boolean(isAdmin || meta?.schedulePermissions?.write || hasPermission("scheduled_reports", "write"));
    const canUpdate = Boolean(isAdmin || meta?.schedulePermissions?.update || hasPermission("scheduled_reports", "update"));
    const canDelete = Boolean(isAdmin || meta?.schedulePermissions?.delete || hasPermission("scheduled_reports", "delete"));
    const permittedDashboards = meta?.permittedDashboards?.length ? meta.permittedDashboards : ALL_DASHBOARD_KEYS;

    const scheduleColumns = useMemo(() => [
        { key: "name", label: "Name", render: (s) => <span className="font-semibold text-[#17212F]">{s.name}</span> },
        { key: "dashboard_key", label: "Dashboard", render: (s) => <span className="uppercase">{s.dashboard_key}</span> },
        { key: "export_format", label: "Format" },
        { key: "frequency", label: "Frequency" },
        { key: "recipients", label: "Recipients", sortable: false, render: (s) => (s.recipients || []).map((r) => r.name).join(", ") || "—" },
        { key: "next_run_at", label: "Next Run (UTC)", render: (s) => formatUtcTimestamp(s.next_run_at) },
        {
            key: "is_active",
            label: "Last Status",
            render: (s) => (
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    s.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
                }`}>
                    {s.is_active ? (s.last_run_status || "ACTIVE") : "PAUSED"}
                </span>
            )
        },
        {
            key: "actions",
            label: "Actions",
            sortable: false,
            render: (s) => (
                <div className="flex items-center gap-1.5 whitespace-nowrap">
                    <button
                        type="button"
                        onClick={() => handleViewRuns(s)}
                        className="p-1.5 rounded border border-[#E2E8F0] text-[#5B6573] hover:text-[#17212F] cursor-pointer"
                        title="Run History"
                    >
                        <History className="w-3.5 h-3.5" />
                    </button>
                    {canUpdate && (
                        <button
                            type="button"
                            onClick={() => handleToggleActive(s)}
                            className="p-1.5 rounded border border-[#E2E8F0] text-[#5B6573] hover:text-[var(--org-rail-accent)] cursor-pointer"
                            title={s.is_active ? "Pause" : "Activate"}
                        >
                            <Power className="w-3.5 h-3.5" />
                        </button>
                    )}
                    {canDelete && (
                        <button
                            type="button"
                            onClick={() => handleDelete(s)}
                            className="p-1.5 rounded border border-[#E2E8F0] text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Delete"
                        >
                            <Trash2 className="w-3.5 h-3.5" />
                        </button>
                    )}
                </div>
            )
        }
    ], [canUpdate, canDelete, handleToggleActive, handleDelete, handleViewRuns]);

    const runColumns = useMemo(() => [
        { key: "started_at", label: "Started", render: (r) => new Date(r.started_at).toLocaleString() },
        { key: "status", label: "Status", render: (r) => <span className="font-semibold">{r.status}</span> },
        { key: "delivered_count", label: "Delivered", render: (r) => `${r.delivered_count} / ${r.recipient_count}` },
        { key: "error_message", label: "Notes", render: (r) => r.error_message || "—" }
    ], []);

    const exportLogColumns = useMemo(() => [
        { key: "created_at", label: "Timestamp", render: (log) => new Date(log.created_at).toLocaleString() },
        { key: "username", label: "User", render: (log) => <span className="font-semibold">{log.username || `User #${log.user_id}`}</span> },
        { key: "dashboard_key", label: "Dashboard", render: (log) => <span className="uppercase">{log.dashboard_key}</span> },
        { key: "export_format", label: "Format" },
        { key: "row_count", label: "Rows" },
        {
            key: "status",
            label: "Status",
            render: (log) => (
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    log.status === "SUCCESS" ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                }`}>
                    {log.status}
                </span>
            )
        }
    ], []);

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={() => navigate("/reports/work")}
                        className="w-9 h-9 rounded-lg border border-[#E2E8F0] hover:bg-slate-50 flex items-center justify-center text-[#5B6573] cursor-pointer"
                    >
                        <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div>
                        <h1 className="text-xl font-bold text-[#17212F]">Scheduled Reports &amp; Audit Logs</h1>
                        <p className="text-xs text-[#5B6573]">
                            Deliver scheduled CSV, XLSX, or PDF reports strictly to approved internal recipients.
                        </p>
                    </div>
                </div>

                {canWrite && (
                    <ThemedButton
                        type="button"
                        onClick={() => setFormOpen(!formOpen)}
                        variant="primary"
                        size="sm"
                        className="rounded-lg self-start"
                    >
                        <Plus className="w-4 h-4" />
                        <span>New Scheduled Report</span>
                    </ThemedButton>
                )}
            </div>

            {formOpen && (
                <form onSubmit={handleCreate} className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4">
                    <h2 className="text-sm font-bold text-[#17212F]">Create Scheduled Report</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                        <div>
                            <label className="block font-semibold text-[#5B6573] mb-1">Report Name</label>
                            <input
                                type="text"
                                value={form.name}
                                onChange={(e) => setForm({ ...form, name: e.target.value })}
                                placeholder="Weekly Ticket SLA Digest"
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg"
                            />
                        </div>
                        <div>
                            <label className="block font-semibold text-[#5B6573] mb-1">Dashboard</label>
                            <select
                                value={form.dashboard_key}
                                onChange={(e) => setForm({ ...form, dashboard_key: e.target.value, recipient_user_ids: [] })}
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg bg-white"
                            >
                                {permittedDashboards.map((d) => (
                                    <option key={d} value={d}>{d.toUpperCase()}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block font-semibold text-[#5B6573] mb-1">Format</label>
                            <select
                                value={form.export_format}
                                onChange={(e) => setForm({ ...form, export_format: e.target.value })}
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg bg-white"
                            >
                                <option value="PDF">PDF</option>
                                <option value="XLSX">XLSX</option>
                                <option value="CSV">CSV</option>
                            </select>
                        </div>
                        <div>
                            <label className="block font-semibold text-[#5B6573] mb-1">Frequency</label>
                            <select
                                value={form.frequency}
                                onChange={(e) => setForm({ ...form, frequency: e.target.value })}
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg bg-white"
                            >
                                <option value="DAILY">Daily</option>
                                <option value="WEEKLY">Weekly</option>
                                <option value="MONTHLY">Monthly</option>
                            </select>
                        </div>
                        {form.frequency === "WEEKLY" && (
                            <div>
                                <label className="block font-semibold text-[#5B6573] mb-1">Day of Week</label>
                                <select
                                    value={form.day_of_week}
                                    onChange={(e) => setForm({ ...form, day_of_week: Number(e.target.value) })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg bg-white"
                                >
                                    {["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, idx) => (
                                        <option key={d} value={idx}>{d}</option>
                                    ))}
                                </select>
                            </div>
                        )}
                        {form.frequency === "MONTHLY" && (
                            <div>
                                <label className="block font-semibold text-[#5B6573] mb-1">Day of Month (1-28)</label>
                                <input
                                    type="number"
                                    min={1}
                                    max={28}
                                    value={form.day_of_month}
                                    onChange={(e) => setForm({ ...form, day_of_month: Number(e.target.value) })}
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg"
                                />
                            </div>
                        )}
                        <div>
                            <label className="block font-semibold text-[#5B6573] mb-1">Run Time (UTC)</label>
                            <input
                                type="time"
                                value={form.run_time_utc}
                                onChange={(e) => setForm({ ...form, run_time_utc: e.target.value })}
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-[#5B6573] mb-1.5">
                            Approved Internal Recipients (Permitted for {form.dashboard_key.toUpperCase()})
                        </label>
                        <div className="max-h-44 overflow-y-auto border border-[#E2E8F0] rounded-xl p-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            {approvedRecipients.length === 0 ? (
                                <span className="text-xs text-[#94A3B8] p-2">No approved recipients found.</span>
                            ) : (
                                approvedRecipients.map((u) => {
                                    const checked = form.recipient_user_ids.includes(u.id);
                                    return (
                                        <label
                                            key={u.id}
                                            className={`flex items-center gap-2 p-2 rounded-lg border text-xs cursor-pointer ${
                                                checked ? "bg-[var(--org-rail-accent-soft)] border-[var(--org-rail-accent-border)]" : "border-[#E2E8F0]"
                                            }`}
                                        >
                                            <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={() => toggleRecipient(u.id)}
                                                style={{ accentColor: "var(--org-rail-accent)" }}
                                            />
                                            <div className="min-w-0">
                                                <div className="font-semibold text-[#17212F] truncate">{u.name}</div>
                                                <div className="text-[11px] text-[#5B6573] truncate">{u.email}</div>
                                            </div>
                                        </label>
                                    );
                                })
                            )}
                        </div>
                    </div>

                    <div className="flex justify-end gap-2">
                        <button
                            type="button"
                            onClick={() => setFormOpen(false)}
                            className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#5B6573] cursor-pointer"
                        >
                            Cancel
                        </button>
                        <ThemedButton
                            type="submit"
                            disabled={saving}
                            loading={saving}
                            variant="primary"
                            size="sm"
                            className="rounded-lg"
                        >
                            {saving ? "Saving..." : "Save Schedule"}
                        </ThemedButton>
                    </div>
                </form>
            )}

            {/* Single DataTable with View Switcher */}
            {(() => {
                const viewConfig = activeView === "runs" && selectedRuns
                    ? {
                        key: "runs",
                        title: `Run History — ${runsScheduleName}`,
                        tableId: "scheduled_report_runs_table",
                        columns: runColumns,
                        data: selectedRuns,
                        placeholder: "Search run history..."
                    }
                    : activeView === "export_logs"
                        ? {
                            key: "export_logs",
                            title: "Export Audit Log",
                            tableId: "report_export_logs_table",
                            columns: exportLogColumns,
                            data: exportLogs,
                            placeholder: "Search export audit logs..."
                        }
                        : {
                            key: "schedules",
                            title: "Configured Schedules",
                            tableId: "scheduled_reports_table",
                            columns: scheduleColumns,
                            data: schedules,
                            placeholder: "Search scheduled reports..."
                        };

                return (
                    <DataTable
                        key={viewConfig.key}
                        title={viewConfig.title}
                        tableId={viewConfig.tableId}
                        columns={viewConfig.columns}
                        data={viewConfig.data}
                        loading={loading}
                        searchPlaceholder={viewConfig.placeholder}
                        toggleActions={
                            <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-lg">
                                <button
                                    type="button"
                                    onClick={() => setActiveView("schedules")}
                                    className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                                        activeView === "schedules" ? "text-white" : "text-slate-600 hover:text-slate-900"
                                    }`}
                                    style={activeView === "schedules" ? { backgroundColor: "var(--org-rail-accent)" } : undefined}
                                >
                                    Schedules ({schedules.length})
                                </button>
                                {canReadAnalytics && (
                                    <button
                                        type="button"
                                        onClick={() => setActiveView("export_logs")}
                                        className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                                            activeView === "export_logs" ? "text-white" : "text-slate-600 hover:text-slate-900"
                                        }`}
                                        style={activeView === "export_logs" ? { backgroundColor: "var(--org-rail-accent)" } : undefined}
                                    >
                                        Export Audit Log ({exportLogs.length})
                                    </button>
                                )}
                                {selectedRuns && (
                                    <button
                                        type="button"
                                        onClick={() => setActiveView("runs")}
                                        className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                                            activeView === "runs" ? "text-white" : "text-slate-600 hover:text-slate-900"
                                        }`}
                                        style={activeView === "runs" ? { backgroundColor: "var(--org-rail-accent)" } : undefined}
                                    >
                                        Run History ({selectedRuns.length})
                                    </button>
                                )}
                            </div>
                        }
                    />
                );
            })()}
        </div>
    );
}
