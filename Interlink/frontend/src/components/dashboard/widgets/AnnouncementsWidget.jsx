import { useNavigate } from "react-router-dom";
import DashboardWidgetShell from "../DashboardWidgetShell";
import { ThemedButton } from "../../ui/ThemedControls";
import { getCategoryTheme } from "../../../utils/announcementColors";

const priorityBadge = (priority) => {
    switch (priority) {
        case "urgent":
            return (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-ping"></span>
                    Urgent
                </span>
            );
        case "high":
            return (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                    High
                </span>
            );
        default:
            return null;
    }
};

export default function AnnouncementsWidget({
    user,
    announcements = [],
    loading = false,
    onRefresh,
    onSelectAnnouncement,
    onAcknowledge,
    isAcknowledging = false,
    shellProps
}) {
    const navigate = useNavigate();

    return (
        <DashboardWidgetShell
            title="Announcements & News"
            icon="fa-solid fa-bullhorn"
            accent="amber"
            count={announcements.length}
            loading={loading}
            onRefresh={onRefresh}
            viewAllLabel="All Feed"
            onViewAll={() => navigate("/announcements")}
            footer={
                <>
                    <span>Official corporate bulletins &amp; updates</span>
                    <ThemedButton
                        variant="link"
                        onClick={() => navigate("/announcements")}
                        className="text-[11px]"
                    >
                        Open Announcements →
                    </ThemedButton>
                </>
            }
            {...shellProps}
        >
            {announcements.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                    No active announcements published for your team right now.
                </div>
            ) : (
                <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-3.5 max-h-[340px] overflow-y-auto">
                    {announcements.map((a) => {
                        const cat = getCategoryTheme(a.category);
                        return (
                            <div
                                key={a.id}
                                onClick={() => onSelectAnnouncement?.(a)}
                                className={`group relative flex flex-col justify-between p-4 rounded-lg border border-slate-200 bg-white ${cat.card.hoverBorder} hover:shadow-sm transition-all cursor-pointer overflow-hidden`}
                            >
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${cat.card.badge}`}>
                                                <i className={`${cat.icon} text-[9px]`}></i>
                                                <span>{cat.label}</span>
                                            </span>
                                            {priorityBadge(a.priority)}
                                            {a.is_pinned && (
                                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                                    <i className="fa-solid fa-thumbtack text-[8px]"></i>
                                                    Pinned
                                                </span>
                                            )}
                                        </div>
                                        <span className="text-[10px] text-slate-400 shrink-0">
                                            {new Date(a.publish_at).toLocaleDateString([], {
                                                month: "short",
                                                day: "numeric"
                                            })}
                                        </span>
                                    </div>

                                    <h4 className="text-xs sm:text-sm font-bold text-slate-900 line-clamp-1">
                                        {a.title}
                                    </h4>
                                    <p className="text-[11px] text-slate-600 line-clamp-2 leading-relaxed">
                                        {a.summary || a.content}
                                    </p>
                                </div>

                                <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <div className={`w-5 h-5 rounded-full flex items-center justify-center font-bold text-[9px] shrink-0 ${cat.card.iconBox}`}>
                                            {(a.creator_name || "U").charAt(0).toUpperCase()}
                                        </div>
                                        <span className="truncate text-slate-600 font-medium">{a.creator_name}</span>
                                    </div>

                                    {a.requires_acknowledgement ? (
                                        Number(a.created_by) === Number(user?.id) ? (
                                            <span className="text-[10px] font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
                                                Author
                                            </span>
                                        ) : a.acknowledged_by_me ? (
                                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                                                <i className="fa-solid fa-check text-[8px]"></i>
                                                Confirmed
                                            </span>
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    onAcknowledge?.(a.id);
                                                }}
                                                disabled={isAcknowledging}
                                                className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-100 hover:bg-amber-200 px-2.5 py-0.5 rounded-full cursor-pointer"
                                            >
                                                <i className="fa-solid fa-signature text-[9px]"></i>
                                                Confirm
                                            </button>
                                        )
                                    ) : (
                                        <span className={`text-[10px] font-semibold flex items-center gap-1 ${cat.card.linkText}`}>
                                            Read <i className="fa-solid fa-arrow-right text-[8px]"></i>
                                        </span>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </DashboardWidgetShell>
    );
}
