import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
    ArrowLeft,
    Download,
    Filter,
    Info,
    RotateCw,
    Search,
    ShieldCheck,
    FileClock
} from "lucide-react";
import { getDocAuditLogs } from "../../api/documentApi";
import { usePermission } from "../../context/PermissionContext";
import {
    ClassificationBadge,
    DocLoadingSkeleton,
    DocEmptyState,
    DocErrorState,
    DocPermissionDeniedState
} from "../../components/documents/docConstants";

const ACTION_OPTIONS = [
    { value: "", label: "All Actions" },
    { value: "view_granted", label: "View Granted" },
    { value: "view_denied", label: "View Denied" },
    { value: "download_attempt", label: "Download Attempt" },
    { value: "download_completed", label: "Download Completed" },
    { value: "download_denied", label: "Download Denied" },
    { value: "share_created", label: "Share Created" },
    { value: "share_attempt", label: "Share Blocked / Denied" },
    { value: "share_revoked", label: "Share Revoked" },
    { value: "permission_changed", label: "Permission Changed" },
    { value: "permission_revoked", label: "Permission Revoked" },
    { value: "metadata_edited", label: "Metadata Edited" },
    { value: "version_uploaded", label: "Version Uploaded" },
    { value: "version_restored", label: "Version Restored" },
    { value: "deleted", label: "Moved to Trash" },
    { value: "restored", label: "Restored" },
    { value: "purged", label: "Permanently Purged" },
    { value: "approval_decision", label: "Approval Decision" },
    { value: "legal_hold_placed", label: "Legal Hold Placed" },
    { value: "legal_hold_released", label: "Legal Hold Released" },
    { value: "print_blocked", label: "Print Attempt Blocked" },
    { value: "copy_blocked", label: "Copy Attempt Blocked" },
    { value: "sessions_revoked_by_security", label: "Sessions Revoked (Security)" }
];

const OUTCOME_BADGE = {
    success: "bg-emerald-50 text-emerald-700 border-emerald-200",
    denied: "bg-amber-50 text-amber-800 border-amber-200",
    blocked: "bg-rose-50 text-rose-700 border-rose-200"
};

const TRUST_BADGE = {
    managed: "bg-emerald-50 text-emerald-700 border-emerald-200",
    registered: "bg-blue-50 text-[#2878C7] border-blue-200",
    unmanaged: "bg-amber-50 text-amber-800 border-amber-200",
    non_compliant: "bg-rose-50 text-rose-700 border-rose-200",
    compromised: "bg-rose-100 text-rose-800 border-rose-300",
    unknown: "bg-slate-100 text-slate-600 border-slate-200"
};

function parseMetadata(meta) {
    if (!meta) return "";
    try {
        const obj = typeof meta === "string" ? JSON.parse(meta) : meta;
        const entries = Object.entries(obj || {}).slice(0, 4);
        if (entries.length === 0) return "";
        return entries.map(([k, v]) => `${k}: ${String(v)}`).join(" | ");
    } catch {
        return "";
    }
}

