import React, { useState, useEffect, useMemo, useCallback } from "react";
import toast from "react-hot-toast";
import { io } from "socket.io-client";
import {
    getPolls,
    getPollStats,
    togglePollStatus,
    togglePinPoll,
    deletePoll,
    submitPollResponse
} from "../../api/pollApi";
import FormBuilderModal from "./FormBuilderModal";
import TakePollModal from "./TakePollModal";
import PollResultsModal from "./PollResultsModal";
import PollExportRetentionModal from "./PollExportRetentionModal";

export default function PollsSurveysPage() {
    const currentUser = useMemo(() => {
        try {
            return JSON.parse(localStorage.getItem("user") || "{}");
        } catch (_) {
            return {};
        }
    }, []);

    const isAdmin = currentUser.role === "admin" || currentUser.role === "super admin" || currentUser.role === "developer";

    // State
    const [polls, setPolls] = useState([]);
    const [stats, setStats] = useState({
        total_active: 0,
        pending_my_response: 0,
        my_participations: 0,
        my_created: 0
    });
    const [loading, setLoading] = useState(true);

    // Filters
    const [activeScope, setActiveScope] = useState("all"); // all | pending | my_created | closed
    const [selectedType, setSelectedType] = useState("all"); // all | poll | survey | form
    const [searchQuery, setSearchQuery] = useState("");

    // Modals
    const [isBuilderOpen, setIsBuilderOpen] = useState(false);
    const [pollToEdit, setPollToEdit] = useState(null);
    const [activeRespondentPollId, setActiveRespondentPollId] = useState(null);
    const [activeResultsPollId, setActiveResultsPollId] = useState(null);
    const [exportRetentionPoll, setExportRetentionPoll] = useState(null);

    // Quick inline voting loading tracking
    const [quickVotingId, setQuickVotingId] = useState(null);

    // ─── Fetch Feed & Stats ──────────────────────────────────────────────────
    const fetchFeed = useCallback(async () => {
        setLoading(true);
        try {
            const [feedRes, statsRes] = await Promise.all([
                getPolls({
                    scope: activeScope,
                    type: selectedType,
                    search: searchQuery
                }),
                getPollStats()
            ]);

            if (feedRes.data?.success) {
                setPolls(feedRes.data.polls || []);
            }
            if (statsRes.data?.success && statsRes.data.stats) {
                setStats(statsRes.data.stats);
            }
        } catch (err) {
            console.error("fetchFeed error:", err);
        } finally {
            setLoading(false);
        }
    }, [activeScope, selectedType, searchQuery]);

    useEffect(() => {
        fetchFeed();
    }, [fetchFeed]);

    // ─── Real-Time Socket.IO ─────────────────────────────────────────────────
    useEffect(() => {
        const token = localStorage.getItem("token");
        if (!token) return;

        const socketUrl =
            import.meta.env.VITE_SOCKET_URL ||
            (import.meta.env.VITE_API_URL ? import.meta.env.VITE_API_URL.replace(/\/api\/?$/, "") : null) ||
            "http://localhost:5000";
        const socketPath = import.meta.env.VITE_SOCKET_PATH || "/api/socket.io";

        const socket = io(socketUrl, {
            path: socketPath,
            auth: { token },
            withCredentials: true,
            transports: ["polling", "websocket"]
        });

        socket.on("poll_created", () => {
            fetchFeed();
        });

        socket.on("poll_updated", () => {
            fetchFeed();
        });

        socket.on("poll_response_submitted", () => {
            fetchFeed();
        });

        return () => {
            socket.disconnect();
        };
    }, [fetchFeed]);

    // ─── Quick Inline Vote for 1-Question Polls ──────────────────────────────
    const handleQuickVote = async (poll, option) => {
        if (!poll || !poll.questions?.[0]) return;
        setQuickVotingId(poll.id);
        try {
            const q = poll.questions[0];
            const res = await submitPollResponse(poll.id, {
                answers: [{ question_id: q.id, selected_options: [option] }],
                time_spent_seconds: 5
            });

            if (res.data?.success) {
                toast.success(res.data.message || "Vote recorded!");
                fetchFeed();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || err.message || "Failed to vote");
        } finally {
            setQuickVotingId(null);
        }
    };

    // ─── Governance Actions ──────────────────────────────────────────────────
    const handleToggleClose = async (poll) => {
        const newStatus = poll.effective_status === "closed" ? "published" : "closed";
        const confirmMsg = newStatus === "closed"
            ? "Close this poll? No further submissions will be accepted."
            : "Reopen this poll for submissions?";
        if (!window.confirm(confirmMsg)) return;

        try {
            const res = await togglePollStatus(poll.id, newStatus);
            if (res.data?.success) {
                toast.success(newStatus === "closed" ? "Poll closed" : "Poll reopened");
                fetchFeed();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to change status");
        }
    };

    const handleTogglePin = async (poll) => {
        try {
            const res = await togglePinPoll(poll.id, !poll.is_pinned);
            if (res.data?.success) {
                toast.success(poll.is_pinned ? "Poll unpinned" : "Poll pinned to top");
                fetchFeed();
            }
        } catch (err) {
            toast.error("Failed to pin poll");
        }
    };

    const handleDelete = async (pollId) => {
        if (!window.confirm("Are you sure you want to permanently delete this poll and all its responses?")) return;
        try {
            const res = await deletePoll(pollId);
            if (res.data?.success) {
                toast.success("Poll deleted successfully");
                fetchFeed();
            }
        } catch (err) {
            toast.error("Failed to delete poll");
        }
    };

    return (
        <div className="w-full min-h-screen bg-slate-50 flex flex-col">
            {/* Header */}
            <header className="bg-white border-b border-slate-200/80 sticky top-0 z-30 shadow-2xs">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div>
                            <div className="flex items-center gap-2.5 mb-1">
                                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-teal-50 text-teal-700 border border-teal-200 shadow-2xs">
                                    <i className="fa-solid fa-square-poll-vertical text-teal-500"></i>
                                    Workplace Feedback
                                </span>
                                <span className="text-slate-300">•</span>
                                <span className="text-xs text-slate-500 font-medium">Polls, Forms &amp; Surveys</span>
                            </div>
                            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                                Polls &amp; Surveys Hub
                            </h1>
                            <p className="text-xs sm:text-sm text-slate-500 mt-1">
                                Collect employee feedback, vote on team initiatives, and inspect anonymous or identified results
                            </p>
                        </div>

                        <div className="flex items-center gap-2.5">
                            <button
                                type="button"
                                onClick={() => {
                                    setPollToEdit(null);
                                    setIsBuilderOpen(true);
                                }}
                                className="px-4 py-2.5 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white rounded-xl text-xs sm:text-sm font-bold shadow-md shadow-teal-500/20 transition-all cursor-pointer flex items-center gap-2 shrink-0"
                            >
                                <i className="fa-solid fa-plus text-xs"></i>
                                <span>Create Poll or Survey</span>
                            </button>
                        </div>
                    </div>

                    {/* Quick Stats Banner */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5 pt-4 border-t border-slate-100">
                        <div className="flex items-center gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200/60">
                            <div className="w-9 h-9 rounded-xl bg-teal-100 text-teal-700 flex items-center justify-center text-sm shadow-xs">
                                <i className="fa-solid fa-square-poll-vertical"></i>
                            </div>
                            <div>
                                <div className="text-base font-bold text-slate-800">{stats.total_active || 0}</div>
                                <div className="text-[10px] text-slate-500 font-medium">Active Polls &amp; Forms</div>
                            </div>
                        </div>

                        <div className={`flex items-center gap-3 p-3 rounded-2xl border transition-all ${
                            stats.pending_my_response > 0
                                ? "bg-amber-50/80 border-amber-200"
                                : "bg-slate-50 border-slate-200/60"
                        }`}>
                            <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-sm shadow-xs ${
                                stats.pending_my_response > 0 ? "bg-amber-500 text-white" : "bg-slate-200 text-slate-600"
                            }`}>
                                <i className="fa-solid fa-pen-clip"></i>
                            </div>
                            <div>
                                <div className="text-base font-bold text-slate-800">{stats.pending_my_response || 0}</div>
                                <div className="text-[10px] text-slate-500 font-medium">Pending Your Vote</div>
                            </div>
                        </div>

                        <div className="flex items-center gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200/60">
                            <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center text-sm shadow-xs">
                                <i className="fa-solid fa-check-double"></i>
                            </div>
                            <div>
                                <div className="text-base font-bold text-slate-800">{stats.my_participations || 0}</div>
                                <div className="text-[10px] text-slate-500 font-medium">You Participated In</div>
                            </div>
                        </div>

                        <div className="flex items-center gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200/60">
                            <div className="w-9 h-9 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center text-sm shadow-xs">
                                <i className="fa-solid fa-user-gear"></i>
                            </div>
                            <div>
                                <div className="text-base font-bold text-slate-800">{stats.my_created || 0}</div>
                                <div className="text-[10px] text-slate-500 font-medium">Created By You</div>
                            </div>
                        </div>
                    </div>
                </div>
            </header>

            {/* Main Content */}
            <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 w-full flex-1 space-y-6">
                {/* Search & Navigation Filter Bar */}
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                    {/* Filter Tabs */}
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0 bg-white p-1 rounded-2xl border border-slate-200/80 shadow-xs">
                        {[
                            { id: "all", label: "All Available", icon: "fa-solid fa-layer-group" },
                            { id: "pending", label: `Pending Vote (${stats.pending_my_response || 0})`, icon: "fa-solid fa-hourglass-half" },
                            { id: "my_created", label: `My Created (${stats.my_created || 0})`, icon: "fa-solid fa-user-pen" },
                            { id: "closed", label: "Closed / Archived", icon: "fa-solid fa-box-archive" }
                        ].map(tab => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveScope(tab.id)}
                                className={`px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                                    activeScope === tab.id
                                        ? "bg-gradient-to-r from-teal-600 to-emerald-600 text-white shadow-xs"
                                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                                }`}
                            >
                                <i className={`${tab.icon} text-[10px]`}></i>
                                <span>{tab.label}</span>
                            </button>
                        ))}
                    </div>

                    {/* Search & Type Pill Dropdown */}
                    <div className="flex items-center gap-2">
                        {/* Format selector */}
                        <div className="flex items-center bg-white p-1 rounded-xl border border-slate-200/80 text-xs font-medium">
                            {["all", "poll", "survey", "form"].map(t => (
                                <button
                                    key={t}
                                    type="button"
                                    onClick={() => setSelectedType(t)}
                                    className={`px-2.5 py-1 rounded-lg capitalize transition-colors cursor-pointer ${
                                        selectedType === t ? "bg-slate-800 text-white font-bold" : "text-slate-600 hover:text-slate-900"
                                    }`}
                                >
                                    {t}
                                </button>
                            ))}
                        </div>

                        {/* Search Input */}
                        <div className="relative w-full sm:w-64">
                            <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Search title or topic..."
                                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-teal-500"
                            />
                        </div>
                    </div>
                </div>

                {/* Polls Feed Grid */}
                {loading ? (
                    <div className="py-24 text-center space-y-3">
                        <i className="fa-solid fa-spinner fa-spin text-2xl text-teal-600"></i>
                        <p className="text-xs text-slate-500 font-medium">Loading polls and surveys...</p>
                    </div>
                ) : polls.length === 0 ? (
                    <div className="py-20 text-center rounded-3xl bg-white border border-slate-200 shadow-xs space-y-3 p-6">
                        <div className="w-14 h-14 rounded-2xl bg-teal-50 text-teal-600 flex items-center justify-center text-xl mx-auto">
                            <i className="fa-solid fa-square-poll-vertical"></i>
                        </div>
                        <h3 className="text-base font-bold text-slate-800">No Polls or Surveys Found</h3>
                        <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                            {activeScope === "pending"
                                ? "Great job! You have answered all active workplace polls and surveys."
                                : "There are currently no items matching your active filter criteria."}
                        </p>
                        <button
                            type="button"
                            onClick={() => {
                                setPollToEdit(null);
                                setIsBuilderOpen(true);
                            }}
                            className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors cursor-pointer inline-flex items-center gap-1.5"
                        >
                            <i className="fa-solid fa-plus text-[10px]"></i>
                            <span>Create Your First Survey</span>
                        </button>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                        {polls.map((poll) => {
                            const isClosed = poll.effective_status === "closed";
                            const canManage = isAdmin || poll.is_author;
                            const hasVoted = poll.has_voted;
                            const isSingleQuestionPoll = poll.type === "poll" && poll.questions_count === 1;

                            return (
                                <div
                                    key={poll.id}
                                    className={`relative flex flex-col justify-between p-5 rounded-3xl border bg-white shadow-xs hover:shadow-md transition-all duration-200 overflow-hidden ${
                                        poll.is_pinned
                                            ? "border-teal-300 ring-1 ring-teal-500/20"
                                            : "border-slate-200"
                                    }`}
                                >
                                    {/* Top colored accent line */}
                                    <div className={`absolute top-0 left-0 right-0 h-1.5 ${
                                        poll.type === "poll"
                                            ? "bg-gradient-to-r from-teal-500 to-emerald-500"
                                            : poll.type === "survey"
                                                ? "bg-gradient-to-r from-blue-600 to-indigo-600"
                                                : "bg-gradient-to-r from-purple-600 to-violet-600"
                                    }`} />

                                    <div className="space-y-3 pt-1">
                                        {/* Row 1: Badges & Pinned */}
                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                <span className="text-[10px] uppercase font-bold tracking-wider px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                                                    {poll.type}
                                                </span>

                                                {poll.response_mode === "anonymous" ? (
                                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                                                        <i className="fa-solid fa-lock text-[9px]"></i>
                                                        Anonymous
                                                    </span>
                                                ) : (
                                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 flex items-center gap-1">
                                                        <i className="fa-solid fa-id-badge text-[9px]"></i>
                                                        Identified
                                                    </span>
                                                )}

                                                {poll.is_pinned && (
                                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1">
                                                        <i className="fa-solid fa-thumbtack text-[9px]"></i>
                                                        Pinned
                                                    </span>
                                                )}
                                            </div>

                                            {/* Status Badge */}
                                            {isClosed ? (
                                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                                                    Closed
                                                </span>
                                            ) : hasVoted ? (
                                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                                                    <i className="fa-solid fa-check text-[9px]"></i>
                                                    Submitted
                                                </span>
                                            ) : (
                                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 animate-pulse">
                                                    Pending
                                                </span>
                                            )}
                                        </div>

                                        {/* Title & Description */}
                                        <div className="space-y-1">
                                            <h2 className="text-base font-bold text-slate-900 leading-snug line-clamp-2">
                                                {poll.title}
                                            </h2>
                                            {poll.description && (
                                                <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                                                    {poll.description}
                                                </p>
                                            )}
                                        </div>

                                        {/* Audience & Response count */}
                                        <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                                            <div className="flex items-center gap-1.5 truncate max-w-[170px]">
                                                <i className="fa-solid fa-users text-slate-400"></i>
                                                <span className="truncate">
                                                    {poll.target_type === "company"
                                                        ? "Entire Company"
                                                        : poll.target_type === "department"
                                                            ? `${poll.target_ids?.length || 0} Departments`
                                                            : poll.target_type === "team"
                                                                ? `${poll.target_ids?.length || 0} Teams`
                                                                : `${poll.target_ids?.length || 0} Selected Users`}
                                                </span>
                                            </div>

                                            <div className="flex items-center gap-1 font-semibold text-slate-700">
                                                <i className="fa-solid fa-chart-simple text-teal-600"></i>
                                                <span>{poll.responses_count} response{poll.responses_count !== 1 ? "s" : ""}</span>
                                            </div>
                                        </div>

                                        {/* Deadline Countdown */}
                                        {poll.end_at && (
                                            <div className="text-[11px] text-slate-400 flex items-center gap-1.5 pt-0.5">
                                                <i className="fa-regular fa-clock text-rose-400"></i>
                                                <span>Deadline: {new Date(poll.end_at).toLocaleDateString([], {
                                                    month: "short",
                                                    day: "numeric",
                                                    hour: "2-digit",
                                                    minute: "2-digit"
                                                })}</span>
                                            </div>
                                        )}
                                    </div>

                                    {/* Action Area / Quick Vote */}
                                    <div className="mt-4 pt-3 border-t border-slate-100 space-y-2.5">
                                        {/* Interactive Quick-Vote Widget if 1-question poll and user hasn't voted yet */}
                                        {!hasVoted && !isClosed && isSingleQuestionPoll && poll.questions?.[0]?.options?.length > 0 ? (
                                            <div className="space-y-1.5 bg-slate-50 p-2.5 rounded-2xl border border-slate-200/80">
                                                <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
                                                    <i className="fa-solid fa-bolt text-amber-500"></i>
                                                    <span>Quick Vote:</span>
                                                </div>
                                                <div className="space-y-1">
                                                    {poll.questions[0].options.slice(0, 3).map((opt, optIdx) => (
                                                        <button
                                                            key={optIdx}
                                                            type="button"
                                                            disabled={quickVotingId === poll.id}
                                                            onClick={() => handleQuickVote(poll, opt)}
                                                            className="w-full text-left px-3 py-1.5 rounded-xl bg-white hover:bg-teal-50 border border-slate-200 hover:border-teal-300 text-xs font-semibold text-slate-700 hover:text-teal-900 transition-all cursor-pointer truncate flex items-center justify-between"
                                                        >
                                                            <span className="truncate">{opt}</span>
                                                            <i className="fa-solid fa-arrow-right text-[9px] text-slate-400"></i>
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        ) : null}

                                        {/* Primary Buttons */}
                                        <div className="flex items-center justify-between gap-2">
                                            <div>
                                                {!hasVoted && !isClosed ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => setActiveRespondentPollId(poll.id)}
                                                        className="px-3.5 py-1.5 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
                                                    >
                                                        <span>Take Survey</span>
                                                        <i className="fa-solid fa-arrow-right text-[10px]"></i>
                                                    </button>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={() => setActiveResultsPollId(poll.id)}
                                                        className="px-3.5 py-1.5 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5"
                                                    >
                                                        <i className="fa-solid fa-chart-pie text-xs"></i>
                                                        <span>View Results</span>
                                                    </button>
                                                )}
                                            </div>

                                            {/* Creator / Admin Governance Controls */}
                                            {canManage && (
                                                <div className="flex items-center gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => setExportRetentionPoll(poll)}
                                                        className="w-7 h-7 rounded-lg text-slate-400 hover:text-teal-600 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
                                                        title="Export & Retention Settings"
                                                    >
                                                        <i className="fa-solid fa-file-export text-xs"></i>
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() => handleTogglePin(poll)}
                                                        className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                                                            poll.is_pinned ? "text-amber-500 bg-amber-50" : "text-slate-400 hover:text-amber-500 hover:bg-slate-100"
                                                        }`}
                                                        title={poll.is_pinned ? "Unpin poll" : "Pin poll"}
                                                    >
                                                        <i className="fa-solid fa-thumbtack text-xs"></i>
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setPollToEdit(poll);
                                                            setIsBuilderOpen(true);
                                                        }}
                                                        className="w-7 h-7 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
                                                        title="Edit Poll"
                                                    >
                                                        <i className="fa-solid fa-pen-to-square text-xs"></i>
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() => handleToggleClose(poll)}
                                                        className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
                                                        title={isClosed ? "Reopen poll" : "Close poll"}
                                                    >
                                                        <i className={`fa-solid ${isClosed ? "fa-lock-open text-emerald-600" : "fa-lock text-slate-400"} text-xs`}></i>
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() => handleDelete(poll.id)}
                                                        className="w-7 h-7 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center transition-colors cursor-pointer"
                                                        title="Delete Poll"
                                                    >
                                                        <i className="fa-solid fa-trash-can text-xs"></i>
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </main>

            {/* Form Builder Modal */}
            {isBuilderOpen && (
                <FormBuilderModal
                    isOpen={isBuilderOpen}
                    onClose={() => {
                        setIsBuilderOpen(false);
                        setPollToEdit(null);
                    }}
                    onSaved={() => {
                        fetchFeed();
                    }}
                    pollToEdit={pollToEdit}
                />
            )}

            {/* Respondent View Modal */}
            {activeRespondentPollId && (
                <TakePollModal
                    pollId={activeRespondentPollId}
                    onClose={() => setActiveRespondentPollId(null)}
                    onSubmitted={() => {
                        fetchFeed();
                    }}
                    onViewResults={(id) => {
                        setActiveResultsPollId(id);
                    }}
                />
            )}

            {/* Results Dashboard Modal */}
            {activeResultsPollId && (
                <PollResultsModal
                    pollId={activeResultsPollId}
                    onClose={() => setActiveResultsPollId(null)}
                    onOpenExport={(p) => setExportRetentionPoll(p)}
                />
            )}

            {/* Export & Retention Settings Modal */}
            {exportRetentionPoll && (
                <PollExportRetentionModal
                    poll={exportRetentionPoll}
                    onClose={() => setExportRetentionPoll(null)}
                    onPurged={() => {
                        fetchFeed();
                    }}
                />
            )}
        </div>
    );
}
