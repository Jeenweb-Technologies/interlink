import { useState, useEffect, useMemo, useCallback } from "react";
import toast from "react-hot-toast";
import { getAcknowledgementReport } from "../../api/announcementApi";

export default function AcknowledgementReportModal({ announcementId, onClose }) {
    const [loading, setLoading] = useState(true);
    const [reportData, setReportData] = useState(null);
    const [filterStatus, setFilterStatus] = useState("all"); // 'all', 'acknowledged', 'viewed', 'not_viewed'
    const [searchTerm, setSearchTerm] = useState("");

    const fetchReport = useCallback(async () => {
        setLoading(true);
        try {
            const res = await getAcknowledgementReport(announcementId);
            if (res.data.success) {
                setReportData(res.data.report);
            } else {
                toast.error("Failed to load report");
            }
        } catch (err) {
            console.error("fetchReport error:", err);
            toast.error(err.response?.data?.message || "Failed to load acknowledgement report");
        } finally {
            setLoading(false);
        }
    }, [announcementId]);

    useEffect(() => {
        if (announcementId) {
            const timer = setTimeout(() => {
                fetchReport();
            }, 0);
            return () => clearTimeout(timer);
        }
    }, [announcementId, fetchReport]);

    const announcement = reportData?.announcement;
    const summary = reportData?.summary || {
        total_audience: 0,
        total_viewed: 0,
        view_rate_percentage: 0,
        total_acknowledged: 0,
        acknowledgement_rate_percentage: 0,
        pending_acknowledgements: 0
    };
    const audience = useMemo(() => reportData?.audience || [], [reportData]);

    // Filtered Audience List
    const filteredAudience = useMemo(() => {
        return audience.filter(item => {
            // Status match
            if (filterStatus === "acknowledged" && item.status !== "acknowledged") return false;
            if (filterStatus === "viewed" && item.status !== "viewed") return false;
            if (filterStatus === "not_viewed" && item.status !== "not_viewed") return false;

            // Search match
            if (searchTerm.trim()) {
                const term = searchTerm.toLowerCase();
                const name = (item.name || "").toLowerCase();
                const email = (item.email || "").toLowerCase();
                const dept = (item.department_name || "").toLowerCase();
                return name.includes(term) || email.includes(term) || dept.includes(term);
            }

            return true;
        });
    }, [audience, filterStatus, searchTerm]);

    // CSV Export
    const handleExportCSV = () => {
        if (!audience.length) return;

        const escapeCsvCell = (val) => {
            const raw = val === null || val === undefined ? "" : String(val);
            const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
            return `"${safe.replace(/"/g, '""')}"`;
        };

        const headers = ["User ID", "Name", "Email", "Department", "Team", "Status", "First Viewed At", "View Count", "Acknowledged At", "Note"];
        const rows = audience.map(u => [
            u.user_id,
            escapeCsvCell(u.name || ""),
            escapeCsvCell(u.email || ""),
            escapeCsvCell(u.department_name || "Unassigned"),
            escapeCsvCell(u.team_name || "General"),
            escapeCsvCell(u.status || ""),
            escapeCsvCell(u.first_viewed_at ? new Date(u.first_viewed_at).toLocaleString() : "Never"),
            u.view_count || 0,
            escapeCsvCell(u.acknowledged_at ? new Date(u.acknowledged_at).toLocaleString() : "Pending"),
            escapeCsvCell(u.acknowledgement_note || "")
        ]);

        const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map(e => e.join(","))].join("\n");
        const encodedUri = encodeURI(csvContent);
        const link = document.createElement("a");
        link.setAttribute("href", encodedUri);
        link.setAttribute("download", `announcement_${announcementId}_acknowledgement_report.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        toast.success("Roster exported to CSV");
    };

    return (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                {/* Modal Header */}
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#0056cf] flex items-center justify-center text-lg">
                            <i className="fa-solid fa-chart-pie"></i>
                        </div>
                        <div>
                            <h3 className="text-base font-bold text-slate-800">
                                Acknowledgement & Delivery Report
                            </h3>
                            <p className="text-xs text-slate-500 truncate max-w-md">
                                {announcement?.title || "Announcement Details"}
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={fetchReport}
                            disabled={loading}
                            className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shadow-sm flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                            title="Refresh audit roster"
                        >
                            <i className={`fa-solid fa-arrows-rotate ${loading ? "animate-spin" : ""}`}></i>
                            <span>Refresh</span>
                        </button>
                        <button
                            type="button"
                            onClick={handleExportCSV}
                            disabled={loading || audience.length === 0}
                            className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shadow-sm flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                        >
                            <i className="fa-solid fa-file-csv text-emerald-600"></i>
                            Export CSV
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
                        >
                            <i className="fa-solid fa-xmark text-sm"></i>
                        </button>
                    </div>
                </div>

                {/* Modal Body */}
                <div className="p-6 overflow-y-auto flex-1 space-y-6">
                    {loading ? (
                        <div className="py-20 text-center space-y-3">
                            <div className="animate-spin w-8 h-8 border-3 border-[#0056cf] border-t-transparent rounded-full mx-auto"></div>
                            <p className="text-xs text-slate-500 font-medium">Compiling delivery and acknowledgement audit logs...</p>
                        </div>
                    ) : (
                        <>
                            {/* Summary Metrics Cards */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                                    <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                                        Target Audience
                                    </div>
                                    <div className="text-2xl font-bold text-slate-800">
                                        {summary.total_audience}
                                    </div>
                                    <div className="text-[11px] text-slate-400">Targeted users</div>
                                </div>

                                <div className="p-4 rounded-xl bg-blue-50/60 border border-blue-100 space-y-1">
                                    <div className="text-[11px] font-semibold text-blue-700 uppercase tracking-wider flex items-center justify-between">
                                        <span>Delivered & Viewed</span>
                                        <span className="text-xs">{summary.view_rate_percentage}%</span>
                                    </div>
                                    <div className="text-2xl font-bold text-blue-900">
                                        {summary.total_viewed}
                                    </div>
                                    <div className="w-full bg-blue-200/60 rounded-full h-1.5 mt-1 overflow-hidden">
                                        <div
                                            className="bg-blue-600 h-full rounded-full transition-all duration-500"
                                            style={{ width: `${summary.view_rate_percentage}%` }}
                                        ></div>
                                    </div>
                                </div>

                                <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-100 space-y-1">
                                    <div className="text-[11px] font-semibold text-emerald-700 uppercase tracking-wider flex items-center justify-between">
                                        <span>Acknowledged</span>
                                        <span className="text-xs">{summary.acknowledgement_rate_percentage}%</span>
                                    </div>
                                    <div className="text-2xl font-bold text-emerald-900">
                                        {summary.total_acknowledged}
                                    </div>
                                    <div className="w-full bg-emerald-200/60 rounded-full h-1.5 mt-1 overflow-hidden">
                                        <div
                                            className="bg-emerald-600 h-full rounded-full transition-all duration-500"
                                            style={{ width: `${summary.acknowledgement_rate_percentage}%` }}
                                        ></div>
                                    </div>
                                </div>

                                <div className="p-4 rounded-xl bg-amber-50/60 border border-amber-100 space-y-1">
                                    <div className="text-[11px] font-semibold text-amber-700 uppercase tracking-wider">
                                        Pending Action
                                    </div>
                                    <div className="text-2xl font-bold text-amber-900">
                                        {summary.pending_acknowledgements}
                                    </div>
                                    <div className="text-[11px] text-amber-600 font-medium">Awaiting acknowledgement</div>
                                </div>
                            </div>

                            {/* Search and Filter Row */}
                            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
                                <div className="flex items-center gap-1.5 overflow-x-auto w-full sm:w-auto pb-1 sm:pb-0">
                                    <button
                                        type="button"
                                        onClick={() => setFilterStatus("all")}
                                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                                            filterStatus === "all"
                                                ? "bg-slate-900 text-white shadow-sm"
                                                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                        }`}
                                    >
                                        All ({audience.length})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setFilterStatus("acknowledged")}
                                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                                            filterStatus === "acknowledged"
                                                ? "bg-emerald-600 text-white shadow-sm"
                                                : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                        }`}
                                    >
                                        Acknowledged ({summary.total_acknowledged})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setFilterStatus("viewed")}
                                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                                            filterStatus === "viewed"
                                                ? "bg-blue-600 text-white shadow-sm"
                                                : "bg-blue-50 text-blue-700 hover:bg-blue-100"
                                        }`}
                                    >
                                        Viewed Only ({summary.total_viewed - summary.total_acknowledged})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setFilterStatus("not_viewed")}
                                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                                            filterStatus === "not_viewed"
                                                ? "bg-amber-600 text-white shadow-sm"
                                                : "bg-amber-50 text-amber-700 hover:bg-amber-100"
                                        }`}
                                    >
                                        Not Viewed ({summary.total_audience - summary.total_viewed})
                                    </button>
                                </div>

                                <div className="relative w-full sm:w-64">
                                    <i className="fa-solid fa-magnifying-glass absolute left-3 top-2.5 text-slate-400 text-xs"></i>
                                    <input
                                        type="text"
                                        placeholder="Search by name, email..."
                                        value={searchTerm}
                                        onChange={(e) => setSearchTerm(e.target.value)}
                                        className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#0056cf]"
                                    />
                                </div>
                            </div>

                            {/* Audience Detailed Roster Table */}
                            <div className="border border-slate-200 rounded-xl overflow-hidden shadow-sm">
                                <div className="overflow-x-auto max-h-96">
                                    <table className="w-full text-left border-collapse text-xs">
                                        <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 z-10">
                                            <tr>
                                                <th className="py-2.5 px-4 font-semibold text-slate-600">Member</th>
                                                <th className="py-2.5 px-4 font-semibold text-slate-600">Department</th>
                                                <th className="py-2.5 px-4 font-semibold text-slate-600">Delivery & View</th>
                                                <th className="py-2.5 px-4 font-semibold text-slate-600">Acknowledgement</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {filteredAudience.length === 0 ? (
                                                <tr>
                                                    <td colSpan={4} className="py-8 text-center text-slate-400 font-medium">
                                                        No members match the selected filter.
                                                    </td>
                                                </tr>
                                            ) : (
                                                filteredAudience.map(u => (
                                                    <tr key={u.user_id} className="hover:bg-slate-50/80 transition-colors">
                                                        <td className="py-2.5 px-4">
                                                            <div className="flex items-center gap-2.5">
                                                                <div className="w-7 h-7 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center font-bold text-xs shrink-0">
                                                                    {(u.name || "U").charAt(0).toUpperCase()}
                                                                </div>
                                                                <div className="min-w-0">
                                                                    <div className="font-semibold text-slate-800 truncate">{u.name}</div>
                                                                    <div className="text-[11px] text-slate-400 truncate">{u.email}</div>
                                                                </div>
                                                            </div>
                                                        </td>

                                                        <td className="py-2.5 px-4 text-slate-600">
                                                            <div>{u.department_name || "—"}</div>
                                                            {u.designation && (
                                                                <div className="text-[10px] text-slate-400">{u.designation}</div>
                                                            )}
                                                        </td>

                                                        <td className="py-2.5 px-4">
                                                            {u.first_viewed_at ? (
                                                                <div className="space-y-0.5">
                                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                                                                        <i className="fa-solid fa-eye text-[9px]"></i> Viewed ({u.view_count || 1}x)
                                                                    </span>
                                                                    <div className="text-[10px] text-slate-400">
                                                                        {new Date(u.first_viewed_at).toLocaleString([], {
                                                                            month: "short",
                                                                            day: "numeric",
                                                                            hour: "2-digit",
                                                                            minute: "2-digit"
                                                                        })}
                                                                    </div>
                                                                </div>
                                                            ) : (
                                                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-500">
                                                                    Delivered / Unread
                                                                </span>
                                                            )}
                                                        </td>

                                                        <td className="py-2.5 px-4">
                                                            {u.acknowledged_at ? (
                                                                <div className="space-y-0.5">
                                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                                        <i className="fa-solid fa-check text-[9px]"></i> Acknowledged
                                                                    </span>
                                                                    <div className="text-[10px] text-slate-400">
                                                                        {new Date(u.acknowledged_at).toLocaleString([], {
                                                                            month: "short",
                                                                            day: "numeric",
                                                                            hour: "2-digit",
                                                                            minute: "2-digit"
                                                                        })}
                                                                    </div>
                                                                </div>
                                                            ) : (
                                                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-50 text-amber-700 border border-amber-200">
                                                                    Pending
                                                                </span>
                                                            )}
                                                        </td>
                                                    </tr>
                                                ))
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>

                            {/* Privacy Policy Disclaimer */}
                            <div className="flex items-center gap-2 text-[11px] text-slate-400 bg-slate-50 p-2.5 rounded-xl border border-slate-200/60">
                                <i className="fa-solid fa-shield-halved text-slate-500"></i>
                                <span>
                                    Delivery timestamps and read receipts are monitored strictly for company regulatory compliance and team coordination.
                                </span>
                            </div>
                        </>
                    )}
                </div>

                {/* Modal Footer */}
                <div className="px-6 py-3 border-t border-slate-100 bg-slate-50/50 flex justify-end">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 transition-colors cursor-pointer"
                    >
                        Close Report
                    </button>
                </div>
            </div>
        </div>
    );
}