export default function DocumentAuditCenterPage() {
    const navigate = useNavigate();
    const { hasPermission, isAdmin } = usePermission();
    const canAudit = isAdmin || hasPermission("document_audit", "read");

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [logs, setLogs] = useState([]);
    const [governanceNotice, setGovernanceNotice] = useState({
        retentionDays: 365,
        contentStored: false,
        monitoringDisclosure:
            "Audit events record actor, tenant, resource, action, timestamp, device trust, and outcome only. Document contents are never stored in audit records."
    });

    const [searchText, setSearchText] = useState("");
    const [actionFilter, setActionFilter] = useState("");
    const [outcomeFilter, setOutcomeFilter] = useState("");
    const [dateFrom, setDateFrom] = useState("");
    const [dateTo, setDateTo] = useState("");

    const hasActiveFilters = useMemo(
        () => Boolean(searchText.trim() || actionFilter || outcomeFilter || dateFrom || dateTo),
        [searchText, actionFilter, outcomeFilter, dateFrom, dateTo]
    );

    const loadAuditLogs = useCallback(async () => {
        if (!canAudit) {
            setPermissionDenied(true);
            setLoading(false);
            return;
        }
        setLoading(true);
        setError("");
        try {
            const params = {};
            if (actionFilter) params.action = actionFilter;
            if (outcomeFilter) params.outcome = outcomeFilter;
            if (searchText.trim()) params.q = searchText.trim();
            if (dateFrom) params.dateFrom = dateFrom;
            if (dateTo) params.dateTo = dateTo;

            const res = await getDocAuditLogs(params);
            setLogs(res.data?.logs || []);
            if (res.data?.governanceNotice) {
                setGovernanceNotice(res.data.governanceNotice);
            }
            setPermissionDenied(false);
        } catch (err) {
            if (err?.response?.status === 403) {
                setPermissionDenied(true);
            } else {
                setError(err?.response?.data?.message || "Failed to load enterprise document audit logs.");
            }
        } finally {
            setLoading(false);
        }
    }, [canAudit, actionFilter, outcomeFilter, searchText, dateFrom, dateTo]);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadAuditLogs();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadAuditLogs]);

    const handleResetFilters = () => {
        setSearchText("");
        setActionFilter("");
        setOutcomeFilter("");
        setDateFrom("");
        setDateTo("");
    };

    const handleExportCsv = () => {
        if (!logs.length) {
            toast.error("No audit records to export.");
            return;
        }
        const headers = [
            "Timestamp",
            "Actor",
            "Action",
            "Outcome",
            "Doc Code",
            "Document Title",
            "Classification",
            "Device Trust",
            "IP Address",
            "Context Summary"
        ];
        const escapeCell = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
        const rows = logs.map((l) => [
            l.created_at ? new Date(l.created_at).toISOString() : "",
            l.actor_name || "",
            l.action || "",
            l.outcome || "",
            l.doc_code || "",
            l.document_title || "",
            l.classification_key || "",
            l.device_trust_status || "",
            l.ip_address || "",
            parseMetadata(l.metadata_json)
        ]);
        const csv = [headers.map(escapeCell).join(","), ...rows.map((r) => r.map(escapeCell).join(","))].join("\n");
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `edms-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
        link.click();
        URL.revokeObjectURL(url);
        toast.success("Content-free audit ledger exported.");
    };

    if (permissionDenied) {
        return (
            <div className="min-h-screen bg-[#F6F8FB] p-6">
                <DocPermissionDeniedState
                    message="Audit Center access requires the Document Audit, DLP & Reports permission."
                    onBack={() => navigate("/documents")}
                />
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-[#F6F8FB] p-4 sm:p-6 space-y-5">
            {/* Header */}
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-white border border-[#E2E8F0] rounded-2xl p-5 shadow-xs">
                <div className="flex items-start gap-3">
                    <button
                        type="button"
                        onClick={() => navigate("/documents")}
                        className="p-2 rounded-xl border border-[#E2E8F0] text-[#5B6573] hover:text-[#17212F] hover:bg-slate-50 cursor-pointer"
                        title="Back to Document Center"
                    >
                        <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#17365D] text-white tracking-wider">
                                DOC-13
                            </span>
                            <h1 className="text-lg sm:text-xl font-bold text-[#17212F]">Enterprise Audit Center</h1>
                        </div>
                        <p className="text-xs text-[#5B6573] mt-1">
                            Immutable, content-free activity ledger covering document views, downloads, shares, permissions, versions, and security denials.
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => navigate("/documents/security/dlp")}
                        className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#17212F] cursor-pointer"
                    >
                        DLP &amp; Security Alerts
                    </button>
                    <button
                        type="button"
                        onClick={() => navigate("/documents/reports")}
                        className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#17212F] cursor-pointer"
                    >
                        Enterprise Reports
                    </button>
                    <button
                        type="button"
                        onClick={handleExportCsv}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold cursor-pointer"
                    >
                        <Download className="w-3.5 h-3.5" />
                        Export CSV
                    </button>
                </div>
            </div>

            {/* Transparent Governance Notice & Retention Banner */}
            <div className="bg-blue-50/70 border border-blue-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-white border border-blue-200 text-[#2878C7] shrink-0">
                        <Info className="w-4 h-4" />
                    </div>
                    <div>
                        <p className="text-xs font-bold text-[#17365D]">Transparent Monitoring &amp; Content-Free Privacy Notice</p>
                        <p className="text-xs text-[#17212F]/80 mt-0.5">{governanceNotice.monitoringDisclosure}</p>
                    </div>
                </div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-blue-200 text-xs font-bold text-[#17365D] shrink-0">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    Retention: {governanceNotice.retentionDays || 365} Days
                </div>
            </div>

            {/* Filters */}
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                    <div className="relative flex-1 min-w-[220px]">
                        <Search className="w-4 h-4 text-[#5B6573] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                            placeholder="Search actor, doc code, action, or IP..."
                            className="w-full pl-9 pr-3 py-2 text-xs border border-[#E2E8F0] rounded-xl focus:outline-none focus:border-[#2878C7]"
                        />
                    </div>
                    <select
                        value={actionFilter}
                        onChange={(e) => setActionFilter(e.target.value)}
                        className="px-3 py-2 text-xs border border-[#E2E8F0] rounded-xl bg-white text-[#17212F]"
                    >
                        {ACTION_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                                {opt.label}
                            </option>
                        ))}
                    </select>
                    <select
                        value={outcomeFilter}
                        onChange={(e) => setOutcomeFilter(e.target.value)}
                        className="px-3 py-2 text-xs border border-[#E2E8F0] rounded-xl bg-white text-[#17212F]"
                    >
                        <option value="">All Outcomes</option>
                        <option value="success">Success</option>
                        <option value="denied">Denied</option>
                        <option value="blocked">Blocked (DLP/Policy)</option>
                    </select>
                    <input
                        type="date"
                        value={dateFrom}
                        onChange={(e) => setDateFrom(e.target.value)}
                        className="px-3 py-2 text-xs border border-[#E2E8F0] rounded-xl bg-white text-[#17212F]"
                        title="From Date"
                    />
                    <input
                        type="date"
                        value={dateTo}
                        onChange={(e) => setDateTo(e.target.value)}
                        className="px-3 py-2 text-xs border border-[#E2E8F0] rounded-xl bg-white text-[#17212F]"
                        title="To Date"
                    />
                    <button
                        type="button"
                        onClick={loadAuditLogs}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E2E8F0] hover:bg-slate-50 text-xs font-semibold text-[#17212F] cursor-pointer"
                    >
                        <RotateCw className="w-3.5 h-3.5" />
                        Refresh
                    </button>
                    {hasActiveFilters && (
                        <button
                            type="button"
                            onClick={handleResetFilters}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold text-[#2878C7] hover:bg-blue-50 cursor-pointer"
                        >
                            <Filter className="w-3.5 h-3.5" />
                            Reset
                        </button>
                    )}
                </div>
            </div>

            {/* Body States */}
            {loading ? (
                <DocLoadingSkeleton count={6} />
            ) : error ? (
                <DocErrorState message={error} onRetry={loadAuditLogs} />
            ) : logs.length === 0 ? (
                <DocEmptyState
                    icon={FileClock}
                    title={hasActiveFilters ? "No matching audit events" : "No document audit events recorded yet"}
                    description={
                        hasActiveFilters
                            ? "Try widening your date range or clearing action and outcome filters."
                            : "Once users view, download, share, edit, or govern documents, immutable audit events will appear here."
                    }
                    actionLabel={hasActiveFilters ? "Clear Filters" : undefined}
                    onAction={hasActiveFilters ? handleResetFilters : undefined}
                />
            ) : (
                <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden shadow-xs">
                    <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between text-xs text-[#5B6573]">
                        <span>Showing {logs.length} audit events (newest first, up to 300 per query)</span>
                        <span className="font-semibold text-[#17365D]">Append-Only Content-Free Ledger</span>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="bg-[#F6F8FB] border-b border-[#E2E8F0] text-[11px] font-bold text-[#5B6573] uppercase tracking-wider">
                                    <th className="py-3 px-4">Timestamp</th>
                                    <th className="py-3 px-4">Actor</th>
                                    <th className="py-3 px-4">Action &amp; Outcome</th>
                                    <th className="py-3 px-4">Document</th>
                                    <th className="py-3 px-4">Device Trust</th>
                                    <th className="py-3 px-4">Network / Context</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E2E8F0] text-xs">
                                {logs.map((row) => {
                                    const outcomeCls = OUTCOME_BADGE[row.outcome] || "bg-slate-100 text-slate-700 border-slate-200";
                                    const trustCls = TRUST_BADGE[row.device_trust_status] || TRUST_BADGE.unknown;
                                    const contextSummary = parseMetadata(row.metadata_json);
                                    return (
                                        <tr key={row.id} className="hover:bg-[#F6F8FB]/60 transition-colors">
                                            <td className="py-3 px-4 whitespace-nowrap text-[#5B6573]">
                                                {row.created_at ? new Date(row.created_at).toLocaleString() : "—"}
                                            </td>
                                            <td className="py-3 px-4">
                                                <div className="font-semibold text-[#17212F]">{row.actor_name || "System"}</div>
                                                <div className="text-[11px] text-[#5B6573]">User #{row.actor_user_id}</div>
                                            </td>
                                            <td className="py-3 px-4">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="font-semibold text-[#17365D] font-mono text-[11px]">
                                                        {row.action}
                                                    </span>
                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase ${outcomeCls}`}>
                                                        {row.outcome}
                                                    </span>
                                                </div>
                                            </td>
                                            <td className="py-3 px-4">
                                                {row.document_id ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => navigate(`/documents/${row.document_id}`)}
                                                        className="text-left group cursor-pointer"
                                                    >
                                                        <div className="font-semibold text-[#2878C7] group-hover:underline">
                                                            {row.document_title || row.doc_code || `Doc #${row.document_id}`}
                                                        </div>
                                                        <div className="flex items-center gap-1.5 mt-0.5">
                                                            {row.doc_code && (
                                                                <span className="text-[10px] font-mono text-[#5B6573]">{row.doc_code}</span>
                                                            )}
                                                            {row.classification_key && (
                                                                <ClassificationBadge level={row.classification_key} />
                                                            )}
                                                        </div>
                                                    </button>
                                                ) : (
                                                    <span className="text-[#5B6573]">Workspace / Security</span>
                                                )}
                                            </td>
                                            <td className="py-3 px-4">
                                                <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase ${trustCls}`}>
                                                    {row.device_trust_status || "unknown"}
                                                </span>
                                            </td>
                                            <td className="py-3 px-4 max-w-xs">
                                                <div className="text-[11px] text-[#17212F] font-mono">{row.ip_address || "Internal"}</div>
                                                {contextSummary && (
                                                    <div className="text-[11px] text-[#5B6573] truncate" title={contextSummary}>
                                                        {contextSummary}
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
}
