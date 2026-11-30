import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import toast from "react-hot-toast";
import { io } from "socket.io-client";
import { getAnnouncements, acknowledgeAnnouncement } from "../../api/announcementApi";
import ViewAnnouncementModal from "../../pages/announcements/ViewAnnouncementModal";
import { getCategoryTheme } from "../../utils/announcementColors";

// Pure Web Audio chime for real-time notification alerts
const playAnnouncementChime = () => {
    try {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = "sine";
        osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
        osc.frequency.exponentialRampToValueAtTime(783.99, ctx.currentTime + 0.12); // G5
        gain.gain.setValueAtTime(0.12, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.35);
    } catch (_) {}
};

// Helper to safely get the current logged-in user ID
const getCurrentUser = () => {
    try {
        return JSON.parse(localStorage.getItem("user") || "{}");
    } catch (_) {
        return {};
    }
};

const getCurrentUserId = () => {
    const u = getCurrentUser();
    return Number(u.id || u.userId || 0);
};

export default function GlobalAnnouncementBanner() {
    const currentUser = useMemo(() => getCurrentUser(), []);

    const [announcements, setAnnouncements] = useState([]);
    const [currentIndex, setCurrentIndex] = useState(0);
    const [selectedAnnouncement, setSelectedAnnouncement] = useState(null);
    const [isAcknowledging, setIsAcknowledging] = useState(false);
    const [isHovered, setIsHovered] = useState(false);

    // Track dismissed IDs stored in sessionStorage for current browser session
    const [dismissedIds, setDismissedIds] = useState(() => {
        try {
            return JSON.parse(sessionStorage.getItem("interlink_dismissed_banners") || "[]");
        } catch (_) {
            return [];
        }
    });

    const socketRef = useRef(null);

    // Check if an announcement targets this user (and not self-authored)
    const isTargetedForMe = useCallback((ann) => {
        if (!ann) return false;
        const myId = getCurrentUserId();
        if (!myId) return false;

        // Never show banners or notifications to the creator who made the announcement
        if (Number(ann.created_by) === myId) return false;

        const u = getCurrentUser();
        const role = (u.role || "").toLowerCase();
        if (role === "admin" || role === "super_admin" || role === "super admin" || role === "developer") {
            return true;
        }
        if (ann.target_type === "company") return true;

        const targetIds = Array.isArray(ann.target_ids) ? ann.target_ids.map(Number) : [];
        if (ann.target_type === "department") {
            return targetIds.includes(Number(u.department_id));
        }
        if (ann.target_type === "team") {
            return targetIds.includes(Number(u.user_type_id));
        }
        if (ann.target_type === "users") {
            return targetIds.includes(myId);
        }
        return true;
    }, []);

    // Fetch active high-impact announcements for the banner
    const loadBannerAnnouncements = useCallback(async () => {
        try {
            const res = await getAnnouncements({ is_archived: false });
            if (res.data?.success) {
                const list = res.data.announcements || [];
                const myId = getCurrentUserId();

                // Filter for announcements that deserve global banner visibility:
                // Strictly EXCLUDE any announcement made by the current user
                const relevant = list.filter((a) => {
                    // Rule 1: Never show the global top banner to the user who created the announcement!
                    if (Number(a.created_by) === myId) {
                        return false;
                    }

                    // Rule 2: If requires acknowledgement from this user and not yet confirmed, always show (cannot dismiss)
                    if (a.requires_acknowledgement && !a.acknowledged_by_me) {
                        return true;
                    }

                    // Rule 3: Exclude dismissed notices
                    if (dismissedIds.includes(a.id)) {
                        return false;
                    }

                    // Rule 4: Urgent, High priority, or Pinned announcements
                    return a.priority === "urgent" || a.priority === "high" || a.is_pinned;
                });

                // Sort: Urgent first, then unacknowledged, then high priority, then pinned
                relevant.sort((a, b) => {
                    const aAck = a.requires_acknowledgement && !a.acknowledged_by_me ? 1 : 0;
                    const bAck = b.requires_acknowledgement && !b.acknowledged_by_me ? 1 : 0;
                    if (a.priority === "urgent" && b.priority !== "urgent") return -1;
                    if (b.priority === "urgent" && a.priority !== "urgent") return 1;
                    if (aAck !== bAck) return bAck - aAck;
                    if (a.priority === "high" && b.priority !== "high") return -1;
                    if (b.priority === "high" && a.priority !== "high") return 1;
                    return new Date(b.publish_at) - new Date(a.publish_at);
                });

                setAnnouncements(relevant);
                if (currentIndex >= relevant.length) {
                    setCurrentIndex(0);
                }
            }
        } catch (_) {}
    }, [dismissedIds, currentIndex]);

    // Initial load
    useEffect(() => {
        const myId = getCurrentUserId();
        if (myId) {
            loadBannerAnnouncements();
        }
    }, [loadBannerAnnouncements]);

    // Auto-rotate multiple announcements if not hovering
    useEffect(() => {
        if (announcements.length <= 1 || isHovered) return;
        const interval = setInterval(() => {
            setCurrentIndex((prev) => (prev + 1) % announcements.length);
        }, 8000);
        return () => clearInterval(interval);
    }, [announcements.length, isHovered]);

    // Socket.IO for Real-Time Toast Alerts and Live Banner Updates
    useEffect(() => {
        const token = localStorage.getItem("token");
        const myId = getCurrentUserId();
        if (!token || !myId) return;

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

        socketRef.current = socket;

        // Listen for new announcements created in real-time
        socket.on("announcement_created", (data) => {
            const ann = data?.announcement;
            if (!ann) return;

            const currentUserId = getCurrentUserId();
            const creatorId = Number(ann.created_by);

            // NEVER show real-time toast to the user who made the announcement!
            if (currentUserId > 0 && creatorId === currentUserId) {
                return;
            }

            // Only notify if targeted for this user
            if (isTargetedForMe(ann)) {
                // Play notification chime
                playAnnouncementChime();

                const catTheme = getCategoryTheme(ann.category);

                // Trigger interactive real-time toast
                toast.custom(
                    (t) => (
                        <div
                            className={`${
                                t.visible ? "animate-in fade-in slide-in-from-top-4 duration-300" : "animate-out fade-out duration-200"
                            } max-w-md w-full bg-slate-900/95 backdrop-blur-md text-white rounded-2xl border p-4 pointer-events-auto flex items-start gap-3.5 ${catTheme.toast.border}`}
                        >
                            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${catTheme.toast.iconBg}`}>
                                <i className={`${catTheme.icon} text-sm`}></i>
                            </div>

                            <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 mb-1 flex-wrap">
                                    <span className={`text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full border ${catTheme.toast.badge}`}>
                                        {catTheme.label}
                                    </span>
                                    {ann.priority === "urgent" && (
                                        <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-400/30 flex items-center gap-1">
                                            <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-ping"></span>
                                            Urgent
                                        </span>
                                    )}
                                    {ann.requires_acknowledgement && (
                                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/30">
                                            Confirmation Required
                                        </span>
                                    )}
                                </div>

                                <h4 className="text-xs sm:text-sm font-bold text-white truncate leading-snug">
                                    {ann.title}
                                </h4>

                                <p className="text-[11px] text-slate-300 line-clamp-2 mt-0.5 leading-relaxed">
                                    {ann.summary || ann.content}
                                </p>

                                <div className="mt-2.5 flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            toast.dismiss(t.id);
                                            setSelectedAnnouncement(ann);
                                        }}
                                        className={`px-3 py-1 rounded-lg text-xs font-semibold shadow-xs transition-all cursor-pointer flex items-center gap-1.5 ${catTheme.toast.button}`}
                                    >
                                        <span>Read Notice</span>
                                        <i className="fa-solid fa-arrow-right text-[10px]"></i>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => toast.dismiss(t.id)}
                                        className="px-2.5 py-1 text-slate-400 hover:text-white rounded-lg text-xs font-medium transition-colors cursor-pointer"
                                    >
                                        Dismiss
                                    </button>
                                </div>
                            </div>

                            <button
                                type="button"
                                onClick={() => toast.dismiss(t.id)}
                                className="text-slate-400 hover:text-white transition-colors p-1 cursor-pointer"
                            >
                                <i className="fa-solid fa-xmark text-xs"></i>
                            </button>
                        </div>
                    ),
                    { duration: 9000, position: "top-right" }
                );

                // Live reload banner announcements so the banner updates immediately
                loadBannerAnnouncements();
            }
        });

        // Listen for updates / pin / archive
        socket.on("announcement_updated", () => {
            loadBannerAnnouncements();
        });

        socket.on("announcement_acknowledged", () => {
            loadBannerAnnouncements();
        });

        return () => {
            socket.disconnect();
        };
    }, [currentUser.id, isTargetedForMe, loadBannerAnnouncements]);

    // Handle acknowledgement
    const handleAcknowledge = async (id) => {
        setIsAcknowledging(true);
        try {
            const res = await acknowledgeAnnouncement(id);
            if (res.data?.success) {
                toast.success("Acknowledgement recorded");
                loadBannerAnnouncements();
                if (selectedAnnouncement && selectedAnnouncement.id === id) {
                    setSelectedAnnouncement((prev) => ({
                        ...prev,
                        acknowledged_by_me: true,
                        my_acknowledged_at: new Date().toISOString()
                    }));
                }
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to acknowledge");
        } finally {
            setIsAcknowledging(false);
        }
    };

    // Dismiss announcement from current session banner
    const handleDismiss = (id) => {
        const next = [...dismissedIds, id];
        setDismissedIds(next);
        try {
            sessionStorage.setItem("interlink_dismissed_banners", JSON.stringify(next));
        } catch (_) {}
    };

    if (announcements.length === 0) return null;

    const current = announcements[currentIndex] || announcements[0];
    if (!current) return null;

    const myId = getCurrentUserId();
    // Safety check: Never render the banner for the creator of the announcement
    if (Number(current.created_by) === myId) return null;

    const requiresAction = current.requires_acknowledgement && !current.acknowledged_by_me;
    const isUrgent = current.priority === "urgent";

    // Dynamic color theming based on announcement category
    const catTheme = getCategoryTheme(current.category);

    return (
        <>
            <div
                onMouseEnter={() => setIsHovered(true)}
                onMouseLeave={() => setIsHovered(false)}
                className={`w-full z-40 transition-all duration-300 py-2 px-4 sm:px-6 relative select-none ${catTheme.banner.bg}`}
            >
                <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 text-xs">
                    {/* Left: Icon, Priority Badge & Title */}
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span className="flex items-center justify-center shrink-0 text-sm">
                            <i className={catTheme.banner.icon}></i>
                        </span>

                        <span
                            className={`text-[10px] uppercase font-bold tracking-wider px-2.5 py-0.5 rounded-full border shrink-0 hidden sm:inline-flex ${catTheme.banner.badge}`}
                        >
                            {catTheme.label}
                        </span>

                        {isUrgent && current.category !== "emergency" && (
                            <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-rose-500/80 text-white border border-rose-300/40 hidden md:inline-flex items-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping"></span>
                                Urgent
                            </span>
                        )}

                        {requiresAction && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/20 text-white border border-white/30 hidden md:inline-flex items-center gap-1">
                                <i className="fa-solid fa-signature text-[9px]"></i>
                                Action Required
                            </span>
                        )}

                        <div className="truncate flex items-center gap-2">
                            <span className="font-bold truncate">{current.title}</span>
                            <span className="opacity-80 hidden md:inline truncate text-[11px]">
                                — {current.summary || current.content}
                            </span>
                        </div>
                    </div>

                    {/* Right: Carousel Controls, Action Button, and Close */}
                    <div className="flex items-center gap-2 shrink-0">
                        {/* Multiple Announcements Pager */}
                        {announcements.length > 1 && (
                            <div className="flex items-center gap-1 bg-black/20 rounded-lg px-2 py-0.5 text-[10px] font-semibold">
                                <button
                                    type="button"
                                    onClick={() =>
                                        setCurrentIndex((prev) => (prev - 1 + announcements.length) % announcements.length)
                                    }
                                    className="hover:text-white opacity-80 hover:opacity-100 cursor-pointer"
                                    title="Previous announcement"
                                >
                                    <i className="fa-solid fa-chevron-left text-[9px]"></i>
                                </button>
                                <span>
                                    {currentIndex + 1} / {announcements.length}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setCurrentIndex((prev) => (prev + 1) % announcements.length)}
                                    className="hover:text-white opacity-80 hover:opacity-100 cursor-pointer"
                                    title="Next announcement"
                                >
                                    <i className="fa-solid fa-chevron-right text-[9px]"></i>
                                </button>
                            </div>
                        )}

                        {/* Read / Confirm Button */}
                        <button
                            type="button"
                            onClick={() => setSelectedAnnouncement(current)}
                            className={`px-3 py-1 rounded-lg font-bold text-[11px] transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${catTheme.banner.button}`}
                        >
                            <span>{requiresAction ? "Confirm" : "Read Notice"}</span>
                            <i className="fa-solid fa-arrow-right text-[9px]"></i>
                        </button>

                        {/* Dismiss Button (Only allowed if confirmation is not required) */}
                        {!requiresAction && (
                            <button
                                type="button"
                                onClick={() => handleDismiss(current.id)}
                                className="w-6 h-6 rounded-lg text-white/70 hover:text-white hover:bg-black/20 flex items-center justify-center transition-colors cursor-pointer"
                                title="Dismiss banner for this session"
                            >
                                <i className="fa-solid fa-xmark text-xs"></i>
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* Full Announcement Detail Modal */}
            {selectedAnnouncement && (
                <ViewAnnouncementModal
                    announcement={selectedAnnouncement}
                    onClose={() => setSelectedAnnouncement(null)}
                    onAcknowledge={handleAcknowledge}
                    isAcknowledging={isAcknowledging}
                    currentUser={currentUser}
                    onViewRecorded={() => {
                        loadBannerAnnouncements();
                    }}
                />
            )}
        </>
    );
}
