import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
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
import DataTable from "../../components/DataTable";
import TakePollModal from "./TakePollModal";
import PollResultsModal from "./PollResultsModal";
import PollExportRetentionModal from "./PollExportRetentionModal";

export default function PollsSurveysPage() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const currentUser = useMemo(() => {
        try {
            return JSON.parse(localStorage.getItem("user") || "{}");
        } catch {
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
    const [fetchError, setFetchError] = useState(null);
    const fetchSeqRef = useRef(0);
    const abortControllerRef = useRef(null);

    // Filters (Mega Dropdown)
    const [activeScope, setActiveScope] = useState(() => {
        const sc = searchParams.get("scope");
        return ["all", "pending", "my_created", "closed"].includes(sc) ? sc : "all";
    }); // all | pending | my_created | closed
    const [selectedType, setSelectedType] = useState("all"); // all | poll | survey | form
    const [responseModeFilter, setResponseModeFilter] = useState("all"); // all | anonymous | identified
    const [filterDropdownOpen, setFilterDropdownOpen] = useState(false);
    const filterDropdownRef = useRef(null);

    useEffect(() => {
        const sc = searchParams.get("scope");
        if (sc && ["all", "pending", "my_created", "closed"].includes(sc)) {
            setActiveScope(sc);
        }
    }, [searchParams]);

    // Modals
    const [activeRespondentPollId, setActiveRespondentPollId] = useState(null);
    const [activeResultsPollId, setActiveResultsPollId] = useState(null);
    const [exportRetentionPoll, setExportRetentionPoll] = useState(null);

    // Quick inline voting loading tracking
    const [quickVotingId, setQuickVotingId] = useState(null);

    // Close filter mega dropdown on outside click
    useEffect(() => {
        const handleClickOutside = (event) => {
            if (filterDropdownRef.current && !filterDropdownRef.current.contains(event.target)) {
                setFilterDropdownOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    // ─── Fetch Feed & Stats ──────────────────────────────────────────────────
    const fetchFeed = useCallback(async ({ silent = false } = {}) => {
        const seq = ++fetchSeqRef.current;
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
        }
        const controller = new AbortController();
        abortControllerRef.current = controller;

        if (!silent) {
            setLoading(true);
            setFetchError(null);
        }

        const safetyTimer = setTimeout(() => {
            controller.abort();
        }, 16000);

        try {
            const [feedSettled, statsSettled] = await Promise.allSettled([
                getPolls(
                    { scope: activeScope, type: selectedType },
                    { signal: controller.signal }
                ),
                getPollStats({ signal: controller.signal })
            ]);

            if (seq !== fetchSeqRef.current) return;

            if (feedSettled.status === "fulfilled") {
                const feedRes = feedSettled.value;
                if (feedRes?.data?.success) {
                    setPolls(Array.isArray(feedRes.data.polls) ? feedRes.data.polls : []);
                    setFetchError(null);
                } else {
                    setPolls([]);
                    setFetchError(feedRes?.data?.message || "Failed to load polls and surveys.");
                }
            } else {
                const err = feedSettled.reason;
                if (err?.name !== "CanceledError" && err?.code !== "ERR_CANCELED") {
                    console.error("fetchFeed error:", err);
                    setFetchError(err?.response?.data?.message || err?.message || "Failed to load polls and surveys.");
                } else if (controller.signal.aborted && !silent) {
                    setFetchError("Request timed out while loading polls and surveys.");
                }
            }

            if (statsSettled.status === "fulfilled") {
                const statsRes = statsSettled.value;
                if (statsRes?.data?.success && statsRes.data.stats) {
                    setStats(statsRes.data.stats);
                }
            }
        } catch (err) {
            if (seq === fetchSeqRef.current) {
                console.error("fetchFeed error:", err);
                setFetchError(err?.message || "Failed to load polls and surveys.");
            }
        } finally {
            clearTimeout(safetyTimer);
            if (seq === fetchSeqRef.current) {
                setLoading(false);
            }
        }
    }, [activeScope, selectedType]);

    useEffect(() => {
        const timer = setTimeout(() => {
            fetchFeed();
        }, 0);
        return () => {
            clearTimeout(timer);
            fetchSeqRef.current += 1;
            if (abortControllerRef.current) {
                abortControllerRef.current.abort();
            }
        };
    }, [fetchFeed]);

    // ─── Real-Time Socket.IO ─────────────────────────────────────────────────
    useEffect(() => {
        const token = localStorage.getItem("token");
        if (!token) return;

        const isLocal = typeof window !== "undefined" && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");
        const originFallback = typeof window !== "undefined" && window.location.origin !== "null"
            ? window.location.origin
            : "https://myinterlink.in";
        const socketUrl =
            (import.meta.env.VITE_SOCKET_URL || "").trim() ||
            (import.meta.env.VITE_API_URL ? import.meta.env.VITE_API_URL.replace(/\/api\/?$/, "") : null) ||
            (isLocal ? "http://localhost:5000" : originFallback);
        const socketPath = import.meta.env.VITE_SOCKET_PATH || "/api/socket.io";

        const socket = io(socketUrl, {
            path: socketPath,
            auth: { token },
            withCredentials: true,
            transports: ["polling", "websocket"]
        });

        socket.on("poll_created", () => fetchFeed({ silent: true }));
        socket.on("poll_updated", () => fetchFeed({ silent: true }));
        socket.on("poll_response_submitted", () => fetchFeed({ silent: true }));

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
        } catch {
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
        } catch {
            toast.error("Failed to delete poll");
        }
    };

    const handleClearFilters = () => {
        setActiveScope("all");
        setSelectedType("all");
        setResponseModeFilter("all");
    };

    const activeFilterCount =
        (activeScope !== "all" ? 1 : 0) +
        (selectedType !== "all" ? 1 : 0) +
        (responseModeFilter !== "all" ? 1 : 0);

    // Enrich rows for DataTable sorting & built-in search
    const processedPolls = useMemo(() => {
        return polls
            .filter((p) => responseModeFilter === "all" || p.response_mode === responseModeFilter)
            .map((poll) => {
                const audienceLabel =
                    poll.target_type === "company"
                        ? "Entire Company"
                        : poll.target_type === "department"
                        ? `${poll.target_ids?.length || 0} Departments`
                        : poll.target_type === "team"
                        ? `${poll.target_ids?.length || 0} Teams`
                        : `${poll.target_ids?.length || 0} Selected Users`;

                const statusLabel =
                    poll.effective_status === "closed"
                        ? "Closed"
                        : poll.has_voted
                        ? "Submitted"
                        : "Pending";

                return {
                    ...poll,
                    audienceLabel,
                    statusLabel
                };
            });
    }, [polls, responseModeFilter]);

    // DataTable Columns
    const columns = useMemo(() => [
        {
            key: "title",
            label: "Poll / Survey",
            minWidth: "260px",
            render: (poll) => {
                const isClosed = poll.effective_status === "closed";
                const hasVoted = poll.has_voted;
                const isSingleQuestionPoll = poll.type === "poll" && poll.questions_count === 1;

                return (
                    <div className="space-y-1.5 py-0.5">
                        <div className="flex items-center gap-1.5">
                            {poll.is_pinned && (
                                <i
                                    className="fa-solid fa-thumbtack text-amber-500 text-xs shrink-0"
                                    title="Pinned"
                                ></i>
                            )}
                            <span className="font-bold text-slate-900 leading-snug line-clamp-1">
                                {poll.title}
                            </span>
                        </div>
                        {poll.description && (
                            <p className="text-xs text-slate-500 line-clamp-1">{poll.description}</p>
                        )}
                        {!hasVoted && !isClosed && isSingleQuestionPoll && poll.questions?.[0]?.options?.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                <span className="text-[10px] font-bold text-amber-600 uppercase tracking-wider mr-0.5">
                                    <i className="fa-solid fa-bolt mr-0.5"></i>Quick Vote:
                                </span>
                                {poll.questions[0].options.slice(0, 3).map((opt, idx) => (
                                    <button
                                        key={idx}
                                        type="button"
                                        disabled={quickVotingId === poll.id}
                                        onClick={() => handleQuickVote(poll, opt)}
                                        className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-teal-50 border border-slate-200 hover:border-teal-300 text-[11px] font-semibold text-slate-700 hover:text-teal-800 transition-colors cursor-pointer truncate max-w-[140px]"
                                        title={`Vote: ${opt}`}
                                    >
                                        {opt}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                );
            }
        },
        {
            key: "type",
            label: "Type & Mode",
            minWidth: "155px",
            render: (poll) => (
                <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                        {poll.type}
                    </span>
                    {poll.response_mode === "anonymous" ? (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                            <i className="fa-solid fa-lock text-[9px]"></i>
                            Anonymous
                        </span>
                    ) : (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 inline-flex items-center gap-1">
                            <i className="fa-solid fa-id-badge text-[9px]"></i>
                            Identified
                        </span>
                    )}
                </div>
            )
        },
        {
            key: "audienceLabel",
            label: "Audience",
            minWidth: "145px",
            render: (poll) => (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 font-medium">
                    <i className="fa-solid fa-users text-slate-400 text-[11px]"></i>
                    <span>{poll.audienceLabel}</span>
                </span>
            )
        },
        {
            key: "responses_count",
            label: "Responses",
            minWidth: "120px",
            render: (poll) => (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <i className="fa-solid fa-chart-simple text-teal-600 text-[11px]"></i>
                    <span>
                        {poll.responses_count} response{poll.responses_count !== 1 ? "s" : ""}
                    </span>
                </span>
            )
        },
        {
            key: "statusLabel",
            label: "Status",
            minWidth: "120px",
            render: (poll) => {
                const isClosed = poll.effective_status === "closed";
                if (isClosed) {
                    return (
                        <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                            Closed
                        </span>
                    );
                }
                if (poll.has_voted) {
                    return (
                        <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                            <i className="fa-solid fa-check text-[9px]"></i>
                            Submitted
                        </span>
                    );
                }
                return (
                    <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                        Pending
                    </span>
                );
            }
        },
        {
            key: "end_at",
            label: "Deadline",
            minWidth: "150px",
            render: (poll) =>
                poll.end_at ? (
                    <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                        <i className="fa-regular fa-clock text-rose-400 text-[11px]"></i>
                        <span>
                            {new Date(poll.end_at).toLocaleDateString([], {
                                month: "short",
                                day: "numeric",
                                hour: "2-digit",
                                minute: "2-digit"
                            })}
                        </span>
                    </span>
                ) : (
                    <span className="text-xs text-slate-400">No deadline</span>
                )
        },
        {
            key: "actions",
            label: "Actions",
            sortable: false,
            minWidth: "260px",
            render: (poll) => {
                const isClosed = poll.effective_status === "closed";
                const canManage = isAdmin || poll.is_author;
                const hasVoted = poll.has_voted;

                return (
                    <div className="flex items-center gap-1.5 flex-wrap">
                        {!hasVoted && !isClosed ? (
                            <button
                                type="button"
                                onClick={() => setActiveRespondentPollId(poll.id)}
                                className="px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-semibold shadow-2xs transition-colors cursor-pointer inline-flex items-center gap-1.5"
                            >
                                <span>Take Survey</span>
                                <i className="fa-solid fa-arrow-right text-[10px]"></i>
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => setActiveResultsPollId(poll.id)}
                                className="px-3 py-1.5 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded-lg text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5"
                            >
                                <i className="fa-solid fa-chart-pie text-[11px]"></i>
                                <span>View Results</span>
                            </button>
                        )}

                        {canManage && (
                            <div className="flex items-center gap-0.5 pl-1 border-l border-slate-200">
                                <button
                                    type="button"
                                    onClick={() => setExportRetentionPoll(poll)}
                                    className="w-7 h-7 rounded-lg text-slate-500 hover:text-teal-600 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
                                    title="Export & Retention Settings"
                                >
                                    <i className="fa-solid fa-file-export text-xs"></i>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => handleTogglePin(poll)}
                                    className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                                        poll.is_pinned ? "text-amber-500 bg-amber-50" : "text-slate-500 hover:text-amber-500 hover:bg-slate-100"
                                    }`}
                                    title={poll.is_pinned ? "Unpin poll" : "Pin poll"}
                                >
                                    <i className="fa-solid fa-thumbtack text-xs"></i>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => navigate(`/polls/edit/${poll.id}`)}
                                    className="w-7 h-7 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
                                    title="Edit Poll"
                                >
                                    <i className="fa-solid fa-pen-to-square text-xs"></i>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => handleToggleClose(poll)}
                                    className="w-7 h-7 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
                                    title={isClosed ? "Reopen poll" : "Close poll"}
                                >
                                    <i className={`fa-solid ${isClosed ? "fa-lock-open text-emerald-600" : "fa-lock"} text-xs`}></i>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => handleDelete(poll.id)}
                                    className="w-7 h-7 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 flex items-center justify-center transition-colors cursor-pointer"
                                    title="Delete Poll"
                                >
                                    <i className="fa-solid fa-trash-can text-xs"></i>
                                </button>
                            </div>
                        )}
                    </div>
                );
            }
        }
    ], [isAdmin, navigate, quickVotingId]);

    // Filter Mega Dropdown (rendered inside DataTable header via toggleActions)
    const filterMegaDropdown = (
        <div className="relative flex items-center gap-1.5" ref={filterDropdownRef}>
            <button
                type="button"
                onClick={() => setFilterDropdownOpen((v) => !v)}
                className={`h-10 px-3.5 border rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer transition-all ${
                    activeFilterCount > 0 || filterDropdownOpen
                        ? "border-[#2878C7] bg-blue-50 text-[#2878C7]"
                        : "border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50"
                }`}
                title="Filter Polls & Surveys"
            >
                <i className="fa-solid fa-sliders text-xs"></i>
                <span>Filters</span>
                {activeFilterCount > 0 && (
                    <span className="min-w-4 h-4 px-1 rounded-full bg-[#2878C7] text-white flex items-center justify-center text-[10px] font-bold">
                        {activeFilterCount}
                    </span>
                )}
                <i className={`fa-solid fa-chevron-down text-[10px] opacity-70 transition-transform ${filterDropdownOpen ? "rotate-180" : ""}`}></i>
            </button>

            {activeFilterCount > 0 && (
                <button
                    type="button"
                    onClick={handleClearFilters}
                    className="h-10 px-2.5 text-xs text-slate-400 hover:text-red-500 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                    title="Reset all filters"
                >
                    <i className="fa-solid fa-xmark"></i>
                </button>
            )}

            {filterDropdownOpen && (
                <div className="absolute right-0 top-12 w-72 bg-white border border-slate-200 rounded-xl shadow-2xl z-50 p-4 space-y-3.5 animate-in fade-in duration-150">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                        <div className="flex items-center gap-1.5 font-bold text-xs text-[#17212F] uppercase tracking-wider">
                            <i className="fa-solid fa-sliders text-[#2878C7]"></i>
                            <span>Poll &amp; Survey Filters</span>
                        </div>
                        {activeFilterCount > 0 && (
                            <button
                                type="button"
                                onClick={handleClearFilters}
                                className="text-[11px] text-red-600 hover:underline font-semibold cursor-pointer"
                            >
                                Reset All
                            </button>
                        )}
                    </div>

                    {/* Scope / Status Filter */}
                    <div className="space-y-1">
                        <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                            View Scope
                        </label>
                        <select
                            value={activeScope}
                            onChange={(e) => setActiveScope(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-800 focus:outline-hidden focus:border-[#2878C7] cursor-pointer"
                        >
                            <option value="all">All Available</option>
                            <option value="pending">Pending Vote ({stats.pending_my_response || 0})</option>
                            <option value="my_created">My Created ({stats.my_created || 0})</option>
                            <option value="closed">Closed / Archived</option>
                        </select>
                    </div>

                    {/* Format / Type Filter */}
                    <div className="space-y-1">
                        <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                            Format Type
                        </label>
                        <select
                            value={selectedType}
                            onChange={(e) => setSelectedType(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-800 focus:outline-hidden focus:border-[#2878C7] cursor-pointer"
                        >
                            <option value="all">All Formats</option>
                            <option value="poll">Poll</option>
                            <option value="survey">Survey</option>
                            <option value="form">Form</option>
                        </select>
                    </div>

                    {/* Response Mode Filter */}
                    <div className="space-y-1">
                        <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                            Response Mode
                        </label>
                        <select
                            value={responseModeFilter}
                            onChange={(e) => setResponseModeFilter(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-800 focus:outline-hidden focus:border-[#2878C7] cursor-pointer"
                        >
                            <option value="all">All Modes</option>
                            <option value="anonymous">Anonymous</option>
                            <option value="identified">Identified</option>
                        </select>
                    </div>
                </div>
            )}
        </div>
    );

    const createButton = (
        <button
            type="button"
            onClick={() => navigate("/polls/create")}
            className="h-10 px-4 bg-[#17365D] hover:bg-[#102642] text-white rounded-lg text-xs font-semibold shadow-2xs transition-colors cursor-pointer inline-flex items-center gap-2 shrink-0"
        >
            <i className="fa-solid fa-plus text-xs"></i>
            <span>Create Poll or Survey</span>
        </button>
    );

    return (
        <div className="w-full min-h-full bg-[#F6F8FB] flex flex-col">
            <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 w-full flex-1 flex flex-col gap-5">
                {/* Page Toolbar */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-100 text-teal-600 flex items-center justify-center text-base shadow-2xs shrink-0">
                            <i className="fa-solid fa-square-poll-vertical"></i>
                        </div>
                        <div>
                            <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight">
                                Polls &amp; Surveys
                            </h1>
                            <p className="text-xs sm:text-sm text-[#5B6573] mt-0.5">
                                Gather team feedback, pulse votes, and anonymous survey insights.
                            </p>
                        </div>
                    </div>
                </div>

                {/* Quick Stats Cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <button
                        type="button"
                        onClick={() => setActiveScope("all")}
                        className={`flex items-center gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer bg-white shadow-2xs ${
                            activeScope === "all"
                                ? "border-[#2878C7] ring-1 ring-blue-500/15"
                                : "border-slate-200/80 hover:border-slate-300"
                        }`}
                    >
                        <div className="w-9 h-9 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center text-sm shrink-0">
                            <i className="fa-solid fa-square-poll-vertical"></i>
                        </div>
                        <div className="min-w-0">
                            <div className="text-lg font-bold text-slate-900 leading-tight">{stats.total_active || 0}</div>
                            <div className="text-[11px] text-slate-500 font-medium truncate">Active Polls &amp; Forms</div>
                        </div>
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveScope("pending")}
                        className={`flex items-center gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer bg-white shadow-2xs ${
                            activeScope === "pending"
                                ? "border-amber-400 ring-1 ring-amber-500/20"
                                : "border-slate-200/80 hover:border-slate-300"
                        }`}
                    >
                        <div className={`w-9 h-9 rounded-lg flex items-center justify-center text-sm shrink-0 ${
                            stats.pending_my_response > 0 ? "bg-amber-500 text-white" : "bg-slate-100 text-slate-600"
                        }`}>
                            <i className="fa-solid fa-pen-clip"></i>
                        </div>
                        <div className="min-w-0">
                            <div className="text-lg font-bold text-slate-900 leading-tight">{stats.pending_my_response || 0}</div>
                            <div className="text-[11px] text-slate-500 font-medium truncate">Pending Your Vote</div>
                        </div>
                    </button>

                    <div className="flex items-center gap-3 p-3.5 rounded-xl border border-slate-200/80 bg-white shadow-2xs">
                        <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center text-sm shrink-0">
                            <i className="fa-solid fa-check-double"></i>
                        </div>
                        <div className="min-w-0">
                            <div className="text-lg font-bold text-slate-900 leading-tight">{stats.my_participations || 0}</div>
                            <div className="text-[11px] text-slate-500 font-medium truncate">You Participated In</div>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={() => setActiveScope("my_created")}
                        className={`flex items-center gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer bg-white shadow-2xs ${
                            activeScope === "my_created"
                                ? "border-purple-400 ring-1 ring-purple-500/20"
                                : "border-slate-200/80 hover:border-slate-300"
                        }`}
                    >
                        <div className="w-9 h-9 rounded-lg bg-purple-50 text-purple-700 flex items-center justify-center text-sm shrink-0">
                            <i className="fa-solid fa-user-gear"></i>
                        </div>
                        <div className="min-w-0">
                            <div className="text-lg font-bold text-slate-900 leading-tight">{stats.my_created || 0}</div>
                            <div className="text-[11px] text-slate-500 font-medium truncate">Created By You</div>
                        </div>
                    </button>
                </div>

                {fetchError && (
                    <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2 text-rose-800 font-medium">
                            <i className="fa-solid fa-circle-exclamation text-rose-600"></i>
                            <span>{fetchError}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => fetchFeed()}
                            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer shrink-0"
                        >
                            Retry
                        </button>
                    </div>
                )}

                {/* DataTable with built-in Search, Filter Mega Dropdown & Action Column */}
                <DataTable
                    tableId="polls_surveys_table"
                    title="Polls & Surveys Hub"
                    data={processedPolls}
                    columns={columns}
                    loading={loading}
                    searchPlaceholder="Search title or topic..."
                    emptyMessage="No polls or surveys found for the current filters."
                    toggleActions={filterMegaDropdown}
                    actionButton={createButton}
                />
            </main>

            {/* Respondent View Modal */}
            {activeRespondentPollId && (
                <TakePollModal
                    pollId={activeRespondentPollId}
                    onClose={() => setActiveRespondentPollId(null)}
                    onSubmitted={() => fetchFeed()}
                    onViewResults={(id) => setActiveResultsPollId(id)}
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
                    onPurged={() => fetchFeed()}
                />
            )}
        </div>
    );
}
