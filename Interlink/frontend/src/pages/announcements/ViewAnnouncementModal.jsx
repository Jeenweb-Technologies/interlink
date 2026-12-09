import React, { useEffect, useState } from "react";
import { recordAnnouncementView } from "../../api/announcementApi";
import { apiClient } from "../../api/authApi";
import { getCategoryTheme } from "../../utils/announcementColors";

export default function ViewAnnouncementModal({
    announcement,
    onClose,
    onAcknowledge,
    isAcknowledging = false,
    onOpenComments,
    onOpenReport,
    isAdmin = false,
    currentUser = {},
    onTogglePin,
    onToggleArchive,
    onEdit,
    onViewRecorded
}) {
    if (!announcement) return null;

    const [viewsCount, setViewsCount] = useState(announcement.views_count || 0);
    const [viewedByMe, setViewedByMe] = useState(Boolean(announcement.viewed_by_me));

    const canManage =
        isAdmin ||
        currentUser.id === announcement.created_by ||
        currentUser.role === "developer" ||
        currentUser.can_write_announcements;

    // Automatically record view when the modal opens
    useEffect(() => {
        if (!announcement.id) return;

        recordAnnouncementView(announcement.id)
            .then(res => {
                if (res.data?.success) {
                    const newCount = res.data.views_count || viewsCount + (viewedByMe ? 0 : 1);
                    setViewsCount(newCount);
                    setViewedByMe(true);
                    if (onViewRecorded) {
                        onViewRecorded(announcement.id, newCount);
                    }
                }
            })
            .catch(() => {});
    }, [announcement.id]);

    const priorityBadge = (priority) => {
        switch (priority) {
            case "urgent":
                return (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 shadow-xs">
                        <span className="w-2 h-2 rounded-full bg-rose-600 animate-ping"></span>
                        Urgent Bulletin
                    </span>
                );
            case "high":
                return (
                    <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                        High Priority
                    </span>
                );
            case "low":
                return (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200">
                        Low Priority
                    </span>
                );
            default:
                return (
                    <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200">
                        Normal Priority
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

    const cat = getCategoryTheme(announcement.category);

    return (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                {/* Top Category Accent Line */}
                <div className={`h-1.5 w-full shrink-0 ${cat.card.accentBar}`} />

                {/* Header */}
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
                    <div className="flex items-center gap-2.5 flex-wrap">
                        <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${cat.card.badge} shadow-2xs`}>
                            <i className={`${cat.icon} text-xs`}></i>
                            <span>{cat.label}</span>
                        </span>
                        {priorityBadge(announcement.priority)}
                        {announcement.is_pinned && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200 shadow-2xs">
                                <i className="fa-solid fa-thumbtack text-[11px] text-amber-500"></i>
                                Pinned Notice
                            </span>
                        )}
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
                <div className="p-6 overflow-y-auto flex-1 space-y-5">
                    {/* Title */}
                    <div>
                        <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight leading-snug">
                            {announcement.title}
                        </h2>
                    </div>

                    {/* Meta bar: Author, Dates, Target */}
                    <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-y border-slate-100 text-xs text-slate-500">
                        <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-full bg-blue-100 text-[#0056cf] flex items-center justify-center font-bold text-xs shadow-2xs">
                                {(announcement.creator_name || "U").charAt(0).toUpperCase()}
                            </div>
                            <div>
                                <span className="font-semibold text-slate-700">{announcement.creator_name}</span>
                                <span className="mx-1.5 text-slate-300">•</span>
                                <span className="capitalize text-slate-400">{announcement.creator_role || "Staff"}</span>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 font-medium text-[11px]">
                                <i className="fa-solid fa-users text-[10px] text-slate-400"></i>
                                {announcement.target_type === "company"
                                    ? "Entire Company"
                                    : announcement.target_type === "department"
                                    ? `${announcement.target_ids?.length || 0} Departments`
                                    : announcement.target_type === "team"
                                    ? `${announcement.target_ids?.length || 0} Teams`
                                    : `${announcement.target_ids?.length || 0} Selected Users`}
                            </span>

                            <span className="flex items-center gap-1 text-slate-400 text-xs">
                                <i className="fa-regular fa-calendar text-[11px]"></i>
                                {new Date(announcement.publish_at).toLocaleDateString([], {
                                    month: "short",
                                    day: "numeric",
                                    year: "numeric"
                                })}
                            </span>

                            {announcement.expires_at && (
                                <span className="text-amber-600 flex items-center gap-1 font-medium text-xs">
                                    <i className="fa-regular fa-clock text-[11px]"></i>
                                    Expires {new Date(announcement.expires_at).toLocaleDateString()}
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Highlight summary quote */}
                    {announcement.summary && (
                        <div className="p-3.5 rounded-xl bg-blue-50/70 border-l-4 border-[#0056cf] text-xs font-medium text-blue-950 leading-relaxed">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-blue-600 mb-1 flex items-center gap-1">
                                <i className="fa-solid fa-circle-info"></i>
                                Key Summary
                            </div>
                            {announcement.summary}
                        </div>
                    )}

                    {/* Full Content */}
                    <div className="text-slate-800 text-sm sm:text-base leading-relaxed whitespace-pre-wrap py-2 font-normal">
                        {announcement.content}
                    </div>

                    {/* Attachments Section */}
                    {announcement.attachments && announcement.attachments.length > 0 && (
                        <div className="pt-4 border-t border-slate-100 space-y-2">
                            <div className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                                <i className="fa-solid fa-paperclip text-slate-400"></i>
                                Attachments ({announcement.attachments.length})
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                {announcement.attachments.map((file, idx) => {
                                    const isProtectedApiFile = typeof file.url === "string" && file.url.startsWith("/api/");
                                    const handleProtectedDownload = async (e) => {
                                        if (!isProtectedApiFile) return;
                                        e.preventDefault();
                                        try {
                                            const res = await apiClient.get(file.url.replace(/^\/api/, ""), { responseType: "blob" });
                                            const blobUrl = window.URL.createObjectURL(res.data);
                                            const link = document.createElement("a");
                                            link.href = blobUrl;
                                            link.download = file.name || "attachment";
                                            document.body.appendChild(link);
                                            link.click();
                                            link.remove();
                                            setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1000);
                                        } catch (err) {
                                            console.error("Failed to download attachment:", err);
                                        }
                                    };

                                    return (
                                    <a
                                        key={idx}
                                        href={file.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        download={file.name || true}
                                        onClick={handleProtectedDownload}
                                        className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-slate-100 hover:border-blue-200 transition-all text-xs font-medium text-slate-700 group"
                                    >
                                        <div className="flex items-center gap-2.5 truncate">
                                            <div className="w-8 h-8 rounded-lg bg-blue-100 text-[#0056cf] flex items-center justify-center shrink-0">
                                                <i className="fa-solid fa-file text-sm"></i>
                                            </div>
                                            <div className="truncate">
                                                <div className="truncate font-semibold text-slate-800 group-hover:text-[#0056cf] transition-colors">
                                                    {file.name}
                                                </div>
                                                {file.size && (
                                                    <div className="text-[10px] text-slate-400">
                                                        {Math.round(file.size / 1024)} KB
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                        <i className="fa-solid fa-download text-slate-400 group-hover:text-[#0056cf] ml-2 text-xs"></i>
                                    </a>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* Acknowledgement Callout */}
                    {announcement.requires_acknowledgement && (
                        <div className="pt-4 border-t border-slate-100">
                            {Number(announcement.created_by) === Number(currentUser.id) ? (
                                <div className="flex items-center justify-between p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 shadow-2xs">
                                    <div className="flex items-center gap-3">
                                        <div className="w-8 h-8 rounded-lg bg-blue-100 text-[#0056cf] flex items-center justify-center shrink-0">
                                            <i className="fa-solid fa-feather text-sm"></i>
                                        </div>
                                        <div>
                                            <div className="font-bold text-slate-900">Author Exemption</div>
                                            <div className="text-slate-500 text-[11px] mt-0.5">
                                                You created and published this announcement. Acknowledgement is tracked only for targeted employees.
                                            </div>
                                        </div>
                                    </div>
                                    <span className="text-xs text-slate-600 font-semibold bg-slate-200/80 px-3 py-1 rounded-full">
                                        Author
                                    </span>
                                </div>
                            ) : announcement.acknowledged_by_me ? (
                                <div className="flex items-center justify-between p-4 rounded-xl bg-emerald-50/80 border border-emerald-200 text-xs text-emerald-900 shadow-2xs">
                                    <div className="flex items-center gap-3 font-medium">
                                        <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                                            <i className="fa-solid fa-check text-sm"></i>
                                        </div>
                                        <div>
                                            <div className="font-bold text-emerald-950">Acknowledged by You</div>
                                            <div className="text-emerald-700 text-[11px] mt-0.5">
                                                Confirmed on{" "}
                                                {new Date(announcement.my_acknowledged_at).toLocaleDateString([], {
                                                    month: "short",
                                                    day: "numeric",
                                                    year: "numeric",
                                                    hour: "2-digit",
                                                    minute: "2-digit"
                                                })}
                                            </div>
                                        </div>
                                    </div>
                                    <span className="text-xs text-emerald-800 font-bold bg-emerald-200/60 px-3 py-1 rounded-full">
                                        Verified
                                    </span>
                                </div>
                            ) : (
                                <div className="p-4 rounded-xl bg-amber-50/90 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs">
                                    <div className="flex items-start gap-3">
                                        <div className="w-8 h-8 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0 mt-0.5">
                                            <i className="fa-solid fa-signature text-sm"></i>
                                        </div>
                                        <div>
                                            <div className="text-xs font-bold text-amber-950">
                                                Action Required: Official Acknowledgement
                                            </div>
                                            <div className="text-xs text-amber-800 mt-1 leading-relaxed">
                                                {announcement.acknowledgement_prompt ||
                                                    "I acknowledge that I have read and understood this official announcement."}
                                            </div>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => onAcknowledge && onAcknowledge(announcement.id)}
                                        disabled={isAcknowledging}
                                        className="px-5 py-2.5 bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 text-white rounded-xl text-xs font-semibold shadow-xs transition-all cursor-pointer disabled:opacity-50 shrink-0 flex items-center justify-center gap-2"
                                    >
                                        {isAcknowledging ? (
                                            <>
                                                <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                                                <span>Recording...</span>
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
                </div>

                {/* Footer Metrics & Actions */}
                <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 text-xs">
                    {/* View and Engagement Counts */}
                    <div className="flex items-center gap-4 text-slate-500">
                        <span className="flex items-center gap-1.5 font-medium text-slate-700" title="Total delivered views">
                            <i className="fa-solid fa-eye text-[#0056cf]"></i>
                            <span>{viewsCount} views</span>
                        </span>

                        {announcement.requires_acknowledgement && (
                            <button
                                type="button"
                                onClick={() => {
                                    if (canManage && onOpenReport) {
                                        onClose();
                                        onOpenReport(announcement.id);
                                    }
                                }}
                                disabled={!canManage}
                                className={`flex items-center gap-1.5 font-medium transition-colors ${
                                    canManage
                                        ? "text-[#0056cf] hover:underline cursor-pointer"
                                        : "text-slate-600 cursor-default"
                                }`}
                                title={canManage ? "View audit report roster" : ""}
                            >
                                <i className="fa-solid fa-signature text-emerald-600"></i>
                                <span>{announcement.acknowledgements_count || 0} acknowledged</span>
                                {canManage && <i className="fa-solid fa-arrow-up-right-from-square text-[10px]"></i>}
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={() => {
                                if (onOpenComments) {
                                    onClose();
                                    onOpenComments(announcement);
                                }
                            }}
                            className="flex items-center gap-1.5 font-medium text-slate-600 hover:text-[#0056cf] transition-colors cursor-pointer"
                        >
                            <i className="fa-regular fa-comment text-slate-400"></i>
                            <span>{announcement.comments_count || 0} comments</span>
                        </button>
                    </div>

                    {/* Administrative controls */}
                    {canManage && (
                        <div className="flex items-center gap-2">
                            {announcement.requires_acknowledgement && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        onClose();
                                        if (onOpenReport) onOpenReport(announcement.id);
                                    }}
                                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-medium text-xs shadow-2xs cursor-pointer flex items-center gap-1.5"
                                >
                                    <i className="fa-solid fa-chart-pie text-emerald-600"></i>
                                    <span>Audit Report</span>
                                </button>
                            )}

                            {isAdmin && onTogglePin && (
                                <button
                                    type="button"
                                    onClick={() => onTogglePin(announcement)}
                                    className={`px-3 py-1.5 rounded-lg border font-medium text-xs shadow-2xs transition-colors cursor-pointer flex items-center gap-1.5 ${
                                        announcement.is_pinned
                                            ? "bg-amber-50 text-amber-700 border-amber-200"
                                            : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                                    }`}
                                >
                                    <i className="fa-solid fa-thumbtack text-xs"></i>
                                    <span>{announcement.is_pinned ? "Unpin" : "Pin"}</span>
                                </button>
                            )}

                            {onEdit && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        onClose();
                                        onEdit(announcement);
                                    }}
                                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-medium text-xs shadow-2xs cursor-pointer flex items-center gap-1.5"
                                >
                                    <i className="fa-solid fa-pen-to-square text-xs"></i>
                                    <span>Edit</span>
                                </button>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
