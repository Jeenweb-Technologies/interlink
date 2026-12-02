import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
    ArrowLeft,
    BarChart3,
    Download,
    FileJson,
    HardDrive,
    History,
    Share2,
    Clock,
    CheckSquare,
    GitBranch,
    Tags,
    ShieldAlert,
    RotateCw
} from "lucide-react";
import { getDocumentReport } from "../../api/documentApi";
import { usePermission } from "../../context/PermissionContext";
import {
    ClassificationBadge,
    DocLoadingSkeleton,
    DocEmptyState,
    DocErrorState,
    DocPermissionDeniedState
} from "../../components/documents/docConstants";
import { formatBytes } from "../../components/documents/docTokens";

const REPORT_TABS = [
    { key: "storage", label: "Storage Consumption", Icon: HardDrive },
    { key: "access_history", label: "Access History", Icon: History },
    { key: "sharing", label: "External & Internal Sharing", Icon: Share2 },
    { key: "expiring", label: "Expiring & Archived", Icon: Clock },
    { key: "pending_approvals", label: "Pending Approvals", Icon: CheckSquare },
    { key: "version_activity", label: "Version Activity", Icon: GitBranch },
    { key: "classification_inventory", label: "Classification Inventory", Icon: Tags },
    { key: "security_incidents", label: "Security Incidents", Icon: ShieldAlert }
];

function formatCellValue(col, val) {
    if (val === null || val === undefined || val === "") return "—";
    if (col === "used_bytes" || col === "quota_bytes" || col === "size_bytes" || col === "total_bytes") {
        return formatBytes(Number(val));
    }
    if (col === "created_at" || col === "expires_at" || col === "revoked_at") {
        const dt = new Date(val);
        return Number.isNaN(dt.getTime()) ? String(val) : dt.toLocaleString();
    }
    if (col === "allow_download" || col === "require_otp_mfa" || col === "is_archived") {
        return Number(val) ? "Yes" : "No";
    }
    return String(val);
}

