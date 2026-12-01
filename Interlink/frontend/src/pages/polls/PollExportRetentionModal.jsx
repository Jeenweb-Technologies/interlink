import React, { useState } from "react";
import toast from "react-hot-toast";
import { exportPollResults, purgeExpiredResponses } from "../../api/pollApi";

export default function PollExportRetentionModal({
    poll,
    onClose,
    onPurged
}) {
    const [purging, setPurging] = useState(false);
    const [exporting, setExporting] = useState(false);

    if (!poll) return null;

    const handleDownloadCSV = async () => {
        setExporting(true);
        try {
            const res = await exportPollResults(poll.id, "csv");
            const blob = new Blob([res.data], { type: "text/csv;charset=utf-8;" });
            const url = window.URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.setAttribute("download", `${poll.type}_${poll.id}_export.csv`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            toast.success("CSV export downloaded successfully!");
        } catch (err) {
            toast.error("Failed to export CSV");
        } finally {
            setExporting(false);
        }
    };

    const handleDownloadJSON = async () => {
        setExporting(true);
        try {
            const res = await exportPollResults(poll.id, "json");
            const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(res.data.export, null, 2));
            const link = document.createElement("a");
            link.href = dataStr;
            link.setAttribute("download", `${poll.type}_${poll.id}_export.json`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            toast.success("JSON data export downloaded successfully!");
        } catch (err) {
            toast.error("Failed to export JSON");
        } finally {
            setExporting(false);
        }
    };

    const handleExecutePurge = async () => {
        if (!window.confirm("Are you sure you want to purge responses older than the active retention window? This action is permanent and compliant with privacy policies.")) {
            return;
        }

        setPurging(true);
        try {
            const res = await purgeExpiredResponses(poll.id);
            if (res.data?.success) {
                toast.success(res.data.message || "Expired responses purged successfully.");
                if (onPurged) onPurged();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to purge responses");
        } finally {
            setPurging(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200">
            <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden">
                {/* Header */}
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-teal-100 text-teal-700 flex items-center justify-center text-lg">
                            <i className="fa-solid fa-file-export"></i>
                        </div>
                        <div>
                            <h2 className="text-base font-bold text-slate-900">
                                Export &amp; Retention Controls
                            </h2>
                            <p className="text-xs text-slate-500">
                                Download results and manage data lifecycle compliance
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 flex items-center justify-center transition-colors cursor-pointer"
                    >
                        <i className="fa-solid fa-xmark text-sm"></i>
                    </button>
                </div>

                {/* Body Content */}
                <div className="p-6 space-y-6">
                    {/* Item Summary */}
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
                        <div className="text-xs font-bold text-slate-900 truncate">{poll.title}</div>
                        <div className="flex items-center gap-2 text-[11px] text-slate-500">
                            <span className="capitalize">{poll.type}</span>
                            <span>•</span>
                            <span className="capitalize">{poll.response_mode} response mode</span>
                            <span>•</span>
                            <span>{poll.responses_count || 0} submissions</span>
                        </div>
                    </div>

                    {/* Export Actions */}
                    <div className="space-y-3">
                        <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                            Export Survey Data
                        </h3>

                        <div className="grid grid-cols-2 gap-3">
                            <button
                                type="button"
                                onClick={handleDownloadCSV}
                                disabled={exporting}
                                className="p-4 rounded-2xl border border-slate-200 hover:border-teal-400 bg-white hover:bg-teal-50/40 transition-all text-left group cursor-pointer shadow-xs"
                            >
                                <div className="w-8 h-8 rounded-xl bg-teal-100 text-teal-700 flex items-center justify-center text-sm mb-2 group-hover:scale-110 transition-transform">
                                    <i className="fa-solid fa-file-csv"></i>
                                </div>
                                <div className="text-xs font-bold text-slate-800">CSV Spreadsheet</div>
                                <div className="text-[10px] text-slate-400 mt-0.5">Compatible with Excel, Sheets &amp; BI</div>
                            </button>

                            <button
                                type="button"
                                onClick={handleDownloadJSON}
                                disabled={exporting}
                                className="p-4 rounded-2xl border border-slate-200 hover:border-purple-400 bg-white hover:bg-purple-50/40 transition-all text-left group cursor-pointer shadow-xs"
                            >
                                <div className="w-8 h-8 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center text-sm mb-2 group-hover:scale-110 transition-transform">
                                    <i className="fa-solid fa-code"></i>
                                </div>
                                <div className="text-xs font-bold text-slate-800">JSON Archive</div>
                                <div className="text-[10px] text-slate-400 mt-0.5">Structured machine-readable data</div>
                            </button>
                        </div>
                    </div>

                    {/* Data Retention & Purge Section */}
                    <div className="pt-2 border-t border-slate-100 space-y-3">
                        <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
                            <span>Retention &amp; Privacy Compliance</span>
                            <i className="fa-solid fa-shield-check text-emerald-600"></i>
                        </h3>

                        <div className="p-4 rounded-2xl bg-amber-50/60 border border-amber-200/80 space-y-2">
                            <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold text-amber-900">Active Retention Policy:</span>
                                <span className="font-bold text-amber-800 capitalize px-2 py-0.5 rounded-md bg-amber-100 border border-amber-200">
                                    {poll.retention_policy?.replace(/_/g, " ") || "Indefinite"}
                                </span>
                            </div>

                            <p className="text-[11px] text-amber-700 leading-relaxed">
                                {poll.retention_policy === "forever"
                                    ? "Responses are retained indefinitely unless manually deleted or purged by an administrator."
                                    : `Responses older than ${poll.retention_policy?.replace(/_/g, " ")} are eligible for automated or manual purge.`}
                            </p>

                            {poll.retention_policy !== "forever" && (
                                <div className="pt-2">
                                    <button
                                        type="button"
                                        onClick={handleExecutePurge}
                                        disabled={purging}
                                        className="w-full py-2 bg-amber-700 hover:bg-amber-800 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors cursor-pointer flex items-center justify-center gap-2"
                                    >
                                        <i className="fa-solid fa-trash-can text-[11px]"></i>
                                        <span>{purging ? "Purging..." : "Purge Expired Responses Now"}</span>
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Footer */}
                <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-end bg-slate-50/70">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                    >
                        Close
                    </button>
                </div>
            </div>
        </div>
    );
}
