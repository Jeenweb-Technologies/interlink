import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
    getAnnouncements,
    getAnnouncementStats,
    togglePinAnnouncement,
    toggleArchiveAnnouncement,
    deleteAnnouncement,
    acknowledgeAnnouncement,
    recordAnnouncementView,
    recordBatchAnnouncementViews,
    getAudienceTargets
} from "../../api/announcementApi";
import CreateAnnouncementModal from "./CreateAnnouncementModal";
import AcknowledgementReportModal from "./AcknowledgementReportModal";
import AnnouncementCommentsDrawer from "./AnnouncementCommentsDrawer";
import ViewAnnouncementModal from "./ViewAnnouncementModal";
import { getCategoryTheme } from "../../utils/announcementColors";

export default function AnnouncementsPage() {
    const [searchParams] = useSearchParams();
    const currentUser = useMemo(() => {
        try {
            return JSON.parse(localStorage.getItem("user") || "{}");
        } catch (_) {
            return {};
        }
    }, []);

    const isAdmin = currentUser.role === "admin" || currentUser.role === "super admin" || currentUser.role === "developer";

    // Feed & stats states
    const [announcements, setAnnouncements] = useState([]);
    const [stats, setStats] = useState({
        total_active: 0,
        pinned_count: 0,
        unacknowledged_count: 0,
        urgent_count: 0,
        archived_count: 0
    });
    const [loading, setLoading] = useState(true);

    // Filters
    const [activeTab, setActiveTab] = useState(() => {
        const t = searchParams.get("tab");
        return ["all", "pinned", "unacknowledged", "archive"].includes(t) ? t : "all";
    }); // 'all', 'pinned', 'unacknowledged', 'archive'
    const [selectedCategory, setSelectedCategory] = useState("all");
    const [selectedPriority, setSelectedPriority] = useState("all");
    const [searchQuery, setSearchQuery] = useState("");

    useEffect(() => {
        const t = searchParams.get("tab");
        if (t && ["all", "pinned", "unacknowledged", "archive"].includes(t)) {
            setActiveTab(t);
        }
    }, [searchParams]);

    // Audience metadata (departments, teams, users for create modal)
    const [audienceTargets, setAudienceTargets] = useState({ departments: [], teams: [], users: [] });

    // Modals & Drawers state
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [announcementToEdit, setAnnouncementToEdit] = useState(null);
    const [viewingAnnouncement, setViewingAnnouncement] = useState(null);
    const [reportingAnnouncementId, setReportingAnnouncementId] = useState(null);
    const [activeCommentAnnouncement, setActiveCommentAnnouncement] = useState(null);
    const [acknowledgingIds, setAcknowledgingIds] = useState(new Set());
    const [expandedCards, setExpandedCards] = useState(new Set());

    // Fetch announcements feed
    const fetchFeed = useCallback(async () => {
        setLoading(true);
        try {
            const params = {
                is_archived: activeTab === "archive",
                only_pinned: activeTab === "pinned",
                only_unacknowledged: activeTab === "unacknowledged",
                category: selectedCategory !== "all" ? selectedCategory : undefined,
                priority: selectedPriority !== "all" ? selectedPriority : undefined,
                search: searchQuery.trim() || undefined
            };

            const [feedRes, statsRes] = await Promise.all([
                getAnnouncements(params),
                getAnnouncementStats()
            ]);

            if (feedRes.data.success) {
                const fetchedList = feedRes.data.announcements || [];
                setAnnouncements(fetchedList);

                // Auto-track delivery/view for any active announcement not yet marked as viewed by current user
                const unviewedIds = fetchedList
                    .filter(a => !a.viewed_by_me)
                    .map(a => a.id);

                if (unviewedIds.length > 0) {
                    recordBatchAnnouncementViews(unviewedIds)
                        .then(() => {
                            setAnnouncements(prev =>
                                prev.map(a =>
                                    unviewedIds.includes(a.id)
                                        ? {
                                              ...a,
                                              viewed_by_me: true,
                                              views_count: (a.views_count || 0) + 1
                                          }
                                        : a
                                )
                            );
                        })
                        .catch(() => {});
                }
            }
            if (statsRes.data.success) {
                setStats(statsRes.data.stats || {});
            }
        } catch (err) {
            console.error("fetchFeed error:", err);
            toast.error("Failed to load announcements feed");
        } finally {
            setLoading(false);
        }
    }, [activeTab, selectedCategory, selectedPriority, searchQuery]);

    // Fetch audience metadata once
    useEffect(() => {
        getAudienceTargets()
            .then(res => {
                if (res.data.success) {
                    setAudienceTargets(res.data.targets);
                }
            })
            .catch(() => {});
    }, []);

    useEffect(() => {
        fetchFeed();
    }, [fetchFeed]);

    // Handle Acknowledgement
    const handleAcknowledge = async (announcementId) => {
        setAcknowledgingIds(prev => new Set(prev).add(announcementId));
        try {
            const res = await acknowledgeAnnouncement(announcementId);
            if (res.data.success) {
                toast.success("Acknowledgement recorded");
                setAnnouncements(prev =>
                    prev.map(a =>
                        a.id === announcementId
                            ? {
                                  ...a,
                                  acknowledged_by_me: true,
                                  my_acknowledged_at: new Date().toISOString(),
                                  acknowledgements_count: (a.acknowledgements_count || 0) + 1
                              }
                            : a
                    )
                );
                setViewingAnnouncement(prev =>
                    prev && prev.id === announcementId
                        ? {
                              ...prev,
                              acknowledged_by_me: true,
                              my_acknowledged_at: new Date().toISOString(),
                              acknowledgements_count: (prev.acknowledgements_count || 0) + 1
                          }
                        : prev
                );
                // Refresh summary stats
                getAnnouncementStats().then(s => s.data.success && setStats(s.data.stats));
            }
        } catch (err) {
            console.error("handleAcknowledge error:", err);
            toast.error(err.response?.data?.message || "Failed to acknowledge");
        } finally {
            setAcknowledgingIds(prev => {
                const next = new Set(prev);
                next.delete(announcementId);
                return next;
            });
        }
    };

    // Toggle Pin
    const handleTogglePin = async (announcement) => {
        try {
            const newPinState = !announcement.is_pinned;
            const res = await togglePinAnnouncement(announcement.id, newPinState);
            if (res.data.success) {
                toast.success(newPinState ? "Announcement pinned to top" : "Announcement unpinned");
                fetchFeed();
            }
        } catch (err) {
            toast.error("Failed to update pin status");
        }
    };

    // Toggle Archive
    const handleToggleArchive = async (announcement) => {
        const actionLabel = announcement.is_archived ? "restore to feed" : "archive";
        if (!window.confirm(`Are you sure you want to ${actionLabel} this announcement?`)) return;

        try {
            const newArchiveState = !announcement.is_archived;
            const res = await toggleArchiveAnnouncement(announcement.id, newArchiveState);
            if (res.data.success) {
                toast.success(newArchiveState ? "Announcement archived" : "Announcement restored to feed");
                fetchFeed();
            }
        } catch (err) {
            toast.error("Failed to update archive status");
        }
    };

    // Delete Announcement
    const handleDeleteAnnouncement = async (id) => {
        if (!window.confirm("Are you sure you want to permanently delete this announcement?")) return;
        try {
            const res = await deleteAnnouncement(id);
            if (res.data.success) {
                toast.success("Announcement deleted");
                setAnnouncements(prev => prev.filter(a => a.id !== id));
                getAnnouncementStats().then(s => s.data.success && setStats(s.data.stats));
            }
        } catch (err) {
            toast.error("Failed to delete announcement");
        }
    };

    // Expand / Collapse long content
    const toggleExpandCard = (id) => {
        setExpandedCards(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else {
                next.add(id);
                // Record view when user expands announcement
                recordAnnouncementView(id)
                    .then(res => {
                        const newCount = res.data?.views_count;
                        setAnnouncements(prevList =>
                            prevList.map(a =>
                                a.id === id
                                    ? {
                                          ...a,
                                          viewed_by_me: true,
                                          views_count: newCount || (a.viewed_by_me ? a.views_count : (a.views_count || 0) + 1)
                                      }
                                    : a
                            )
                        );
                    })
                    .catch(() => {});
            }
            return next;
        });
    };

    // Callback when view is recorded in ViewAnnouncementModal
    const handleViewRecorded = (id, newViewsCount) => {
        setAnnouncements(prev =>
            prev.map(a =>
                a.id === id
                    ? {
                          ...a,
                          viewed_by_me: true,
                          views_count: newViewsCount || (a.viewed_by_me ? a.views_count : (a.views_count || 0) + 1)
                      }
                    : a
            )
        );
    };

    const categories = [
        { id: "all", label: "All Categories" },
        { id: "general", label: "General Notice" },
        { id: "news", label: "Company News" },
        { id: "policy", label: "Policy Change" },
        { id: "emergency", label: "Urgent Alert" },
        { id: "event", label: "Company Event" },
        { id: "maintenance", label: "IT / Maintenance" }
    ];

    const priorityBadge = (priority) => {
        switch (priority) {
            case "urgent":
                return (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-ping"></span>
                        Urgent
                    </span>
                );
            case "high":
                return (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                        High Priority
                    </span>
                );
            case "low":
                return (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-600">
                        Low Priority
                    </span>
                );
            default:
                return (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-blue-50 text-blue-700 border border-blue-200">
                        Normal
                    </span>
                );
        }
    };

    const categoryIcon = (cat) => {
        switch (cat) {
            case "news":
                return "fa-solid fa-newspaper text-blue-500";
            case "policy":
                return "fa-solid fa-scale-balanced text-indigo-500";
            case "emergency":
                return "fa-solid fa-triangle-exclamation text-rose-500";
            case "event":
                return "fa-solid fa-calendar-star text-amber-500";
            case "maintenance":
                return "fa-solid fa-wrench text-teal-500";
            default:
                return "fa-solid fa-bullhorn text-slate-500";
        }
    };

    return (
        <div className="flex-1 flex flex-col min-h-full bg-[#F6F8FB] font-sans antialiased">
            {/* Page Toolbar & Summary Stats */}
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-2 w-full space-y-5">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-100 text-amber-600 flex items-center justify-center text-base shadow-2xs shrink-0">
                            <i className="fa-solid fa-bullhorn"></i>
                        </div>
                        <div>
                            <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight">
                                Company Announcements &amp; News
                            </h1>
                            <p className="text-xs sm:text-sm text-[#5B6573] mt-0.5">
                                High-visibility corporate bulletins, policy releases, and official communications.
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2.5">
                        {(isAdmin || currentUser.can_write_announcements) && (
                            <button
                                type="button"
                                onClick={() => {
                                    setAnnouncementToEdit(null);
                                    setIsCreateModalOpen(true);
                                }}
                                className="inline-flex items-center gap-2 px-4 py-2 bg-[#17365D] hover:bg-[#102642] text-white rounded-xl text-xs font-semibold shadow-xs transition-all cursor-pointer"
                            >
                                <i className="fa-solid fa-plus text-xs"></i>
                                <span>New Announcement</span>
                            </button>
                        )}
                    </div>
                </div>

                {/* Summary Quick Stats */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-2xs">
                        <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#2878C7] flex items-center justify-center text-sm border border-blue-100">
                            <i className="fa-solid fa-newspaper"></i>
                        </div>
                        <div>
                            <div className="text-base font-bold text-[#17212F]">{stats.total_active || 0}</div>
                            <div className="text-[11px] text-[#5B6573] font-medium">Active Notices</div>
                        </div>
                    </div>

                    <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-2xs">
                        <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center text-sm border border-amber-100">
                            <i className="fa-solid fa-thumbtack"></i>
                        </div>
                        <div>
                            <div className="text-base font-bold text-[#17212F]">{stats.pinned_count || 0}</div>
                            <div className="text-[11px] text-[#5B6573] font-medium">Pinned Bulletins</div>
                        </div>
                    </div>

                    <div className={`flex items-center gap-3 p-3.5 rounded-2xl border shadow-2xs transition-all ${
                        stats.unacknowledged_count > 0
                            ? "bg-amber-50/90 border-amber-200"
                            : "bg-white border-slate-200/80"
                    }`}>
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-sm ${
                            stats.unacknowledged_count > 0 ? "bg-amber-500 text-white" : "bg-slate-100 text-slate-600"
                        }`}>
                            <i className="fa-solid fa-signature"></i>
                        </div>
                        <div>
                            <div className="text-base font-bold text-[#17212F]">{stats.unacknowledged_count || 0}</div>
                            <div className="text-[11px] font-medium text-[#5B6573]">
                                Requires Confirmation
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-2xs">
                        <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center text-sm border border-rose-100">
                            <i className="fa-solid fa-triangle-exclamation"></i>
                        </div>
                        <div>
                            <div className="text-base font-bold text-[#17212F]">{stats.urgent_count || 0}</div>
                            <div className="text-[11px] text-[#5B6573] font-medium">Urgent Updates</div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Main Content Area */}
            <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 w-full space-y-6">
                {/* Search & Navigation Filter Bar */}
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                    {/* Filter Tabs */}
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0 bg-white p-1 rounded-xl border border-slate-200/80 shadow-xs">
                        <button
                            type="button"
                            onClick={() => setActiveTab("all")}
                            className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                                activeTab === "all"
                                    ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-xs"
                                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                            }`}
                        >
                            All Announcements
                        </button>

                        <button
                            type="button"
                            onClick={() => setActiveTab("pinned")}
                            className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                                activeTab === "pinned"
                                    ? "bg-gradient-to-r from-blue-600 to-[#0056cf] text-white shadow-xs"
                                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                            }`}
                        >
                            <i className="fa-solid fa-thumbtack text-[10px]"></i>
                            Pinned ({stats.pinned_count || 0})
                        </button>

                        <button
                            type="button"
                            onClick={() => setActiveTab("unacknowledged")}
                            className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                                activeTab === "unacknowledged"
                                    ? "bg-amber-600 text-white shadow-xs"
                                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                            }`}
                        >
                            <i className="fa-solid fa-signature text-[10px]"></i>
                            Needs Acknowledgement
                            {stats.unacknowledged_count > 0 && (
                                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                                    activeTab === "unacknowledged" ? "bg-white text-amber-700" : "bg-amber-100 text-amber-700"
                                }`}>
                                    {stats.unacknowledged_count}
                                </span>
                            )}
                        </button>

                        <button
                            type="button"
                            onClick={() => setActiveTab("archive")}
                            className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                                activeTab === "archive"
                                    ? "bg-slate-800 text-white shadow-xs"
                                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                            }`}
                        >
                            <i className="fa-solid fa-box-archive text-[10px]"></i>
                            Archive ({stats.archived_count || 0})
                        </button>
                    </div>

                    {/* Search & Category Dropdowns */}
                    <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                        <select
                            value={selectedCategory}
                            onChange={(e) => setSelectedCategory(e.target.value)}
                            className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#0056cf] text-slate-700 font-medium"
                        >
                            {categories.map(c => (
                                <option key={c.id} value={c.id}>{c.label}</option>
                            ))}
                        </select>

                        <select
                            value={selectedPriority}
                            onChange={(e) => setSelectedPriority(e.target.value)}
                            className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#0056cf] text-slate-700 font-medium"
                        >
                            <option value="all">All Priorities</option>
                            <option value="urgent">Urgent</option>
                            <option value="high">High</option>
                            <option value="normal">Normal</option>
                            <option value="low">Low</option>
                        </select>

                        <div className="relative flex-1 sm:w-56">
                            <i className="fa-solid fa-magnifying-glass absolute left-3 top-2.5 text-slate-400 text-xs"></i>
                            <input
                                type="text"
                                placeholder="Search announcements..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#0056cf]"
                            />
                        </div>
                    </div>
                </div>

                {/* Announcement Cards Feed */}
                {loading ? (
                    <div className="py-24 text-center space-y-3">
                        <div className="animate-spin w-8 h-8 border-3 border-[#0056cf] border-t-transparent rounded-full mx-auto"></div>
                        <p className="text-xs text-slate-500 font-medium">Loading company announcements...</p>
                    </div>
                ) : announcements.length === 0 ? (
                    <div className="p-16 text-center bg-white rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
                        <div className="w-14 h-14 rounded-full bg-blue-50 text-[#0056cf] flex items-center justify-center mx-auto text-xl">
                            <i className="fa-solid fa-bullhorn"></i>
                        </div>
                        <h3 className="text-sm font-bold text-slate-800">No Announcements Found</h3>
                        <p className="text-xs text-slate-500 max-w-sm mx-auto">
                            {activeTab === "archive"
                                ? "There are no archived announcements."
                                : activeTab === "unacknowledged"
                                    ? "Great job! You have acknowledged all required announcements."
                                    : "There are currently no active announcements matching your filters."}
                        </p>
                    </div>
                ) : (
                    <div className="space-y-4">
                        {announcements.map((a) => {
                            const isExpanded = expandedCards.has(a.id);
                            const canManage = isAdmin || a.created_by === currentUser.id;
                            const isAcknowledging = acknowledgingIds.has(a.id);
                            const cat = getCategoryTheme(a.category);

                            return (
                                <article
                                    key={a.id}
                                    className={`relative overflow-hidden p-5 sm:p-6 rounded-2xl bg-white border transition-all duration-200 shadow-xs hover:shadow-md ${cat.card.hoverBorder} ${
                                        a.is_pinned
                                            ? "border-blue-200/90 ring-1 ring-blue-500/20"
                                            : a.priority === "urgent"
                                                ? "border-rose-200/80"
                                                : "border-slate-200/80"
                                    }`}
                                >
                                    {/* Top Category Accent Strip */}
                                    <div className={`absolute top-0 left-0 right-0 h-1 ${cat.card.accentBar}`} />

                                    {/* Top Card Row */}
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-slate-100">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            {a.is_pinned && (
                                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                                    <i className="fa-solid fa-thumbtack text-[9px]"></i> Pinned
                                                </span>
                                            )}
                                            {priorityBadge(a.priority)}
                                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${cat.card.badge}`}>
                                                <i className={`${cat.icon} text-[10px]`}></i>
                                                <span>{cat.label}</span>
                                            </span>

                                            {/* Audience Tag */}
                                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-50 border border-slate-200/60 text-slate-500">
                                                <i className="fa-solid fa-users text-[10px]"></i>
                                                {a.target_type === "company"
                                                    ? "Entire Company"
                                                    : a.target_type === "department"
                                                        ? `${a.target_ids?.length || 0} Departments`
                                                        : a.target_type === "team"
                                                            ? `${a.target_ids?.length || 0} Teams`
                                                            : `${a.target_ids?.length || 0} Selected Users`}
                                            </span>
                                        </div>

                                        <div className="flex items-center gap-3 text-xs text-slate-400">
                                            {a.expires_at && (
                                                <span className="text-[11px] text-amber-600 flex items-center gap-1">
                                                    <i className="fa-regular fa-clock"></i>
                                                    Expires: {new Date(a.expires_at).toLocaleDateString()}
                                                </span>
                                            )}
                                            <span>
                                                {new Date(a.publish_at).toLocaleDateString([], {
                                                    month: "short",
                                                    day: "numeric",
                                                    year: "numeric"
                                                })}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Author & Announcement Title */}
                                    <div className="pt-3.5 space-y-2">
                                        <div className="flex items-center justify-between gap-3">
                                            <h2 
                                                onClick={() => setViewingAnnouncement(a)}
                                                className="text-base sm:text-lg font-bold text-slate-900 hover:text-[#0056cf] transition-colors leading-snug cursor-pointer group flex items-center gap-2"
                                                title="Click to view full notice"
                                            >
                                                <span>{a.title}</span>
                                                <i className="fa-solid fa-arrow-up-right-from-square text-[11px] text-slate-300 group-hover:text-[#0056cf] transition-colors"></i>
                                            </h2>
                                        </div>

                                        <div className="flex items-center gap-2 text-xs text-slate-500">
                                            <div className="w-5 h-5 rounded-full bg-blue-100 text-[#0056cf] flex items-center justify-center font-bold text-[10px]">
                                                {(a.creator_name || "U").charAt(0).toUpperCase()}
                                            </div>
                                            <span className="font-medium text-slate-700">{a.creator_name}</span>
                                            <span>•</span>
                                            <span className="capitalize text-slate-400">{a.creator_role || "Staff"}</span>
                                        </div>

                                        {/* Optional highlight summary */}
                                        {a.summary && (
                                            <p className="text-xs font-medium text-slate-600 bg-slate-50/80 border-l-2 border-[#0056cf] pl-3 py-1.5 rounded-r-lg">
                                                {a.summary}
                                            </p>
                                        )}

                                        {/* Content with Expand / Collapse */}
                                        <div className="text-xs sm:text-sm text-slate-700 whitespace-pre-wrap leading-relaxed pt-1">
                                            {isExpanded || a.content.length <= 280 ? (
                                                a.content
                                            ) : (
                                                <>
                                                    {a.content.slice(0, 280)}...
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleExpandCard(a.id)}
                                                        className="text-[#0056cf] hover:underline font-semibold ml-1 cursor-pointer"
                                                    >
                                                        Read more
                                                    </button>
                                                </>
                                            )}
                                        </div>

                                        <div className="flex items-center gap-3 pt-1">
                                            {isExpanded && a.content.length > 280 && (
                                                <button
                                                    type="button"
                                                    onClick={() => toggleExpandCard(a.id)}
                                                    className="text-xs text-slate-400 hover:text-slate-600 cursor-pointer font-medium"
                                                >
                                                    Show less
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => setViewingAnnouncement(a)}
                                                className="text-xs text-[#0056cf] hover:underline font-semibold cursor-pointer inline-flex items-center gap-1"
                                            >
                                                <span>View details</span>
                                                <i className="fa-solid fa-chevron-right text-[9px]"></i>
                                            </button>
                                        </div>
                                    </div>

                                    {/* Attachments Section */}
                                    {a.attachments && a.attachments.length > 0 && (
                                        <div className="pt-3 border-t border-slate-100 mt-4 space-y-1.5">
                                            <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                                                <i className="fa-solid fa-paperclip text-slate-400"></i>
                                                Attachments ({a.attachments.length})
                                            </div>
                                            <div className="flex flex-wrap gap-2">
                                                {a.attachments.map((file, idx) => (
                                                    <a
                                                        key={idx}
                                                        href={file.url}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        download
                                                        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700 font-medium transition-colors"
                                                    >
                                                        <i className="fa-solid fa-file-arrow-down text-[#0056cf]"></i>
                                                        <span className="truncate max-w-[180px]">{file.name}</span>
                                                        {file.size && (
                                                            <span className="text-[10px] text-slate-400">
                                                                ({Math.round(file.size / 1024)} KB)
                                                            </span>
                                                        )}
                                                    </a>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {/* Acknowledgement Action Box */}
                                    {a.requires_acknowledgement && (
                                        <div className="mt-4 pt-3 border-t border-slate-100">
                                            {Number(a.created_by) === Number(currentUser.id) ? (
                                                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                                                    <div className="flex items-center gap-2">
                                                        <i className="fa-solid fa-feather text-[#0056cf] text-sm"></i>
                                                        <span>You authored this notice. Acknowledgement is required only from targeted employees.</span>
                                                    </div>
                                                    <span className="text-[11px] text-slate-500 font-semibold bg-slate-200/70 px-2.5 py-0.5 rounded-full">
                                                        Author
                                                    </span>
                                                </div>
                                            ) : a.acknowledged_by_me ? (
                                                <div className="flex items-center justify-between p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-800">
                                                    <div className="flex items-center gap-2 font-medium">
                                                        <i className="fa-solid fa-circle-check text-emerald-600 text-sm"></i>
                                                        <span>
                                                            You acknowledged this announcement on{" "}
                                                            {new Date(a.my_acknowledged_at).toLocaleDateString([], {
                                                                month: "short",
                                                                day: "numeric",
                                                                hour: "2-digit",
                                                                minute: "2-digit"
                                                            })}
                                                        </span>
                                                    </div>
                                                    <span className="text-[11px] text-emerald-700 font-semibold bg-emerald-100 px-2 py-0.5 rounded-full">
                                                        Confirmed
                                                    </span>
                                                </div>
                                            ) : (
                                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-amber-50/80 border border-amber-200">
                                                    <div className="flex items-start gap-2.5">
                                                        <i className="fa-solid fa-signature text-amber-600 text-base mt-0.5"></i>
                                                        <div>
                                                            <div className="text-xs font-bold text-amber-900">
                                                                Confirmation Required
                                                            </div>
                                                            <div className="text-xs text-amber-800 mt-0.5">
                                                                {a.acknowledgement_prompt ||
                                                                    "Please confirm you have read and understood this notice."}
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleAcknowledge(a.id)}
                                                        disabled={isAcknowledging}
                                                        className="px-4 py-2 bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 text-white rounded-xl text-xs font-semibold shadow-xs transition-all cursor-pointer disabled:opacity-50 shrink-0 flex items-center justify-center gap-1.5"
                                                    >
                                                        {isAcknowledging ? (
                                                            <>
                                                                <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                                                                <span>Confirming...</span>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <i className="fa-solid fa-check text-xs"></i>
                                                                <span>I Acknowledge</span>
                                                            </>
                                                        )}
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Footer Engagement and Governance Bar */}
                                    <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
                                        <div className="flex items-center gap-3 text-slate-500">
                                            {/* Views */}
                                            <span className="flex items-center gap-1.5" title="Delivery and view count">
                                                <i className="fa-regular fa-eye text-slate-400"></i>
                                                <span>{a.views_count || 0} views</span>
                                            </span>

                                            {/* Acknowledgements */}
                                            {a.requires_acknowledgement && (
                                                <button
                                                    type="button"
                                                    onClick={() => canManage && setReportingAnnouncementId(a.id)}
                                                    disabled={!canManage}
                                                    className={`flex items-center gap-1.5 transition-colors ${
                                                        canManage
                                                            ? "text-[#0056cf] hover:underline cursor-pointer"
                                                            : "text-slate-500 cursor-default"
                                                    }`}
                                                    title={canManage ? "Click to view full acknowledgement roster" : ""}
                                                >
                                                    <i className="fa-solid fa-signature text-emerald-600"></i>
                                                    <span>{a.acknowledgements_count || 0} acknowledged</span>
                                                    {canManage && <i className="fa-solid fa-arrow-up-right-from-square text-[10px]"></i>}
                                                </button>
                                            )}

                                            {/* Comments Toggle */}
                                            <button
                                                type="button"
                                                onClick={() => setActiveCommentAnnouncement(a)}
                                                className="flex items-center gap-1.5 text-slate-600 hover:text-[#0056cf] transition-colors cursor-pointer"
                                            >
                                                <i className="fa-regular fa-comment text-slate-400"></i>
                                                <span>{a.comments_count || 0} questions &amp; comments</span>
                                            </button>
                                        </div>

                                        {/* Admin & Creator Actions */}
                                        {canManage && (
                                            <div className="flex items-center gap-1.5">
                                                {/* Acknowledgement Report */}
                                                {a.requires_acknowledgement && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setReportingAnnouncementId(a.id)}
                                                        className="px-2.5 py-1 text-[11px] font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shadow-xs cursor-pointer"
                                                        title="View audit acknowledgement report"
                                                    >
                                                        <i className="fa-solid fa-chart-pie text-emerald-600 mr-1"></i>
                                                        Report
                                                    </button>
                                                )}

                                                {/* Pin Toggle */}
                                                {isAdmin && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleTogglePin(a)}
                                                        className={`px-2.5 py-1 text-[11px] font-medium rounded-lg border shadow-xs transition-colors cursor-pointer ${
                                                            a.is_pinned
                                                                ? "bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100"
                                                                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                                                        }`}
                                                        title={a.is_pinned ? "Unpin notice" : "Pin notice to top"}
                                                    >
                                                        <i className="fa-solid fa-thumbtack mr-1"></i>
                                                        {a.is_pinned ? "Unpin" : "Pin"}
                                                    </button>
                                                )}

                                                {/* Edit */}
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setAnnouncementToEdit(a);
                                                        setIsCreateModalOpen(true);
                                                    }}
                                                    className="px-2.5 py-1 text-[11px] font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shadow-xs cursor-pointer"
                                                    title="Edit announcement"
                                                >
                                                    <i className="fa-solid fa-pen-to-square text-blue-500 mr-1"></i>
                                                    Edit
                                                </button>

                                                {/* Archive */}
                                                <button
                                                    type="button"
                                                    onClick={() => handleToggleArchive(a)}
                                                    className="px-2.5 py-1 text-[11px] font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shadow-xs cursor-pointer"
                                                    title={a.is_archived ? "Restore to live feed" : "Archive announcement"}
                                                >
                                                    <i className="fa-solid fa-box-archive text-slate-500 mr-1"></i>
                                                    {a.is_archived ? "Restore" : "Archive"}
                                                </button>

                                                {/* Delete */}
                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteAnnouncement(a.id)}
                                                    className="px-2 py-1 text-[11px] font-medium rounded-lg text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                                                    title="Permanently delete announcement"
                                                >
                                                    <i className="fa-regular fa-trash-can"></i>
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </article>
                            );
                        })}
                    </div>
                )}
            </main>

            {/* Create & Edit Modal */}
            <CreateAnnouncementModal
                isOpen={isCreateModalOpen}
                onClose={() => {
                    setIsCreateModalOpen(false);
                    setAnnouncementToEdit(null);
                }}
                onSaved={() => {
                    fetchFeed();
                }}
                announcementToEdit={announcementToEdit}
                audienceTargets={audienceTargets}
            />

            {/* View Full Announcement Modal */}
            {viewingAnnouncement && (
                <ViewAnnouncementModal
                    announcement={viewingAnnouncement}
                    onClose={() => setViewingAnnouncement(null)}
                    onAcknowledge={handleAcknowledge}
                    isAcknowledging={acknowledgingIds.has(viewingAnnouncement.id)}
                    onOpenComments={(ann) => setActiveCommentAnnouncement(ann)}
                    onOpenReport={(id) => setReportingAnnouncementId(id)}
                    isAdmin={isAdmin}
                    currentUser={currentUser}
                    onTogglePin={handleTogglePin}
                    onToggleArchive={handleToggleArchive}
                    onEdit={(ann) => {
                        setAnnouncementToEdit(ann);
                        setIsCreateModalOpen(true);
                    }}
                    onViewRecorded={handleViewRecorded}
                />
            )}

            {/* Acknowledgement Report Modal */}
            {reportingAnnouncementId && (
                <AcknowledgementReportModal
                    announcementId={reportingAnnouncementId}
                    onClose={() => setReportingAnnouncementId(null)}
                />
            )}

            {/* Comments & Questions Drawer */}
            {activeCommentAnnouncement && (
                <AnnouncementCommentsDrawer
                    announcementId={activeCommentAnnouncement.id}
                    announcementTitle={activeCommentAnnouncement.title}
                    allowComments={activeCommentAnnouncement.allow_comments}
                    isOpen={Boolean(activeCommentAnnouncement)}
                    onClose={() => setActiveCommentAnnouncement(null)}
                    currentUser={currentUser}
                />
            )}
        </div>
    );
}
