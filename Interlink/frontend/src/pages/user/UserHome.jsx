import React, { useMemo, useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { usePermission } from "../../context/PermissionContext";
import { getAnnouncements, acknowledgeAnnouncement } from "../../api/announcementApi";
import { getPollStats } from "../../api/pollApi";
import ViewAnnouncementModal from "../announcements/ViewAnnouncementModal";
import { getCategoryTheme } from "../../utils/announcementColors";

export default function UserHome() {
    const navigate = useNavigate();
    const { hasPermission, hasModule } = usePermission();
    const user = useMemo(() => JSON.parse(localStorage.getItem("user") || "{}"), []);
    const isDeveloper = user.role === "developer" || user.role === "super_admin" || user.role === "super admin";
    const isAdmin = (user.role === "admin" || user.role === "super admin") && !isDeveloper;
    const canAnnouncements = hasModule("announcements");
    const canPolls = hasModule("polls");

    const [recentAnnouncements, setRecentAnnouncements] = useState([]);
    const [unacknowledgedCount, setUnacknowledgedCount] = useState(0);
    const [pendingPollsCount, setPendingPollsCount] = useState(0);
    const [selectedAnnouncement, setSelectedAnnouncement] = useState(null);
    const [isAcknowledging, setIsAcknowledging] = useState(false);

    const loadAnnouncements = useCallback(() => {
        if (canAnnouncements) {
            getAnnouncements({ is_archived: false })
                .then(res => {
                    if (res.data.success) {
                        const list = res.data.announcements || [];
                        setRecentAnnouncements(list.slice(0, 4));
                        const unack = list.filter(a => a.requires_acknowledgement && !a.acknowledged_by_me && Number(a.created_by) !== Number(user.id)).length;
                        setUnacknowledgedCount(unack);
                    }
                })
                .catch(() => {});
        }

        if (canPolls) {
            getPollStats()
                .then(res => {
                    if (res.data?.success && res.data.stats) {
                        setPendingPollsCount(res.data.stats.pending_my_response || 0);
                    }
                })
                .catch(() => {});
        }
    }, [canAnnouncements, canPolls, user.id]);

    useEffect(() => {
        if (isDeveloper) {
            navigate("/developer", { replace: true });
            return;
        }

        loadAnnouncements();
    }, [isDeveloper, navigate, loadAnnouncements]);

    const handleAcknowledge = async (announcementId) => {
        setIsAcknowledging(true);
        try {
            const res = await acknowledgeAnnouncement(announcementId);
            if (res.data.success) {
                toast.success("Acknowledgement recorded");
                setRecentAnnouncements(prev =>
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
                setSelectedAnnouncement(prev =>
                    prev && prev.id === announcementId
                        ? {
                              ...prev,
                              acknowledged_by_me: true,
                              my_acknowledged_at: new Date().toISOString(),
                              acknowledgements_count: (prev.acknowledgements_count || 0) + 1
                          }
                        : prev
                );
                setUnacknowledgedCount(prev => Math.max(0, prev - 1));
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to acknowledge");
        } finally {
            setIsAcknowledging(false);
        }
    };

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
                        Low
                    </span>
                );
            default:
                return (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-blue-50 text-blue-700 border border-blue-200">
                        Notice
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

    const canManageUsers = isAdmin || hasPermission("user_master", "read");
    const canManageRoles = isAdmin || hasPermission("user_type", "read");
    const canViewReport = isAdmin || hasPermission("activity_report", "read");
    const canReadExpenses = hasModule("expenses") && (isAdmin || hasPermission("expenses", "read"));

    return (
        <div className="w-full max-w-7xl mx-auto py-8 sm:py-10 px-4 sm:px-6 lg:px-8">
            {/* Welcome Banner */}
            <div className="relative overflow-hidden bg-gradient-to-r from-[#0052cc] to-[#0a2540] rounded-3xl p-8 sm:p-12 shadow-xl text-white mb-10 transition-all hover:shadow-2xl">
                <div className="absolute top-0 right-0 -mr-16 -mt-16 w-64 h-64 bg-white/5 rounded-full blur-3xl pointer-events-none" />
                <div className="absolute bottom-0 left-0 -ml-16 -mb-16 w-48 h-48 bg-blue-500/10 rounded-full blur-2xl pointer-events-none" />
                
                <div className="relative z-10 max-w-2xl">
                    <span className="inline-flex items-center px-3.5 py-1 rounded-full text-xs font-semibold bg-white/10 text-sky-200 border border-white/10 mb-4 backdrop-blur-sm">
                        Platform Status: Active
                    </span>
                    <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight mb-2">
                        Welcome back, {user.name || "User"}!
                    </h1>
                    <p className="text-sky-100 text-sm sm:text-base leading-relaxed">
                        Access the Interlink enterprise management suite. Use the sidebar navigation on the left or the quick action cards below to manage accounts, configure roles, and inspect security logs.
                    </p>
                </div>
            </div>

            {/* Unacknowledged Announcements Alert */}
            {canAnnouncements && unacknowledgedCount > 0 && (
                <div className="mb-8 p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs animate-in fade-in">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 text-base shadow-sm">
                            <i className="fa-solid fa-signature"></i>
                        </div>
                        <div>
                            <div className="text-xs font-bold text-amber-900">
                                {unacknowledgedCount} Announcement{unacknowledgedCount > 1 ? "s" : ""} Require Your Confirmation
                            </div>
                            <div className="text-xs text-amber-700">
                                Please review and confirm reading official corporate policy or urgent updates.
                            </div>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => navigate("/announcements")}
                        className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors shrink-0 cursor-pointer flex items-center gap-2"
                    >
                        <span>Review &amp; Confirm</span>
                        <i className="fa-solid fa-arrow-right text-[10px]"></i>
                    </button>
                </div>
            )}

            {/* Pending Polls & Surveys Alert */}
            {canPolls && pendingPollsCount > 0 && (
                <div className="mb-8 p-4 rounded-2xl bg-teal-50 border border-teal-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs animate-in fade-in">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0 text-base shadow-sm">
                            <i className="fa-solid fa-square-poll-vertical"></i>
                        </div>
                        <div>
                            <div className="text-xs font-bold text-teal-900">
                                {pendingPollsCount} Active Poll{pendingPollsCount > 1 ? "s" : ""} &amp; Survey{pendingPollsCount > 1 ? "s" : ""} Awaiting Your Voice
                            </div>
                            <div className="text-xs text-teal-700">
                                Share your thoughts on team proposals, workplace culture, or participate in rapid pulse votes.
                            </div>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => navigate("/polls")}
                        className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors shrink-0 cursor-pointer flex items-center gap-2"
                    >
                        <span>Take Survey</span>
                        <i className="fa-solid fa-arrow-right text-[10px]"></i>
                    </button>
                </div>
            )}

            {/* Official Announcements & News Widget */}
            {canAnnouncements && (
            <div className="mb-10">
                <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-amber-500 to-orange-500 text-white flex items-center justify-center text-sm shadow-sm shadow-amber-500/20">
                            <i className="fa-solid fa-bullhorn"></i>
                        </div>
                        <div>
                            <h2 className="text-base sm:text-lg font-bold text-slate-800">
                                Company Announcements &amp; News
                            </h2>
                            <p className="text-xs text-slate-500">
                                Official updates, bulletins, and corporate notices targeted for you
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => navigate("/announcements")}
                        className="text-xs font-semibold text-[#0056cf] hover:underline flex items-center gap-1.5 cursor-pointer bg-blue-50/60 hover:bg-blue-50 px-3 py-1.5 rounded-xl border border-blue-100 transition-colors"
                    >
                        <span>View All Feed</span>
                        <i className="fa-solid fa-arrow-right text-[10px]"></i>
                    </button>
                </div>

                {recentAnnouncements.length === 0 ? (
                    <div className="p-6 rounded-2xl border border-slate-200 bg-white text-center text-xs text-slate-400">
                        No active announcements published for your team or department right now.
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                        {recentAnnouncements.map((a) => {
                            const cat = getCategoryTheme(a.category);
                            return (
                                <div
                                    key={a.id}
                                    onClick={() => setSelectedAnnouncement(a)}
                                    className={`group relative flex flex-col justify-between p-5 rounded-2xl border border-slate-200 bg-white ${cat.card.hoverBorder} transition-all duration-300 cursor-pointer hover:-translate-y-1 overflow-hidden shadow-xs`}
                                >
                                    {/* Top Category Color Accent Strip */}
                                    <div className={`absolute top-0 left-0 right-0 h-1.5 ${cat.card.accentBar}`} />

                                    <div className="space-y-3 pt-0.5">
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                {/* Distinct Category Badge */}
                                                <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${cat.card.badge}`}>
                                                    <i className={`${cat.icon} text-[10px]`}></i>
                                                    <span>{cat.label}</span>
                                                </span>
                                                {priorityBadge(a.priority)}
                                                {a.is_pinned && (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                                        <i className="fa-solid fa-thumbtack text-[9px]"></i>
                                                        Pinned
                                                    </span>
                                                )}
                                            </div>

                                            <span className="text-[11px] text-slate-400 shrink-0">
                                                {new Date(a.publish_at).toLocaleDateString([], {
                                                    month: "short",
                                                    day: "numeric"
                                                })}
                                            </span>
                                        </div>

                                        <h3 className="text-sm sm:text-base font-bold text-slate-900 group-hover:text-slate-950 transition-colors line-clamp-2 leading-snug">
                                            {a.title}
                                        </h3>

                                        <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                                            {a.summary || a.content}
                                        </p>
                                    </div>

                                    <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                                        <div className="flex items-center gap-1.5">
                                            <div className={`w-5 h-5 rounded-full flex items-center justify-center font-bold text-[9px] ${cat.card.iconBox}`}>
                                                {(a.creator_name || "U").charAt(0).toUpperCase()}
                                            </div>
                                            <span className="truncate max-w-[100px] text-slate-600 font-medium">{a.creator_name}</span>
                                        </div>

                                        <div>
                                            {a.requires_acknowledgement ? (
                                                Number(a.created_by) === Number(user.id) ? (
                                                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full">
                                                        <i className="fa-solid fa-feather text-[9px] text-[#0056cf]"></i>
                                                        Author
                                                    </span>
                                                ) : a.acknowledged_by_me ? (
                                                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                                                        <i className="fa-solid fa-check text-[9px]"></i>
                                                        Confirmed
                                                    </span>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleAcknowledge(a.id);
                                                        }}
                                                        disabled={isAcknowledging}
                                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-100 hover:bg-amber-200 px-2.5 py-0.5 rounded-full transition-colors cursor-pointer shadow-xs"
                                                    >
                                                        <i className="fa-solid fa-signature text-[10px]"></i>
                                                        Confirm Now
                                                    </button>
                                                )
                                            ) : (
                                                <span className={`text-[11px] font-semibold group-hover:translate-x-0.5 transition-transform flex items-center gap-1 ${cat.card.linkText}`}>
                                                    Read Notice
                                                    <i className="fa-solid fa-arrow-right text-[9px]"></i>
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
            )}

            {/* Quick Action Cards Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                    {/* Profile Card */}
                    <div 
                        onClick={() => navigate("/profile")}
                        className="group relative flex flex-col justify-between p-6 rounded-2xl border border-slate-200 bg-white hover:border-blue-200 hover:shadow-lg hover:shadow-blue-500/5 transition-all duration-300 cursor-pointer hover:-translate-y-1 overflow-hidden"
                    >
                        <div className="absolute top-0 left-0 w-full h-1 bg-transparent group-hover:bg-gradient-to-r group-hover:from-blue-500 group-hover:to-sky-500 transition-all duration-300" />
                        <div>
                            <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                                <i className="fa-solid fa-user-gear text-blue-600 text-lg"></i>
                            </div>
                            <h3 className="text-lg font-bold text-slate-800 mb-2 group-hover:text-blue-700 transition-colors">
                                Your Profile
                            </h3>
                            <p className="text-slate-500 text-xs leading-relaxed">
                                Review your personal details, credentials, permissions, and active device details.
                            </p>
                        </div>
                        <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
                            <span>Manage Profile</span>
                            <span className="text-blue-600 font-bold group-hover:translate-x-1.5 transition-transform flex items-center gap-1">
                                View Profile
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-3.5 h-3.5">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3" />
                                </svg>
                            </span>
                        </div>
                    </div>

                    {/* Announcements & News Card */}
                    {canAnnouncements && (
                    <div 
                        onClick={() => navigate("/announcements")}
                        className="group relative flex flex-col justify-between p-6 rounded-2xl border border-slate-200 bg-white hover:border-amber-200 hover:shadow-lg hover:shadow-amber-500/5 transition-all duration-300 cursor-pointer hover:-translate-y-1 overflow-hidden"
                    >
                        <div className="absolute top-0 left-0 w-full h-1 bg-transparent group-hover:bg-gradient-to-r group-hover:from-amber-500 group-hover:to-orange-500 transition-all duration-300" />
                        <div>
                            <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-100 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                                <i className="fa-solid fa-bullhorn text-amber-600 text-lg"></i>
                            </div>
                            <h3 className="text-lg font-bold text-slate-800 mb-2 group-hover:text-amber-700 transition-colors">
                                Company Announcements
                            </h3>
                            <p className="text-slate-500 text-xs leading-relaxed">
                                Official company broadcasts, urgent bulletins, policy revisions, and team acknowledgements.
                            </p>
                        </div>
                        <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
                            <span>Read Bulletins</span>
                            <span className="text-amber-600 font-bold group-hover:translate-x-1.5 transition-transform flex items-center gap-1">
                                Open Feed
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-3.5 h-3.5">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3" />
                                </svg>
                            </span>
                        </div>
                    </div>
                    )}

                    {/* Polls & Surveys Card */}
                    {canPolls && (
                    <div 
                        onClick={() => navigate("/polls")}
                        className="group relative flex flex-col justify-between p-6 rounded-2xl border border-slate-200 bg-white hover:border-teal-200 hover:shadow-lg hover:shadow-teal-500/5 transition-all duration-300 cursor-pointer hover:-translate-y-1 overflow-hidden"
                    >
                        <div className="absolute top-0 left-0 w-full h-1 bg-transparent group-hover:bg-gradient-to-r group-hover:from-teal-500 group-hover:to-emerald-500 transition-all duration-300" />
                        <div>
                            <div className="w-12 h-12 rounded-xl bg-teal-50 border border-teal-100 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                                <i className="fa-solid fa-square-poll-vertical text-teal-600 text-lg"></i>
                            </div>
                            <h3 className="text-lg font-bold text-slate-800 mb-2 group-hover:text-teal-700 transition-colors">
                                Polls &amp; Surveys
                            </h3>
                            <p className="text-slate-500 text-xs leading-relaxed">
                                Vote on workplace proposals, submit feedback surveys, and inspect anonymous aggregate results.
                            </p>
                        </div>
                        <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
                            <span>Participate &amp; Vote</span>
                            <span className="text-teal-600 font-bold group-hover:translate-x-1.5 transition-transform flex items-center gap-1">
                                Open Hub
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-3.5 h-3.5">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3" />
                                </svg>
                            </span>
                        </div>
                    </div>
                    )}

                    {/* User Master Card */}
                    {canManageUsers && (
                        <div 
                            onClick={() => navigate("/admin/dashboard")}
                            className="group relative flex flex-col justify-between p-6 rounded-2xl border border-slate-200 bg-white hover:border-emerald-200 hover:shadow-lg hover:shadow-emerald-500/5 transition-all duration-300 cursor-pointer hover:-translate-y-1 overflow-hidden"
                        >
                            <div className="absolute top-0 left-0 w-full h-1 bg-transparent group-hover:bg-gradient-to-r group-hover:from-emerald-500 group-hover:to-teal-500 transition-all duration-300" />
                            <div>
                                <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                                    <i className="fa-solid fa-users-gear text-emerald-600 text-lg"></i>
                                </div>
                                <h3 className="text-lg font-bold text-slate-800 mb-2 group-hover:text-emerald-700 transition-colors">
                                    User Master
                                </h3>
                                <p className="text-slate-500 text-xs leading-relaxed">
                                    Manage member accounts, toggle active/inactive status, approve new logins, and authorize devices.
                                </p>
                            </div>
                            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
                                <span>Manage Users</span>
                                <span className="text-emerald-600 font-bold group-hover:translate-x-1.5 transition-transform flex items-center gap-1">
                                    Open Master
                                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-3.5 h-3.5">
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3" />
                                    </svg>
                                </span>
                            </div>
                        </div>
                    )}

                    {/* User Type Master Card */}
                    {canManageRoles && (
                        <div 
                            onClick={() => navigate("/admin/user-types")}
                            className="group relative flex flex-col justify-between p-6 rounded-2xl border border-slate-200 bg-white hover:border-violet-200 hover:shadow-lg hover:shadow-violet-500/5 transition-all duration-300 cursor-pointer hover:-translate-y-1 overflow-hidden"
                        >
                            <div className="absolute top-0 left-0 w-full h-1 bg-transparent group-hover:bg-gradient-to-r group-hover:from-violet-500 group-hover:to-purple-500 transition-all duration-300" />
                            <div>
                                <div className="w-12 h-12 rounded-xl bg-violet-50 border border-violet-100 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                                    <i className="fa-solid fa-user-shield text-violet-600 text-lg"></i>
                                </div>
                                <h3 className="text-lg font-bold text-slate-800 mb-2 group-hover:text-violet-700 transition-colors">
                                    User Types Master
                                </h3>
                                <p className="text-slate-500 text-xs leading-relaxed">
                                    Define administrative and worker groups, and customize read/write access permissions.
                                </p>
                            </div>
                            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
                                <span>Manage User Groups</span>
                                <span className="text-violet-600 font-bold group-hover:translate-x-1.5 transition-transform flex items-center gap-1">
                                    Open Master
                                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-3.5 h-3.5">
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3" />
                                    </svg>
                                </span>
                            </div>
                        </div>
                    )}

                    {/* Activity Report Card */}
                    {canViewReport && (
                        <div 
                            onClick={() => navigate("/admin/report")}
                            className="group relative flex flex-col justify-between p-6 rounded-2xl border border-slate-200 bg-white hover:border-indigo-200 hover:shadow-lg hover:shadow-indigo-500/5 transition-all duration-300 cursor-pointer hover:-translate-y-1 overflow-hidden"
                        >
                            <div className="absolute top-0 left-0 w-full h-1 bg-transparent group-hover:bg-gradient-to-r group-hover:from-indigo-500 group-hover:to-blue-500 transition-all duration-300" />
                            <div>
                                <div className="w-12 h-12 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                                    <i className="fa-solid fa-list-check text-indigo-600 text-lg"></i>
                                </div>
                                <h3 className="text-lg font-bold text-slate-800 mb-2 group-hover:text-indigo-700 transition-colors">
                                    Activity Report
                                </h3>
                                <p className="text-slate-500 text-xs leading-relaxed">
                                    Inspect system audit logs, tracking who modified what details and when the changes occurred.
                                </p>
                            </div>
                            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
                                <span>Inspect Logs</span>
                                <span className="text-indigo-600 font-bold group-hover:translate-x-1.5 transition-transform flex items-center gap-1">
                                    View Report
                                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-3.5 h-3.5">
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3" />
                                    </svg>
                                </span>
                            </div>
                        </div>
                    )}

                    {/* Expenses & Reimbursements Card */}
                    {canReadExpenses && (
                        <div
                            onClick={() => navigate("/expenses")}
                            className="group relative flex flex-col justify-between p-6 rounded-2xl border border-slate-200 bg-white hover:border-blue-200 hover:shadow-lg hover:shadow-blue-500/5 transition-all duration-300 cursor-pointer hover:-translate-y-1 overflow-hidden"
                        >
                            <div className="absolute top-0 left-0 w-full h-1 bg-transparent group-hover:bg-gradient-to-r group-hover:from-blue-600 group-hover:to-emerald-500 transition-all duration-300" />
                            <div>
                                <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                                    <i className="fa-solid fa-receipt text-blue-600 text-lg"></i>
                                </div>
                                <h3 className="text-lg font-bold text-slate-800 mb-2 group-hover:text-blue-700 transition-colors">
                                    Expenses &amp; Allowances
                                </h3>
                                <p className="text-slate-500 text-xs leading-relaxed">
                                    Submit multi-line expense claims, upload receipts, check allowance balances, and track reimbursements.
                                </p>
                            </div>
                            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
                                <span>Claims &amp; Payouts</span>
                                <span className="text-blue-600 font-bold group-hover:translate-x-1.5 transition-transform flex items-center gap-1">
                                    Open Expenses
                                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-3.5 h-3.5">
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3" />
                                    </svg>
                                </span>
                            </div>
                        </div>
                    )}
                </div>

            {/* View Full Announcement Modal */}
            {selectedAnnouncement && (
                <ViewAnnouncementModal
                    announcement={selectedAnnouncement}
                    onClose={() => setSelectedAnnouncement(null)}
                    onAcknowledge={handleAcknowledge}
                    isAcknowledging={isAcknowledging}
                    isAdmin={isAdmin}
                    currentUser={user}
                    onViewRecorded={(id, newViewsCount) => {
                        setRecentAnnouncements(prev =>
                            prev.map(a =>
                                a.id === id
                                    ? {
                                          ...a,
                                          viewed_by_me: true,
                                          views_count: newViewsCount
                                      }
                                    : a
                            )
                        );
                    }}
                />
            )}
        </div>
    );
}
