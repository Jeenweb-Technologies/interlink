import React, { useState, useEffect } from "react";
import toast from "react-hot-toast";
import { getPollResults, exportPollResults } from "../../api/pollApi";

export default function PollResultsModal({
    pollId,
    onClose,
    onOpenExport
}) {
    const [loading, setLoading] = useState(true);
    const [resultsData, setResultsData] = useState(null);
    const [activeTab, setActiveTab] = useState("charts"); // charts | individual
    const [expandedResponseId, setExpandedResponseId] = useState(null);
    const [textSearch, setTextSearch] = useState("");

    const loadResults = () => {
        if (!pollId) return;
        setLoading(true);
        getPollResults(pollId)
            .then(res => {
                if (res.data?.success && res.data.results) {
                    setResultsData(res.data.results);
                }
            })
            .catch(err => {
                toast.error(err.response?.data?.message || "Failed to load results");
                onClose();
            })
            .finally(() => setLoading(false));
    };

    useEffect(() => {
        loadResults();
    }, [pollId]);

    const handleDownloadCSV = async () => {
        try {
            const res = await exportPollResults(pollId, "csv");
            const blob = new Blob([res.data], { type: "text/csv;charset=utf-8;" });
            const url = window.URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.setAttribute("download", `poll_${pollId}_results.csv`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            toast.success("CSV export downloaded successfully!");
        } catch (err) {
            toast.error("Failed to export CSV");
        }
    };

    if (!pollId) return null;

    const poll = resultsData?.poll;
    const questions = resultsData?.questions || [];
    const individual = resultsData?.individual_responses || [];
    const totalResponses = resultsData?.total_responses || 0;
    const avgTimeSeconds = resultsData?.avg_time_spent_seconds || 0;
    const isAnonymous = poll?.response_mode === "anonymous";

    return (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200">
            <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden">
                {/* Header */}
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-teal-500 to-emerald-600 text-white flex items-center justify-center text-lg shadow-sm shadow-teal-500/20">
                            <i className="fa-solid fa-chart-pie"></i>
                        </div>
                        <div>
                            <div className="flex items-center gap-2">
                                <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate max-w-md">
                                    {poll?.title || "Poll Results"}
                                </h2>
                                {isAnonymous ? (
                                    <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                        🔒 Anonymous Data
                                    </span>
                                ) : (
                                    <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                                        👤 Identified Data
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-slate-500">
                                Analytics, visual question breakdowns, and response summaries
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        {/* Tab Switcher */}
                        <div className="flex bg-slate-200/70 p-1 rounded-xl text-xs font-semibold">
                            <button
                                type="button"
                                onClick={() => setActiveTab("charts")}
                                className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                                    activeTab === "charts" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
                                }`}
                            >
                                Aggregations
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab("individual")}
                                className={`px-3 py-1 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                                    activeTab === "individual" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
                                }`}
                            >
                                <span>Submissions</span>
                                <span className="w-4 h-4 rounded-full bg-slate-800 text-white text-[10px] flex items-center justify-center font-bold">
                                    {totalResponses}
                                </span>
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={handleDownloadCSV}
                            className="px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold shadow-2xs flex items-center gap-1.5 transition-colors cursor-pointer"
                            title="Export to CSV"
                        >
                            <i className="fa-solid fa-file-csv text-teal-600"></i>
                            <span className="hidden sm:inline">CSV</span>
                        </button>

                        <button
                            type="button"
                            onClick={onClose}
                            className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 flex items-center justify-center transition-colors cursor-pointer"
                        >
                            <i className="fa-solid fa-xmark text-sm"></i>
                        </button>
                    </div>
                </div>

                {/* Body Content */}
                <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    {loading ? (
                        <div className="py-20 text-center space-y-3">
                            <i className="fa-solid fa-spinner fa-spin text-2xl text-teal-600"></i>
                            <p className="text-xs text-slate-500 font-medium">Computing analytics and breakdowns...</p>
                        </div>
                    ) : (
                        <>
                            {/* Summary Metrics Bar */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                <div className="p-3.5 rounded-2xl bg-teal-50/60 border border-teal-200/80">
                                    <div className="flex items-center gap-2.5">
                                        <div className="w-8 h-8 rounded-xl bg-teal-600 text-white flex items-center justify-center text-sm shadow-xs">
                                            <i className="fa-solid fa-users"></i>
                                        </div>
                                        <div>
                                            <div className="text-lg font-bold text-teal-950">{totalResponses}</div>
                                            <div className="text-[10px] text-teal-700 font-medium uppercase tracking-wider">Total Submissions</div>
                                        </div>
                                    </div>
                                </div>

                                <div className="p-3.5 rounded-2xl bg-blue-50/60 border border-blue-200/80">
                                    <div className="flex items-center gap-2.5">
                                        <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center text-sm shadow-xs">
                                            <i className="fa-solid fa-stopwatch"></i>
                                        </div>
                                        <div>
                                            <div className="text-lg font-bold text-blue-950">{avgTimeSeconds}s</div>
                                            <div className="text-[10px] text-blue-700 font-medium uppercase tracking-wider">Avg Time Spent</div>
                                        </div>
                                    </div>
                                </div>

                                <div className="p-3.5 rounded-2xl bg-purple-50/60 border border-purple-200/80">
                                    <div className="flex items-center gap-2.5">
                                        <div className="w-8 h-8 rounded-xl bg-purple-600 text-white flex items-center justify-center text-sm shadow-xs">
                                            <i className="fa-solid fa-list-ol"></i>
                                        </div>
                                        <div>
                                            <div className="text-lg font-bold text-purple-950">{questions.length}</div>
                                            <div className="text-[10px] text-purple-700 font-medium uppercase tracking-wider">Questions</div>
                                        </div>
                                    </div>
                                </div>

                                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80">
                                    <div className="flex items-center gap-2.5">
                                        <div className="w-8 h-8 rounded-xl bg-slate-700 text-white flex items-center justify-center text-sm shadow-xs">
                                            <i className="fa-solid fa-shield-halved"></i>
                                        </div>
                                        <div>
                                            <div className="text-xs font-bold text-slate-800 capitalize">{poll.response_mode}</div>
                                            <div className="text-[10px] text-slate-500 font-medium uppercase tracking-wider">Mode</div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* TAB 1: CHARTS & BREAKDOWNS */}
                            {activeTab === "charts" && (
                                <div className="space-y-6 animate-in fade-in duration-150">
                                    {totalResponses === 0 ? (
                                        <div className="py-12 text-center text-xs text-slate-400 bg-slate-50 rounded-2xl border border-slate-200">
                                            No responses have been submitted yet. Results will populate in real time as employees vote.
                                        </div>
                                    ) : (
                                        questions.map((q, qIdx) => (
                                            <div
                                                key={q.id}
                                                className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4"
                                            >
                                                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                                                    <div>
                                                        <h3 className="text-sm font-bold text-slate-900">
                                                            {qIdx + 1}. {q.question_text}
                                                        </h3>
                                                        <span className="text-[10px] uppercase font-semibold text-slate-400">
                                                            {q.question_type.replace(/_/g, " ")} • {q.total_answers} answers
                                                        </span>
                                                    </div>

                                                    {q.average_score !== null && (
                                                        <div className="text-right">
                                                            <div className="text-base font-extrabold text-teal-600">
                                                                {q.average_score}
                                                            </div>
                                                            <div className="text-[10px] text-slate-400 font-medium">Average Score</div>
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Choice / Option Percentage Distribution Bars */}
                                                {Array.isArray(q.breakdown) && q.breakdown.length > 0 && (
                                                    <div className="space-y-2.5">
                                                        {q.breakdown.map((item, bIdx) => (
                                                            <div key={bIdx} className="space-y-1">
                                                                <div className="flex items-center justify-between text-xs">
                                                                    <span className="font-medium text-slate-700">{item.label}</span>
                                                                    <span className="text-slate-500 font-bold">
                                                                        {item.count} vote{item.count !== 1 ? "s" : ""} ({item.percentage}%)
                                                                    </span>
                                                                </div>
                                                                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                                                                    <div
                                                                        className="h-full bg-gradient-to-r from-teal-500 to-emerald-500 rounded-full transition-all duration-500"
                                                                        style={{ width: `${Math.max(item.percentage, 2)}%` }}
                                                                    />
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}

                                                {/* Text responses card feed */}
                                                {q.recent_texts && q.recent_texts.length > 0 && (
                                                    <div className="space-y-2 pt-1">
                                                        <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                                                            Recent Submissions ({q.recent_texts.length}):
                                                        </div>
                                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto p-1">
                                                            {q.recent_texts.map((txt, tIdx) => (
                                                                <div
                                                                    key={tIdx}
                                                                    className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-700 leading-relaxed italic"
                                                                >
                                                                    "{txt}"
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        ))
                                    )}
                                </div>
                            )}

                            {/* TAB 2: INDIVIDUAL SUBMISSIONS TABLE */}
                            {activeTab === "individual" && (
                                <div className="space-y-4 animate-in fade-in duration-150">
                                    <div className="flex items-center justify-between gap-3 flex-wrap">
                                        <div className="text-xs text-slate-500 font-medium">
                                            {isAnonymous
                                                ? "🔒 Anonymity Policy active: Identities and accounts are decoupled to protect participant privacy."
                                                : "Showing individual respondent submission sheets."}
                                        </div>
                                    </div>

                                    {individual.length === 0 ? (
                                        <div className="py-12 text-center text-xs text-slate-400 bg-slate-50 rounded-2xl border border-slate-200">
                                            No submissions recorded yet.
                                        </div>
                                    ) : (
                                        <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-xs">
                                            <table className="w-full text-left text-xs text-slate-600">
                                                <thead className="bg-slate-50/80 text-slate-400 uppercase text-[10px] font-bold border-b border-slate-100 tracking-wider">
                                                    <tr>
                                                        <th className="py-3 px-4">#</th>
                                                        <th className="py-3 px-4">Respondent</th>
                                                        <th className="py-3 px-4">Email / Contact</th>
                                                        <th className="py-3 px-4">Department</th>
                                                        <th className="py-3 px-4">Time Spent</th>
                                                        <th className="py-3 px-4">Submitted At</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100">
                                                    {individual.map((row, idx) => (
                                                        <tr key={row.id} className="hover:bg-slate-50/70 transition-colors">
                                                            <td className="py-3 px-4 font-mono text-slate-400">{idx + 1}</td>
                                                            <td className="py-3 px-4 font-bold text-slate-900 flex items-center gap-1.5">
                                                                {isAnonymous && <i className="fa-solid fa-lock text-[10px] text-emerald-600"></i>}
                                                                <span>{row.respondent}</span>
                                                            </td>
                                                            <td className="py-3 px-4 text-slate-500">{row.email}</td>
                                                            <td className="py-3 px-4 text-slate-500">{row.department}</td>
                                                            <td className="py-3 px-4 font-mono text-slate-500">{row.time_spent_seconds}s</td>
                                                            <td className="py-3 px-4 text-slate-400">
                                                                {new Date(row.submitted_at).toLocaleDateString([], {
                                                                    month: "short",
                                                                    day: "numeric",
                                                                    hour: "2-digit",
                                                                    minute: "2-digit"
                                                                })}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </div>
                            )}
                        </>
                    )}
                </div>

                {/* Footer Controls */}
                <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-between bg-slate-50/70">
                    <button
                        type="button"
                        onClick={handleDownloadCSV}
                        className="px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold shadow-2xs flex items-center gap-2 transition-colors cursor-pointer"
                    >
                        <i className="fa-solid fa-file-arrow-down text-teal-600 text-xs"></i>
                        <span>Export CSV Report</span>
                    </button>

                    <button
                        type="button"
                        onClick={onClose}
                        className="px-5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                    >
                        Done Reviewing
                    </button>
                </div>
            </div>
        </div>
    );
}
