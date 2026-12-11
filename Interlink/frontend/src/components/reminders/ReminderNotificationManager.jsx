import React, { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { getReminders, snoozeReminder, completeReminder } from "../../api/reminderApi";
import { usePermission } from "../../context/PermissionContext";
import { createInterlinkSocket } from "../../utils/socketConfig";

// Play a pleasant 2-tone melodic notification chime using Web Audio API
const playChime = () => {
    try {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        const ctx = new AudioContext();
        if (ctx.state === "suspended") {
            ctx.resume();
        }

        const playTone = (freq, start, duration) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.setValueAtTime(freq, ctx.currentTime + start);
            gain.gain.setValueAtTime(0.2, ctx.currentTime + start);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + duration);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(ctx.currentTime + start);
            osc.stop(ctx.currentTime + start + duration);
        };

        playTone(587.33, 0, 0.25); // D5
        playTone(880, 0.18, 0.45); // A5
    } catch (_) {
        // Audio playback may be restricted if user has not interacted with document yet
    }
};

// Show a system desktop notification if permitted
const showDesktopNotification = (alertData) => {
    try {
        if (!("Notification" in window)) return;
        if (Notification.permission === "granted") {
            new Notification(`🔔 Reminder: ${alertData.title}`, {
                body: alertData.description || "Your scheduled reminder is due now.",
                icon: "/favicon.ico"
            });
        } else if (Notification.permission === "default") {
            Notification.requestPermission();
        }
    } catch (_) { }
};

