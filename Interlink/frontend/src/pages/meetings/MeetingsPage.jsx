import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import { getMeetings } from "../../api/meetingApi";
import { getProjects } from "../../api/projectApi";
import MeetingSchedulerModal from "../../components/meetings/MeetingSchedulerModal";
import InstantMeetingModal from "../../components/meetings/InstantMeetingModal";
import { getMeetingStatusLabel, getMeetingScheduleInfo } from "../../utils/meetingStatus";
import { useActiveMeeting } from "../../context/ActiveMeetingContext";
import { ThemedButton } from "../../components/ui/ThemedControls";

export default function MeetingsPage() {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const { activeRoomCode, maximizeMeeting } = useActiveMeeting();
    const user = useMemo(() => {
        try {
            return JSON.parse(localStorage.getItem("user") || "{}");
        } catch {
            return {};
        }
    }, []);
    const userRole = (user.role || "").toLowerCase();
    const isAdmin = userRole === "admin" || userRole === "super_admin" || userRole === "super admin" || userRole === "developer";

    const [meetings, setMeetings] = useState([]);
    const [projects, setProjects] = useState([]);
    const [loading, setLoading] = useState(true);

    // Filters (default to "my" so employees see only their own/invited meetings like Teams & Google Workspace)
    const [filterTab, setFilterTab] = useState(() => {
        const t = searchParams.get("tab");
        return ["all", "live", "scheduled", "ended"].includes(t) ? t : "all";
    }); // all, live, scheduled, ended
    const [scope, setScope] = useState("my"); // "my" or "all"
    const [selectedProject, setSelectedProject] = useState(() => searchParams.get("projectId") || "all");
    const [searchQuery, setSearchQuery] = useState("");

    // Display & Pagination
    const [viewMode, setViewMode] = useState(() => localStorage.getItem("meetings_view_mode") || "grid");
    const [pageSize, setPageSize] = useState(9);
    const [currentPage, setCurrentPage] = useState(1);

    // Modals & Instant meeting
    const [isSchedulerOpen, setIsSchedulerOpen] = useState(false);
    const [isInstantModalOpen, setIsInstantModalOpen] = useState(false);

    useEffect(() => {
        const t = searchParams.get("tab");
        if (t && ["all", "live", "scheduled", "ended"].includes(t)) {
            setFilterTab(t);
        }
        const action = searchParams.get("action");
        if (action === "instant" || action === "schedule") {
            if (action === "instant") setIsInstantModalOpen(true);
            else setIsSchedulerOpen(true);
            const next = new URLSearchParams(searchParams);
            next.delete("action");
            setSearchParams(next, { replace: true });
        }
    }, [searchParams, setSearchParams]);

    // Fetch projects for project filter dropdown
    useEffect(() => {
        getProjects()
            .then((res) => {
                if (res.data?.projects) {
                    setProjects(res.data.projects);
                } else if (Array.isArray(res.data)) {
                    setProjects(res.data);
                }
            })
            .catch(() => {});
    }, []);

    const fetchMeetings = useCallback(async () => {
        setLoading(true);
        try {
            const params = {};
            if (filterTab === "live") params.status = "live";
            else if (filterTab === "scheduled") params.status = "scheduled";
            else if (filterTab === "ended") params.status = "ended";
            if (searchQuery.trim()) params.search = searchQuery.trim();
            if (selectedProject !== "all") params.project_id = selectedProject;

            const res = await getMeetings(params);
            if (res.data?.success) {
                setMeetings(res.data.meetings || []);
            }
        } catch (err) {
            console.error("Failed to fetch meetings:", err);
            toast.error("Failed to load meetings");
        } finally {
            setLoading(false);
        }
    }, [filterTab, searchQuery, selectedProject]);

    useEffect(() => {
        fetchMeetings();
    }, [fetchMeetings]);

    // Reset pagination to first page when any filter criteria changes
    useEffect(() => {
        setCurrentPage(1);
    }, [filterTab, scope, selectedProject, searchQuery, pageSize]);

    const handleSetViewMode = (mode) => {
        setViewMode(mode);
        localStorage.setItem("meetings_view_mode", mode);
    };

    const handleStartInstant = () => {
        setIsInstantModalOpen(true);
    };

    const handleCopyInvite = (roomCode, e) => {
        if (e) e.stopPropagation();
        const inviteUrl = `${window.location.origin}/meetings/join/${roomCode}`;
        navigator.clipboard.writeText(inviteUrl);
        toast.success("Meeting invitation link copied to clipboard!");
    };

    // Client-side filtering for scope & project backup
    const filteredMeetings = useMemo(() => {
        return meetings.filter((m) => {
            // Scope filter: "My Meetings" vs "All Company"
            if (scope === "my") {
                const isHost = (user.id && m.host_id === user.id) || (user.email && m.host_email === user.email);
                const isParticipant = Boolean(m.is_invited_or_participant);
                if (!isHost && !isParticipant) return false;
            }

            // Project filter
            if (selectedProject !== "all" && String(m.project_id) !== String(selectedProject)) {
                return false;
            }

            return true;
        });
    }, [meetings, scope, selectedProject, user]);

    // Live meetings count indicator
    const liveCount = useMemo(() => meetings.filter((m) => m.status === "live").length, [meetings]);

    // Pagination calculations
    const totalItems = filteredMeetings.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const startIndex = (currentPage - 1) * pageSize;
    const endIndex = Math.min(startIndex + pageSize, totalItems);
    const paginatedMeetings = useMemo(() => {
        return filteredMeetings.slice(startIndex, endIndex);
    }, [filteredMeetings, startIndex, endIndex]);

    // Dynamic pagination page numbers (max 5 visible buttons with ellipsis)
    const paginationNumbers = useMemo(() => {
        const pages = [];
        const maxVisible = 5;
        let start = Math.max(1, currentPage - 2);
        let end = Math.min(totalPages, start + maxVisible - 1);
        if (end - start + 1 < maxVisible) {
            start = Math.max(1, end - maxVisible + 1);
        }
        for (let i = start; i <= end; i++) {
            pages.push(i);
        }
        return {
            pages,
            hasPreviousEllipsis: start > 1,
            hasNextEllipsis: end < totalPages
        };
    }, [currentPage, totalPages]);

    return (
        <div className="flex-1 bg-[#F6F8FB] min-h-full p-4 sm:p-6 lg:p-8">
            <div className="max-w-7xl mx-auto space-y-6">
                {/* ─── Page Toolbar ────────────────────────────────────────────── */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-100 text-teal-600 flex items-center justify-center shadow-2xs text-base shrink-0">
                            <i className="fa-solid fa-video"></i>
                        </div>
                        <div>
                            <div className="flex items-center gap-2.5">
                                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#17212F]">
                                    Meetings &amp; Whiteboard Studio
                                </h1>
                                {liveCount > 0 && (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-50 text-rose-600 border border-rose-200 animate-pulse">
                                        <span className="w-2 h-2 rounded-full bg-rose-600"></span>
                                        {liveCount} Live
                                    </span>
                                )}
                            </div>
                            <p className="text-xs sm:text-sm text-[#5B6573] mt-0.5">
                                Host instant video rooms, schedule sessions, and collaborate on live whiteboards.
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                        <button
                            onClick={handleStartInstant}
                            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs sm:text-sm shadow-xs transition-all flex items-center gap-2 cursor-pointer"
                        >
                            <i className="fa-solid fa-bolt"></i>
                            <span>Start Instant Meeting</span>
                        </button>

                        <ThemedButton
                            onClick={() => setIsSchedulerOpen(true)}
                            variant="primary"
                            size="md"
                            className="rounded-xl"
                        >
                            <i className="fa-solid fa-calendar-plus"></i>
                            <span>Schedule Meeting</span>
                        </ThemedButton>
                    </div>
                </div>

                {/* ─── Control Bar: Status Tabs, Scope, Project & View Toggle ── */}
                <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3.5">
                    {/* Top Row: Tabs + Scope Toggle */}
                    <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
                        {/* Scope Toggle: My Meetings vs All Company (Admins) / Open Town Halls (Employees) */}
                        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start sm:self-auto">
                            <button
                                onClick={() => setScope("my")}
                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                    scope === "my"
                                        ? "bg-white org-accent-text shadow-xs"
                                        : "text-slate-600 hover:text-slate-900"
                                }`}
                            >
                                <i className="fa-solid fa-user-tie text-[11px]"></i>
                                <span>My Meetings</span>
                            </button>
                            <button
                                onClick={() => setScope("all")}
                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                    scope === "all"
                                        ? "bg-white org-accent-text shadow-xs"
                                        : "text-slate-600 hover:text-slate-900"
                                }`}
                            >
                                <i className={`fa-solid ${isAdmin ? "fa-building" : "fa-bullhorn"} text-[11px]`}></i>
                                <span>{isAdmin ? "All Company" : "My + Open Town Halls"}</span>
                            </button>
                        </div>

                        {/* Status Filter Tabs */}
                        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
                            {[
                                { key: "all", label: "All Status", icon: "fa-layer-group" },
                                { key: "live", label: "Live Now", icon: "fa-circle-dot text-rose-500" },
                                { key: "scheduled", label: "Scheduled", icon: "fa-calendar-clock" },
                                { key: "ended", label: "Completed", icon: "fa-clock-rotate-left" }
                            ].map((tab) => (
                                <button
                                    key={tab.key}
                                    onClick={() => setFilterTab(tab.key)}
                                    className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                                        filterTab === tab.key
                                            ? "bg-white org-accent-text shadow-xs"
                                            : "text-slate-600 hover:text-slate-900"
                                    }`}
                                >
                                    <i className={`fa-solid ${tab.icon} text-xs`}></i>
                                    <span>{tab.label}</span>
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Bottom Row: Search, Project Filter & View Switcher */}
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-slate-100">
                        {/* Search Input */}
                        <div className="relative w-full sm:w-80">
                            <i className="fa-solid fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                            <input
                                type="text"
                                placeholder="Search by title, host, or room code..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium focus:bg-white org-focus-accent transition-all"
                            />
                        </div>

                        <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
                            {/* Project Filter Dropdown */}
                            {projects.length > 0 && (
                                <div className="flex items-center gap-1.5">
                                    <select
                                        value={selectedProject}
                                        onChange={(e) => setSelectedProject(e.target.value)}
                                        className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 focus:bg-white org-focus-accent cursor-pointer"
                                    >
                                        <option value="all">All Projects</option>
                                        {projects.map((p) => (
                                            <option key={p.id} value={p.id}>
                                                📁 {p.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            {/* View Switcher: Card Grid vs Compact Table */}
                            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
                                <button
                                    onClick={() => handleSetViewMode("grid")}
                                    title="Grid View (Cards)"
                                    className={`p-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                        viewMode === "grid"
                                            ? "bg-white org-accent-text shadow-xs"
                                            : "text-slate-500 hover:text-slate-800"
                                    }`}
                                >
                                    <i className="fa-solid fa-table-cells-large"></i>
                                </button>
                                <button
                                    onClick={() => handleSetViewMode("table")}
                                    title="Table View (High-Density List)"
                                    className={`p-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                        viewMode === "table"
                                            ? "bg-white org-accent-text shadow-xs"
                                            : "text-slate-500 hover:text-slate-800"
                                    }`}
                                >
                                    <i className="fa-solid fa-table-list"></i>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>

                {/* ─── Content Body: Grid vs Table vs Empty/Loading ────────── */}
                {loading ? (
                    <div className="py-20 flex flex-col items-center justify-center text-slate-400 gap-3">
                        <i className="fa-solid fa-circle-notch fa-spin text-3xl org-accent-text"></i>
                        <span className="text-sm font-medium">Loading meetings...</span>
                    </div>
                ) : filteredMeetings.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-slate-200/80 p-12 text-center max-w-lg mx-auto shadow-xs space-y-4">
                        <div className="w-16 h-16 rounded-full org-accent-icon-box flex items-center justify-center mx-auto text-2xl">
                            <i className="fa-solid fa-video-slash"></i>
                        </div>
                        <div>
                            <h3 className="text-lg font-bold text-slate-900">No meetings found</h3>
                            <p className="text-xs text-slate-500 mt-1">
                                {searchQuery || selectedProject !== "all" || filterTab !== "all"
                                    ? "No meetings match your current filters. Try resetting filters or switching scope."
                                    : "No meetings found in your history. Start an instant meeting or schedule one for your team."}
                            </p>
                        </div>
                        <div className="flex items-center justify-center gap-2">
                            {(searchQuery || selectedProject !== "all" || scope !== "my" || filterTab !== "all") && (
                                <button
                                    onClick={() => {
                                        setSearchQuery("");
                                        setSelectedProject("all");
                                        setScope("my");
                                        setFilterTab("all");
                                    }}
                                    className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all cursor-pointer"
                                >
                                    Reset Filters
                                </button>
                            )}
                            <ThemedButton
                                onClick={handleStartInstant}
                                variant="primary"
                                size="sm"
                                className="rounded-xl"
                            >
                                <i className="fa-solid fa-bolt"></i>
                                Start Instant Meeting
                            </ThemedButton>
                        </div>
                    </div>
                ) : viewMode === "grid" ? (
                    /* ─── Grid View (Cards) ─── */
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                        {paginatedMeetings.map((m) => {
                            const isLive = m.status === "live";
                            const isScheduled = m.status === "scheduled";
                            const isEnded = m.status === "ended";
                            const isHost = (user.id && Number(m.host_id) === Number(user.id)) || (user.email && m.host_email === user.email);
                            const scheduleInfo = getMeetingScheduleInfo(m);
                            const relationLabel = isHost
                                ? "Host"
                                : m.my_participant_status === "admitted"
                                ? "Attended"
                                : m.is_invited_or_participant
                                ? "Invited"
                                : !m.is_private
                                ? "Open"
                                : null;

                            return (
                                <div
                                    key={m.id}
                                    className="bg-white rounded-2xl border border-slate-200/80 shadow-xs hover:shadow-md transition-all overflow-hidden flex flex-col justify-between group"
                                >
                                    {/* Card Top */}
                                    <div className="p-5 space-y-3">
                                        <div className="flex items-start justify-between gap-2">
                                            {/* Status & Visibility Badges */}
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                {isLive && (
                                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 text-rose-600 border border-rose-200/80 animate-pulse">
                                                        <span className="w-1.5 h-1.5 rounded-full bg-rose-600"></span>
                                                        {getMeetingStatusLabel(m)}
                                                    </span>
                                                )}
                                                {isScheduled && (
                                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold org-accent-badge">
                                                        <i className="fa-regular fa-clock text-[10px]"></i>
                                                        {getMeetingStatusLabel(m)}
                                                    </span>
                                                )}
                                                {isEnded && (
                                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200/80">
                                                        <i className="fa-solid fa-check text-[10px]"></i>
                                                        {getMeetingStatusLabel(m)}
                                                    </span>
                                                )}
                                                {Boolean(m.is_private) && (
                                                    <span
                                                        title="Private Meeting (Invited & Admins Only)"
                                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200/80"
                                                    >
                                                        <i className="fa-solid fa-lock text-[9px]"></i>
                                                        Private
                                                    </span>
                                                )}
                                                {relationLabel && (
                                                    <span
                                                        className={`inline-flex items-center px-2 py-1 rounded-full text-[10px] font-bold border ${
                                                            relationLabel === "Host"
                                                                ? "org-accent-badge"
                                                                : relationLabel === "Attended"
                                                                ? "bg-emerald-50 text-emerald-700 border-emerald-200/80"
                                                                : relationLabel === "Invited"
                                                                ? "bg-sky-50 text-sky-700 border-sky-200/80"
                                                                : "bg-teal-50 text-teal-700 border-teal-200/80"
                                                        }`}
                                                    >
                                                        {relationLabel}
                                                    </span>
                                                )}
                                            </div>

                                            {/* Room Code Badge */}
                                            <button
                                                onClick={(e) => handleCopyInvite(m.room_code, e)}
                                                title="Copy Room Invitation Link"
                                                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 font-mono text-xs transition-colors cursor-pointer"
                                            >
                                                <span>{m.room_code}</span>
                                                <i className="fa-regular fa-copy text-[10px]"></i>
                                            </button>
                                        </div>

                                        {/* Title & Description */}
                                        <div>
                                            <h3 className="font-bold text-slate-900 group-hover:text-[var(--org-rail-accent)] transition-colors line-clamp-1 text-base">
                                                {m.title}
                                            </h3>
                                            {m.description && (
                                                <p className="text-xs text-slate-500 line-clamp-2 mt-1">
                                                    {m.description}
                                                </p>
                                            )}
                                        </div>

                                        {/* Project / Task Tag */}
                                        {(m.project_name || m.task_name) && (
                                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                                {m.project_name && (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md org-accent-badge text-[10px] font-semibold">
                                                        <i className="fa-solid fa-diagram-project text-[9px]"></i>
                                                        <span className="truncate max-w-[140px]">{m.project_name}</span>
                                                    </span>
                                                )}
                                                {m.task_name && (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-semibold border border-emerald-100">
                                                        <i className="fa-solid fa-list-check text-[9px]"></i>
                                                        <span className="truncate max-w-[140px]">{m.task_name}</span>
                                                    </span>
                                                )}
                                            </div>
                                        )}

                                        {/* Date, Time & Duration */}
                                        {scheduleInfo && (
                                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 bg-slate-50/80 border border-slate-100 rounded-xl px-3 py-2">
                                                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                                                    <i className="fa-regular fa-calendar org-accent-text text-[10px]"></i>
                                                    <span>{scheduleInfo.dateLabel}</span>
                                                </span>
                                                <span className="inline-flex items-center gap-1.5">
                                                    <i className="fa-regular fa-clock text-slate-400 text-[10px]"></i>
                                                    <span>{scheduleInfo.timeRangeLabel}</span>
                                                </span>
                                                {scheduleInfo.durationLabel && (
                                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white border border-slate-200/80 text-[10px] font-semibold text-slate-600">
                                                        <i className="fa-solid fa-hourglass-half text-[9px] text-slate-400"></i>
                                                        <span>{scheduleInfo.durationLabel}</span>
                                                    </span>
                                                )}
                                            </div>
                                        )}

                                        {/* Host & Meeting Type */}
                                        <div className="pt-2 border-t border-slate-100 text-xs text-slate-500 flex items-center justify-between">
                                            <div className="flex items-center gap-1.5">
                                                <div
                                                    className="w-5 h-5 rounded-full text-white flex items-center justify-center text-[10px] font-bold"
                                                    style={{ backgroundColor: "var(--org-rail-accent)" }}
                                                >
                                                    {m.host_name ? m.host_name[0].toUpperCase() : "H"}
                                                </div>
                                                <span className="truncate max-w-[120px] font-medium text-slate-700">{m.host_name}</span>
                                            </div>
                                            <span className="text-[11px] text-slate-400 font-medium">
                                                {m.meeting_type === "instant" ? "Instant Meeting" : "Scheduled"}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Card Footer Actions */}
                                    <div className="p-3 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
                                        <button
                                            onClick={(e) => handleCopyInvite(m.room_code, e)}
                                            className="px-2.5 py-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 text-xs font-semibold transition-colors flex items-center gap-1 cursor-pointer"
                                            title="Share invitation link"
                                        >
                                            <i className="fa-solid fa-share-nodes"></i>
                                            <span>Share</span>
                                        </button>

                                        {isEnded ? (
                                            <button
                                                onClick={() => navigate(`/meetings/history/${m.id}`)}
                                                className="px-3.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-bold transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer"
                                            >
                                                <i className="fa-solid fa-clipboard-check org-accent-text"></i>
                                                <span>View Summary</span>
                                            </button>
                                        ) : activeRoomCode === m.room_code ? (
                                            <button
                                                onClick={() => maximizeMeeting()}
                                                className="px-4 py-1.5 rounded-xl text-white text-xs font-bold transition-all shadow-md flex items-center gap-1.5 cursor-pointer bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/25"
                                            >
                                                <i className="fa-solid fa-expand"></i>
                                                <span>Resume Call</span>
                                            </button>
                                        ) : isLive ? (
                                            <button
                                                onClick={() => navigate(`/meetings/join/${m.room_code}`)}
                                                className="px-4 py-1.5 rounded-xl text-white text-xs font-bold transition-all shadow-md flex items-center gap-1.5 cursor-pointer bg-gradient-to-r from-rose-600 to-rose-700 shadow-rose-600/30 hover:brightness-110 animate-pulse"
                                            >
                                                <i className="fa-solid fa-arrow-right-to-bracket"></i>
                                                <span>Join Live</span>
                                            </button>
                                        ) : (
                                            <ThemedButton
                                                onClick={() => navigate(`/meetings/join/${m.room_code}`)}
                                                variant="primary"
                                                size="sm"
                                                className="rounded-xl"
                                            >
                                                <i className="fa-solid fa-arrow-right-to-bracket"></i>
                                                <span>Enter Green Room</span>
                                            </ThemedButton>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    /* ─── Compact Table View (High-Density Enterprise List) ─── */
                    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                        <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                                <thead className="org-themed-thead">
                                    <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 uppercase tracking-wider font-bold">
                                        <th className="py-3.5 px-4">Status</th>
                                        <th className="py-3.5 px-4">Meeting Title</th>
                                        <th className="py-3.5 px-4">Host</th>
                                        <th className="py-3.5 px-4">Linked Project / Task</th>
                                        <th className="py-3.5 px-4">Time / Schedule</th>
                                        <th className="py-3.5 px-4">Room Code</th>
                                        <th className="py-3.5 px-4 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {paginatedMeetings.map((m) => {
                                        const isLive = m.status === "live";
                                        const isScheduled = m.status === "scheduled";
                                        const isEnded = m.status === "ended";
                                        const isHost = (user.id && Number(m.host_id) === Number(user.id)) || (user.email && m.host_email === user.email);
                                        const scheduleInfo = getMeetingScheduleInfo(m);
                                        const relationLabel = isHost
                                            ? "Host"
                                            : m.my_participant_status === "admitted"
                                            ? "Attended"
                                            : m.is_invited_or_participant
                                            ? "Invited"
                                            : !m.is_private
                                            ? "Open"
                                            : null;

                                        return (
                                            <tr
                                                key={m.id}
                                                className="hover:bg-slate-50/80 transition-colors group"
                                            >
                                                {/* Status Column */}
                                                <td className="py-3 px-4 whitespace-nowrap">
                                                    {isLive && (
                                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-600 border border-rose-200 animate-pulse">
                                                            <span className="w-1.5 h-1.5 rounded-full bg-rose-600"></span>
                                                            {getMeetingStatusLabel(m)}
                                                        </span>
                                                    )}
                                                    {isScheduled && (
                                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold org-accent-badge">
                                                            <i className="fa-regular fa-clock text-[9px]"></i>
                                                            {getMeetingStatusLabel(m)}
                                                        </span>
                                                    )}
                                                    {isEnded && (
                                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                                                            <i className="fa-solid fa-check text-[9px]"></i>
                                                            {getMeetingStatusLabel(m)}
                                                        </span>
                                                    )}
                                                </td>

                                                {/* Title Column */}
                                                <td className="py-3 px-4 max-w-[240px]">
                                                    <div className="font-bold text-slate-900 group-hover:text-[var(--org-rail-accent)] transition-colors truncate flex items-center gap-1.5">
                                                        {Boolean(m.is_private) && (
                                                            <i
                                                                className="fa-solid fa-lock text-amber-600 text-[11px] shrink-0"
                                                                title="Private Meeting (Invited & Admins Only)"
                                                            ></i>
                                                        )}
                                                        <span className="truncate">{m.title}</span>
                                                        {relationLabel && (
                                                            <span
                                                                className={`shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                                                    relationLabel === "Host"
                                                                        ? "org-accent-badge"
                                                                        : relationLabel === "Attended"
                                                                        ? "bg-emerald-50 text-emerald-700"
                                                                        : relationLabel === "Invited"
                                                                        ? "bg-sky-50 text-sky-700"
                                                                        : "bg-teal-50 text-teal-700"
                                                                }`}
                                                            >
                                                                {relationLabel}
                                                            </span>
                                                        )}
                                                    </div>
                                                    {m.description && (
                                                        <div className="text-[11px] text-slate-400 truncate mt-0.5">
                                                            {m.description}
                                                        </div>
                                                    )}
                                                </td>

                                                {/* Host Column */}
                                                <td className="py-3 px-4 whitespace-nowrap">
                                                    <div className="flex items-center gap-2">
                                                        <div
                                                            className="w-5 h-5 rounded-full text-white flex items-center justify-center text-[10px] font-bold"
                                                            style={{ backgroundColor: "var(--org-rail-accent)" }}
                                                        >
                                                            {m.host_name ? m.host_name[0].toUpperCase() : "H"}
                                                        </div>
                                                        <span className="font-medium text-slate-700">{m.host_name || "Host"}</span>
                                                    </div>
                                                </td>

                                                {/* Project / Task Column */}
                                                <td className="py-3 px-4">
                                                    <div className="flex flex-wrap items-center gap-1">
                                                        {m.project_name && (
                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md org-accent-badge text-[10px] font-semibold truncate max-w-[130px]">
                                                                <i className="fa-solid fa-diagram-project text-[8px]"></i>
                                                                <span className="truncate">{m.project_name}</span>
                                                            </span>
                                                        )}
                                                        {m.task_name && (
                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-semibold border border-emerald-100 truncate max-w-[130px]">
                                                                <i className="fa-solid fa-list-check text-[8px]"></i>
                                                                <span className="truncate">{m.task_name}</span>
                                                            </span>
                                                        )}
                                                        {!m.project_name && !m.task_name && (
                                                            <span className="text-slate-400 text-[11px] italic">—</span>
                                                        )}
                                                    </div>
                                                </td>

                                                {/* Time Column */}
                                                <td className="py-3 px-4 whitespace-nowrap text-slate-600">
                                                    {scheduleInfo ? (
                                                        <div>
                                                            <div className="font-medium text-slate-700">{scheduleInfo.dateLabel}</div>
                                                            <div className="text-[11px] text-slate-500">
                                                                {scheduleInfo.timeRangeLabel}
                                                                {scheduleInfo.durationLabel ? ` \u2022 ${scheduleInfo.durationLabel}` : ""}
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <span className="text-slate-400 italic">&mdash;</span>
                                                    )}
                                                </td>

                                                {/* Room Code Column */}
                                                <td className="py-3 px-4 whitespace-nowrap">
                                                    <button
                                                        onClick={(e) => handleCopyInvite(m.room_code, e)}
                                                        title="Copy Room Link"
                                                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 font-mono text-[11px] transition-colors cursor-pointer"
                                                    >
                                                        <span>{m.room_code}</span>
                                                        <i className="fa-regular fa-copy text-[10px]"></i>
                                                    </button>
                                                </td>

                                                {/* Actions Column */}
                                                <td className="py-3 px-4 text-right whitespace-nowrap">
                                                    <div className="flex items-center justify-end gap-1.5">
                                                        <button
                                                            onClick={(e) => handleCopyInvite(m.room_code, e)}
                                                            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                                                            title="Share Invite"
                                                        >
                                                            <i className="fa-solid fa-share-nodes text-xs"></i>
                                                        </button>

                                                        {isEnded ? (
                                                            <button
                                                                onClick={() => navigate(`/meetings/history/${m.id}`)}
                                                                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold transition-colors flex items-center gap-1 cursor-pointer"
                                                            >
                                                                <i className="fa-solid fa-clipboard-check org-accent-text text-[10px]"></i>
                                                                <span>Summary</span>
                                                            </button>
                                                        ) : activeRoomCode === m.room_code ? (
                                                            <button
                                                                onClick={() => maximizeMeeting()}
                                                                className="px-3 py-1 rounded-lg text-white font-semibold transition-all shadow-xs flex items-center gap-1 cursor-pointer bg-emerald-600 hover:bg-emerald-700"
                                                            >
                                                                <i className="fa-solid fa-expand text-[10px]"></i>
                                                                <span>Resume</span>
                                                            </button>
                                                        ) : isLive ? (
                                                            <button
                                                                onClick={() => navigate(`/meetings/join/${m.room_code}`)}
                                                                className="px-3 py-1 rounded-lg text-white font-semibold transition-all shadow-xs flex items-center gap-1 cursor-pointer bg-rose-600 hover:bg-rose-700"
                                                            >
                                                                <i className="fa-solid fa-arrow-right-to-bracket text-[10px]"></i>
                                                                <span>Join Live</span>
                                                            </button>
                                                        ) : (
                                                            <ThemedButton
                                                                onClick={() => navigate(`/meetings/join/${m.room_code}`)}
                                                                variant="primary"
                                                                size="xs"
                                                                className="rounded-lg"
                                                            >
                                                                <i className="fa-solid fa-arrow-right-to-bracket text-[10px]"></i>
                                                                <span>Join</span>
                                                            </ThemedButton>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* ─── Pagination Footer ────────────────────────────────────── */}
                {!loading && filteredMeetings.length > 0 && (
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs text-xs text-slate-500">
                        {/* Summary Counter */}
                        <div className="flex items-center gap-3">
                            <span>
                                Showing <strong className="font-bold text-slate-800">{totalItems > 0 ? startIndex + 1 : 0}</strong> to{" "}
                                <strong className="font-bold text-slate-800">{endIndex}</strong> of{" "}
                                <strong className="font-bold text-slate-800">{totalItems}</strong> meetings
                            </span>

                            {/* Page Size Selector */}
                            <div className="flex items-center gap-1 border-l border-slate-200 pl-3">
                                <span>Show:</span>
                                <select
                                    value={pageSize}
                                    onChange={(e) => setPageSize(Number(e.target.value))}
                                    className="px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 cursor-pointer focus:outline-hidden"
                                >
                                    <option value={9}>9 / page</option>
                                    <option value={18}>18 / page</option>
                                    <option value={36}>36 / page</option>
                                </select>
                            </div>
                        </div>

                        {/* Page Navigation Buttons */}
                        {totalPages > 1 && (
                            <div className="flex items-center gap-1">
                                <button
                                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                    disabled={currentPage <= 1}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-all font-semibold cursor-pointer flex items-center gap-1"
                                >
                                    <i className="fa-solid fa-chevron-left text-[10px]"></i>
                                    <span>Prev</span>
                                </button>

                                {paginationNumbers.hasPreviousEllipsis && (
                                    <>
                                        <button
                                            onClick={() => setCurrentPage(1)}
                                            className="w-8 h-8 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                                        >
                                            1
                                        </button>
                                        <span className="px-1 text-slate-400">...</span>
                                    </>
                                )}

                                {paginationNumbers.pages.map((p) => (
                                    <button
                                        key={p}
                                        onClick={() => setCurrentPage(p)}
                                        className={`w-8 h-8 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                            currentPage === p
                                                ? "text-white shadow-xs"
                                                : "border border-slate-200 text-slate-600 hover:bg-slate-100"
                                        }`}
                                        style={currentPage === p ? { backgroundColor: "var(--org-rail-accent)" } : undefined}
                                    >
                                        {p}
                                    </button>
                                ))}

                                {paginationNumbers.hasNextEllipsis && (
                                    <>
                                        <span className="px-1 text-slate-400">...</span>
                                        <button
                                            onClick={() => setCurrentPage(totalPages)}
                                            className="w-8 h-8 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                                        >
                                            {totalPages}
                                        </button>
                                    </>
                                )}

                                <button
                                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                    disabled={currentPage >= totalPages}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-all font-semibold cursor-pointer flex items-center gap-1"
                                >
                                    <span>Next</span>
                                    <i className="fa-solid fa-chevron-right text-[10px]"></i>
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Instant Meeting Modal */}
            <InstantMeetingModal
                isOpen={isInstantModalOpen}
                onClose={() => setIsInstantModalOpen(false)}
                defaultProjectId={selectedProject !== "all" ? selectedProject : ""}
                onMeetingCreated={() => {
                    fetchMeetings();
                }}
            />

            {/* Scheduler Modal */}
            <MeetingSchedulerModal
                isOpen={isSchedulerOpen}
                onClose={() => setIsSchedulerOpen(false)}
                onMeetingScheduled={() => {
                    fetchMeetings();
                }}
            />
        </div>
    );
}