export default function DocumentReportsPage() {
    const navigate = useNavigate();
    const { hasPermission, isAdmin } = usePermission();
    const canReadReports = isAdmin || hasPermission("document_audit", "read");

    const [activeReport, setActiveReport] = useState("storage");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);
    const [rows, setRows] = useState([]);
    const [summary, setSummary] = useState({});

    const loadReport = useCallback(async () => {
        if (!canReadReports) {
            setPermissionDenied(true);
            setLoading(false);
            return;
        }
        setLoading(true);
        setError("");
        try {
            const res = await getDocumentReport(activeReport);
            setRows(res.data?.rows || []);
            setSummary(res.data?.summary || {});
            setPermissionDenied(false);
        } catch (err) {
            if (err?.response?.status === 403) {
                setPermissionDenied(true);
            } else {
                setError(err?.response?.data?.message || "Failed to generate report.");
            }
        } finally {
            setLoading(false);
        }
    }, [canReadReports, activeReport]);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadReport();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadReport]);

    const columns = useMemo(() => {
        if (!rows.length) return [];
        return Object.keys(rows[0]).filter((k) => k !== "sha256_hash");
    }, [rows]);

    const handleExportCsv = () => {
        if (!rows.length) {
            toast.error("No report rows to export.");
            return;
        }
        const escapeCell = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
        const csv = [
            columns.map(escapeCell).join(","),
            ...rows.map((r) => columns.map((c) => escapeCell(r[c])).join(","))
        ].join("\n");
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `edms-report-${activeReport}-${new Date().toISOString().slice(0, 10)}.csv`;
        link.click();
        URL.revokeObjectURL(url);
        toast.success("CSV report exported.");
    };

    const handleExportJson = () => {
        if (!rows.length) {
            toast.error("No report rows to export.");
            return;
        }
        const blob = new Blob([JSON.stringify({ reportType: activeReport, summary, rows }, null, 2)], {
            type: "application/json"
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `edms-report-${activeReport}-${new Date().toISOString().slice(0, 10)}.json`;
        link.click();
        URL.revokeObjectURL(url);
        toast.success("JSON report exported.");
    };

    if (permissionDenied) {
        return (
            <div className="min-h-screen bg-[#F6F8FB] p-6">
                <DocPermissionDeniedState
                    message="Enterprise Document Reports require the Document Audit, DLP & Reports permission."
                    onBack={() => navigate("/documents")}
                />
            </div>
        );
    }

    const activeTabMeta = REPORT_TABS.find((t) => t.key === activeReport) || REPORT_TABS[0];

    return (
        <div className="min-h-screen bg-[#F6F8FB] p-4 sm:p-6 space-y-5">
            {/* Header */}
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-white border border-[#E2E8F0] rounded-2xl p-5 shadow-xs">
                <div className="flex items-start gap-3">
                    <button
                        type="button"
                        onClick={() => navigate("/documents")}
                        className="p-2 rounded-xl border border-[#E2E8F0] text-[#5B6573] hover:text-[#17212F] hover:bg-slate-50 cursor-pointer"
                    >
                        <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#17365D] text-white tracking-wider">
                                EDMS REPORTS
                            </span>
                            <h1 className="text-lg sm:text-xl font-bold text-[#17212F]">Enterprise Document Reports</h1>
                        </div>
                        <p className="text-xs text-[#5B6573] mt-1">
                            Compliance, governance, storage consumption, and security incident analytics with CSV &amp; JSON export.
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => navigate("/documents/audit")}
                        className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#17212F] cursor-pointer"
                    >
                        Audit Center
                    </button>
                    <button
                        type="button"
                        onClick={() => navigate("/documents/security/dlp")}
                        className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#17212F] cursor-pointer"
                    >
                        DLP Alerts
                    </button>
                    <button
                        type="button"
                        onClick={handleExportCsv}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold cursor-pointer"
                    >
                        <Download className="w-3.5 h-3.5" />
                        CSV
                    </button>
                    <button
                        type="button"
                        onClick={handleExportJson}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-[#17212F] text-xs font-bold cursor-pointer"
                    >
                        <FileJson className="w-3.5 h-3.5 text-[#2878C7]" />
                        JSON
                    </button>
                </div>
            </div>

            {/* 8 Report Selector Tabs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                {REPORT_TABS.map(({ key, label, Icon }) => {
                    const active = key === activeReport;
                    return (
                        <button
                            key={key}
                            type="button"
                            onClick={() => setActiveReport(key)}
                            className={`flex flex-col items-start gap-1.5 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                                active
                                    ? "bg-[#17365D] text-white border-[#17365D] shadow-xs"
                                    : "bg-white text-[#17212F] border-[#E2E8F0] hover:border-[#2878C7]"
                            }`}
                        >
                            <Icon className={`w-4 h-4 ${active ? "text-blue-200" : "text-[#2878C7]"}`} />
                            <span className="text-[11px] font-bold leading-tight">{label}</span>
                        </button>
                    );
                })}
            </div>

            {/* Summary KPIs for Storage */}
            {activeReport === "storage" && Object.keys(summary).length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4">
                        <div className="text-[11px] font-bold text-[#5B6573] uppercase">Total Vault Used</div>
                        <div className="text-xl font-bold text-[#17365D] mt-1">{formatBytes(summary.total_used_bytes)}</div>
                    </div>
                    <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4">
                        <div className="text-[11px] font-bold text-[#5B6573] uppercase">Allocated Quota</div>
                        <div className="text-xl font-bold text-[#2878C7] mt-1">{formatBytes(summary.total_quota_bytes)}</div>
                    </div>
                    <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4">
                        <div className="text-[11px] font-bold text-[#5B6573] uppercase">Active Spaces</div>
                        <div className="text-xl font-bold text-[#17212F] mt-1">{summary.space_count || 0}</div>
                    </div>
                </div>
            )}

            {/* Report Table */}
            {loading ? (
                <DocLoadingSkeleton count={4} />
            ) : error ? (
                <DocErrorState message={error} onRetry={loadReport} />
            ) : rows.length === 0 ? (
                <DocEmptyState
                    icon={BarChart3}
                    title={`No records in ${activeTabMeta.label}`}
                    description="Records will populate automatically as matching document activity occurs in your organization."
                    actionLabel="Refresh Report"
                    onAction={loadReport}
                />
            ) : (
                <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden shadow-xs">
                    <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between">
                        <div className="text-xs font-bold text-[#17212F]">
                            {activeTabMeta.label} ({rows.length} rows)
                        </div>
                        <button
                            type="button"
                            onClick={loadReport}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#2878C7] hover:underline cursor-pointer"
                        >
                            <RotateCw className="w-3 h-3" />
                            Refresh
                        </button>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                            <thead>
                                <tr className="bg-[#F6F8FB] border-b border-[#E2E8F0] text-[11px] font-bold text-[#5B6573] uppercase">
                                    {columns.map((c) => (
                                        <th key={c} className="py-3 px-4 whitespace-nowrap">
                                            {c.replace(/_/g, " ")}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E2E8F0]">
                                {rows.map((row, idx) => (
                                    <tr key={row.id || idx} className="hover:bg-[#F6F8FB]/60">
                                        {columns.map((c) => (
                                            <td key={c} className="py-2.5 px-4 whitespace-nowrap text-[#17212F]">
                                                {c === "classification_key" ? (
                                                    <ClassificationBadge level={row[c]} />
                                                ) : (
                                                    formatCellValue(c, row[c])
                                                )}
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
}