export default function ReminderNotificationManager() {
    const navigate = useNavigate();
    const { hasModule, loading: permissionLoading } = usePermission();
    const canReminders = !permissionLoading && hasModule("reminders");
    const canChat = !permissionLoading && hasModule("chat");
    const canChatRef = useRef(canChat);
    useEffect(() => {
        canChatRef.current = canChat;
    }, [canChat]);
    const [alerts, setAlerts] = useState([]);
    const shownIdsRef = useRef(new Set());
    const socketRef = useRef(null);

    const triggerAlert = useCallback((reminder) => {
        if (!reminder || !reminder.id) return;
        if (shownIdsRef.current.has(reminder.id)) return;

        shownIdsRef.current.add(reminder.id);
        playChime();
        showDesktopNotification(reminder);

        setAlerts((prev) => {
            if (prev.some((a) => a.id === reminder.id)) return prev;
            return [reminder, ...prev];
        });

        // Notify other components (like ReminderCenterPage) that a reminder became active
        window.dispatchEvent(new CustomEvent("reminder_updated", { detail: reminder }));
    }, []);

    // 1. Socket.IO connection for real-time alerts
    useEffect(() => {
        const token = localStorage.getItem("token");
        if (!token) return;

        const socket = createInterlinkSocket();

        socketRef.current = socket;

        socket.on("reminder_alert", (data) => {
            triggerAlert(data);
        });

        socket.on("reminder_escalated", (data) => {
            triggerAlert({
                ...data,
                isEscalated: true
            });
        });

        socket.on("notification_created", (notif) => {
            window.dispatchEvent(new CustomEvent("notification_updated", { detail: notif }));
            if (notif && notif.type && notif.type !== "reminder" && notif.type !== "calendar_reminder" && notif.type !== "meeting_invite") {
                toast(notif.title || "New notification", {
                    icon: notif.type.startsWith("calendar") ? "📅" : "🔔",
                    duration: 4500
                });
            }
        });

        socket.on("new_message", (msg) => {
            if (!msg) return;
            let currentUserId;
            try {
                currentUserId = JSON.parse(localStorage.getItem("user") || "{}")?.id;
            } catch {
                currentUserId = null;
            }
            if (currentUserId && String(msg.sender_id) === String(currentUserId)) return;

            window.dispatchEvent(new CustomEvent("chat_message_received", { detail: msg }));

            // ChatPage manages its own chime/toast when the user is on /chat
            if (window.location.pathname.startsWith("/chat")) return;
            if (!canChatRef.current) return;

            playChime();
            toast.custom((t) => (
                <div
                    onClick={() => {
                        navigate(`/chat?convId=${msg.conversation_id}`);
                        toast.dismiss(t.id);
                    }}
                    className={`max-w-md w-full bg-white shadow-xl rounded-2xl pointer-events-auto flex ring-1 ring-black/5 p-3.5 gap-3 cursor-pointer hover:bg-slate-50 transition-all border border-slate-200 ${t.visible ? "animate-enter" : "animate-leave"}`}
                >
                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2878C7] flex items-center justify-center font-bold text-sm shrink-0">
                        {(msg.sender_name || "U").charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                            <p className="text-xs font-bold text-slate-900 truncate">
                                {msg.sender_name || "New Message"}
                            </p>
                            <span className="text-[10px] text-blue-600 font-semibold">Just now</span>
                        </div>
                        <p className="text-xs text-slate-500 truncate mt-0.5">
                            {msg.message_text || (msg.file_name ? `📎 ${msg.file_name}` : "Sent an attachment")}
                        </p>
                    </div>
                </div>
            ), { duration: 4500, position: "top-right" });
        });

        return () => {
            socket.disconnect();
        };
    }, [triggerAlert, navigate]);

    // 2. High-precision fallback polling (every 25 seconds + on window focus)
    const checkDueReminders = useCallback(async () => {
        const token = localStorage.getItem("token");
        if (!token || !canReminders) return;

        try {
            const res = await getReminders({ status: "overdue", limit: 10 });
            if (res.data?.success && Array.isArray(res.data.data)) {
                res.data.data.forEach((rem) => {
                    // Only trigger if not already dismissed/snoozed in this session
                    if (!shownIdsRef.current.has(rem.id)) {
                        triggerAlert({
                            id: rem.id,
                            title: rem.title,
                            description: rem.description,
                            sourceType: rem.source_type,
                            sourceId: rem.source_id,
                            deepLinkUrl: rem.deep_link_url,
                            triggerAt: rem.trigger_at,
                            snoozeCount: rem.snooze_count
                        });
                    }
                });
            }
        } catch (_) { }
    }, [triggerAlert, canReminders]);

    useEffect(() => {
        if (!canReminders) return;
        // Initial check after 3 seconds
        const initTimeout = setTimeout(checkDueReminders, 3000);

        // Periodic interval
        const interval = setInterval(checkDueReminders, 25000);

        // Also check whenever user switches back to this browser tab
        const handleFocus = () => checkDueReminders();
        window.addEventListener("focus", handleFocus);

        return () => {
            clearTimeout(initTimeout);
            clearInterval(interval);
            window.removeEventListener("focus", handleFocus);
        };
    }, [checkDueReminders, canReminders]);

    // Action handlers for alert card
    const handleSnooze = async (id, minutes) => {
        try {
            await snoozeReminder(id, { minutes });
            toast.success(`Snoozed for ${minutes >= 60 ? `${minutes / 60} hour(s)` : `${minutes} mins`}`);
            setAlerts((prev) => prev.filter((a) => a.id !== id));
            window.dispatchEvent(new CustomEvent("reminder_updated"));
        } catch (_) {
            toast.error("Failed to snooze reminder");
        }
    };

    const handleComplete = async (id) => {
        try {
            await completeReminder(id);
            toast.success("Reminder completed!");
            setAlerts((prev) => prev.filter((a) => a.id !== id));
            window.dispatchEvent(new CustomEvent("reminder_updated"));
        } catch (_) {
            toast.error("Failed to mark complete");
        }
    };

    const handleDismiss = (id) => {
        setAlerts((prev) => prev.filter((a) => a.id !== id));
    };

    const handleOpenReminder = (alert) => {
        setAlerts((prev) => prev.filter((a) => a.id !== alert.id));
        if (alert.deepLinkUrl) {
            navigate(alert.deepLinkUrl);
        } else {
            navigate("/reminders");
        }
    };

    if (alerts.length === 0) return null;

    return (
        <div className="fixed top-4 right-4 z-50 flex flex-col gap-2.5 max-w-sm w-full px-4 sm:px-0 pointer-events-none select-none">
            {alerts.map((alert) => {
                const isCalendar = alert.sourceType === "calendar";
                const isEscalated = Boolean(alert.isEscalated);
                const cleanTitle = (alert.title || "").replace(/^📅\s*/, "");

                const accentBar = isEscalated
                    ? "bg-rose-500"
                    : isCalendar
                    ? "bg-[#2878C7]"
                    : "bg-indigo-500";

                const iconBox = isEscalated
                    ? "bg-rose-50 text-rose-600"
                    : isCalendar
                    ? "bg-blue-50 text-[#2878C7]"
                    : "bg-indigo-50 text-indigo-600";

                const eyebrowColor = isEscalated
                    ? "text-rose-600"
                    : isCalendar
                    ? "text-[#2878C7]"
                    : "text-slate-500";

                const eyebrowLabel = isEscalated
                    ? "Escalated Reminder"
                    : isCalendar
                    ? "Calendar Event"
                    : "Reminder";

                return (
                    <div
                        key={alert.id}
                        className="pointer-events-auto relative bg-white/95 backdrop-blur-md rounded-xl border border-slate-200/90 shadow-xl shadow-slate-900/10 overflow-hidden animate-in slide-in-from-top-3 fade-in duration-200"
                    >
                        <div className={`absolute left-0 top-0 bottom-0 w-1 ${accentBar}`} />

                        <div className="pl-4 pr-3.5 py-3 space-y-2.5">
                            {/* Header */}
                            <div className="flex items-start justify-between gap-2.5">
                                <div className="flex items-start gap-2.5 min-w-0">
                                    <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${iconBox}`}>
                                        <i className={`fa-solid ${isEscalated ? "fa-triangle-exclamation" : isCalendar ? "fa-calendar-days" : "fa-bell"} text-sm`}></i>
                                    </span>
                                    <div className="min-w-0">
                                        <span className={`text-[10px] font-bold uppercase tracking-wider block ${eyebrowColor}`}>
                                            {eyebrowLabel}
                                        </span>
                                        <h4
                                            onClick={() => handleOpenReminder(alert)}
                                            className="text-xs font-bold text-slate-900 hover:text-[#2878C7] cursor-pointer truncate transition-colors"
                                            title="Open details"
                                        >
                                            {cleanTitle}
                                        </h4>
                                    </div>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => handleDismiss(alert.id)}
                                    className="text-slate-400 hover:text-slate-600 w-6 h-6 rounded-md flex items-center justify-center hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                                    title="Dismiss"
                                >
                                    <i className="fa-solid fa-xmark text-xs"></i>
                                </button>
                            </div>

                            {/* Description */}
                            {alert.description && (
                                <p className="text-[11px] text-slate-500 line-clamp-2 leading-relaxed">
                                    {alert.description}
                                </p>
                            )}

                            {/* Actions */}
                            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                                <div className="flex items-center gap-1.5">
                                    <span className="text-[10px] font-medium text-slate-400 mr-0.5">Snooze:</span>
                                    <button
                                        type="button"
                                        onClick={() => handleSnooze(alert.id, 15)}
                                        className="px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold transition-colors cursor-pointer"
                                        title="Snooze 15 minutes"
                                    >
                                        15m
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleSnooze(alert.id, 60)}
                                        className="px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold transition-colors cursor-pointer"
                                        title="Snooze 1 hour"
                                    >
                                        1h
                                    </button>
                                </div>

                                <div className="flex items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => handleOpenReminder(alert)}
                                        className="px-2.5 py-1 rounded-md border border-slate-200 hover:bg-slate-50 text-slate-700 text-[11px] font-semibold transition-colors cursor-pointer"
                                    >
                                        View
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleComplete(alert.id)}
                                        className="px-2.5 py-1 rounded-md bg-[#17365D] hover:bg-[#102642] text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                                    >
                                        <i className="fa-solid fa-check text-[9px]"></i>
                                        Done
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                );
            })}
        </div>
    );
}
