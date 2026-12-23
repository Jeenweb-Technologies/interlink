import React, { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import toast from "react-hot-toast";
import { createInterlinkSocket } from "../../utils/socketConfig";
import { respondMeetingInvite } from "../../api/meetingApi";
import { useActiveMeeting } from "../../context/ActiveMeetingContext";
import { usePermission } from "../../context/PermissionContext";

// Play a pleasant Microsoft Teams-inspired 3-note incoming meeting chime
const playTeamsRingChime = () => {
    try {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        const ctx = new AudioContext();
        if (ctx.state === "suspended") {
            ctx.resume().catch(() => {});
        }

        const notes = [
            { freq: 523.25, start: 0.0, dur: 0.16 }, // C5
            { freq: 659.25, start: 0.15, dur: 0.16 }, // E5
            { freq: 783.99, start: 0.30, dur: 0.32 }, // G5
            { freq: 1046.5, start: 0.46, dur: 0.45 } // C6
        ];

        notes.forEach(({ freq, start, dur }) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.setValueAtTime(freq, ctx.currentTime + start);
            gain.gain.setValueAtTime(0.001, ctx.currentTime + start);
            gain.gain.linearRampToValueAtTime(0.14, ctx.currentTime + start + 0.03);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + dur);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(ctx.currentTime + start);
            osc.stop(ctx.currentTime + start + dur + 0.02);
        });

        setTimeout(() => {
            if (ctx.state !== "closed") {
                ctx.close().catch(() => {});
            }
        }, 1200);
    } catch (_) {
        // Autoplay restriction before first user interaction
    }
};

const showDesktopMeetingNotification = (invite, onOpen) => {
    try {
        if (!("Notification" in window)) return;
        if (Notification.permission === "granted") {
            const notif = new Notification(`Incoming Meeting: ${invite.title}`, {
                body: `${invite.inviterName || "A colleague"} is inviting you to join now.`,
                icon: "/favicon.ico",
                tag: `meeting_invite_${invite.roomCode}`
            });
            notif.onclick = () => {
                window.focus();
                if (onOpen) onOpen();
                notif.close();
            };
        } else if (Notification.permission === "default") {
            Notification.requestPermission().catch(() => {});
        }
    } catch (_) {}
};

export default function MeetingInviteManager() {
    const navigate = useNavigate();
    const location = useLocation();
    const { activeRoomCode, maximizeMeeting } = useActiveMeeting();
    const { hasModule, loading: permissionLoading } = usePermission();
    const canMeetings = !permissionLoading && hasModule("meetings");
    const [invites, setInvites] = useState([]);
    const [ringMuted, setRingMuted] = useState(false);

    const socketRef = useRef(null);
    const connectedTokenRef = useRef(null);
    const ringIntervalRef = useRef(null);
    const ringTimeoutRef = useRef(null);
    const locationPathRef = useRef(location.pathname);
    const activeRoomCodeRef = useRef(activeRoomCode);

    useEffect(() => {
        activeRoomCodeRef.current = activeRoomCode;
    }, [activeRoomCode]);

    useEffect(() => {
        locationPathRef.current = location.pathname;
        // Auto-dismiss any invite whose room the user just navigated into or is currently active in
        setInvites((prev) =>
            prev.filter(
                (inv) =>
                    inv.roomCode !== activeRoomCode &&
                    !location.pathname.includes(`/meetings/room/${inv.roomCode}`) &&
                    !location.pathname.includes(`/meetings/join/${inv.roomCode}`)
            )
        );
    }, [location.pathname, activeRoomCode]);

    const stopRinging = useCallback(() => {
        if (ringIntervalRef.current) {
            clearInterval(ringIntervalRef.current);
            ringIntervalRef.current = null;
        }
        if (ringTimeoutRef.current) {
            clearTimeout(ringTimeoutRef.current);
            ringTimeoutRef.current = null;
        }
    }, []);

    const startRinging = useCallback(() => {
        stopRinging();
        if (ringMuted) return;

        playTeamsRingChime();
        ringIntervalRef.current = setInterval(() => {
            playTeamsRingChime();
        }, 3800);

        // Stop ringing automatically after 36 seconds (card remains visible until dismissed/answered)
        ringTimeoutRef.current = setTimeout(() => {
            stopRinging();
        }, 36000);
    }, [ringMuted, stopRinging]);

    useEffect(() => {
        if (invites.length === 0 || ringMuted) {
            stopRinging();
        }
    }, [invites.length, ringMuted, stopRinging]);

    // Connect global user socket (reconnects automatically if user logs in without page reload)
    useEffect(() => {
        const token = localStorage.getItem("token");
        if (!token || !canMeetings) {
            if (socketRef.current) {
                socketRef.current.disconnect();
                socketRef.current = null;
                connectedTokenRef.current = null;
            }
            return;
        }

        if (socketRef.current && connectedTokenRef.current === token) {
            return;
        }

        if (socketRef.current) {
            socketRef.current.disconnect();
        }

        const socket = createInterlinkSocket();
        socketRef.current = socket;
        connectedTokenRef.current = token;

        socket.on("meeting_invite_ring", (data) => {
            if (!data || !data.roomCode) return;

            // Skip popup if user is already in that meeting room (fullscreen or minimized) or pre-join screen
            const curPath = locationPathRef.current || "";
            if (
                activeRoomCodeRef.current === data.roomCode ||
                curPath.includes(`/meetings/room/${data.roomCode}`) ||
                curPath.includes(`/meetings/join/${data.roomCode}`)
            ) {
                return;
            }

            setRingMuted(false);
            setInvites((prev) => {
                const filtered = prev.filter((item) => item.roomCode !== data.roomCode);
                return [
                    {
                        ...data,
                        receivedAt: Date.now()
                    },
                    ...filtered
                ];
            });

            startRinging();
            showDesktopMeetingNotification(data, () => {
                navigate(`/meetings/join/${data.roomCode}`);
            });

            window.dispatchEvent(new CustomEvent("notification_updated"));
        });

        socket.on("meeting_invite_cancelled", ({ roomCode }) => {
            if (!roomCode) return;
            setInvites((prev) => prev.filter((inv) => inv.roomCode !== roomCode));
        });

        socket.on("meeting_ended", ({ roomCode }) => {
            if (!roomCode) return;
            setInvites((prev) => prev.filter((inv) => inv.roomCode !== roomCode));
        });

        return () => {
            // Only disconnect on unmount or token change handled above
        };
    }, [canMeetings, navigate, startRinging]);

    useEffect(() => {
        return () => {
            stopRinging();
            if (socketRef.current) {
                socketRef.current.disconnect();
                socketRef.current = null;
            }
        };
    }, [stopRinging]);

    const handleAcceptJoin = async (invite) => {
        stopRinging();
        setInvites((prev) => prev.filter((i) => i.roomCode !== invite.roomCode));
        try {
            await respondMeetingInvite(invite.roomCode, "accepted");
        } catch (_) {}
        if (activeRoomCodeRef.current === invite.roomCode) {
            maximizeMeeting();
        } else {
            navigate(`/meetings/join/${invite.roomCode}`);
        }
    };

    const handleDecline = async (invite) => {
        stopRinging();
        setInvites((prev) => prev.filter((i) => i.roomCode !== invite.roomCode));
        try {
            await respondMeetingInvite(invite.roomCode, "declined");
            toast("Declined meeting invitation", { icon: "📵" });
        } catch (_) {}
    };

    const handleDismiss = (roomCode) => {
        stopRinging();
        setInvites((prev) => prev.filter((i) => i.roomCode !== roomCode));
    };

    if (invites.length === 0) return null;

    return (
        <div className="fixed bottom-5 right-5 lg:right-[74px] z-[100] flex flex-col gap-3 max-w-sm w-full px-4 sm:px-0 pointer-events-none select-none">
            {invites.map((invite) => {
                const inviterInitial = (invite.inviterName || "U")[0].toUpperCase();

                return (
                    <div
                        key={invite.roomCode}
                        className="pointer-events-auto relative bg-slate-900/95 backdrop-blur-xl border border-indigo-400/35 rounded-2xl shadow-2xl shadow-black/50 text-white overflow-hidden animate-in slide-in-from-bottom-4 fade-in duration-200"
                    >
                        {/* Animated Teams Top Accent Bar */}
                        <div className="h-1 w-full bg-gradient-to-r from-indigo-500 via-blue-500 to-emerald-400 animate-pulse" />

                        <div className="p-4 space-y-3.5">
                            {/* Top Eyebrow & Controls */}
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <span className="relative flex h-2.5 w-2.5">
                                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                                    </span>
                                    <span
                                        className="text-[10px] font-black uppercase tracking-widest"
                                        style={{ color: "color-mix(in srgb, var(--org-rail-accent) 40%, #ffffff)" }}
                                    >
                                        Meeting Invite
                                    </span>
                                </div>

                                <div className="flex items-center gap-1">
                                    <button
                                        type="button"
                                        onClick={() => setRingMuted((m) => !m)}
                                        className="w-6 h-6 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors cursor-pointer"
                                        title={ringMuted ? "Unmute ringtone" : "Silence ringtone"}
                                    >
                                        <i className={`fa-solid ${ringMuted ? "fa-volume-xmark" : "fa-volume-high"} text-[11px]`}></i>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleDismiss(invite.roomCode)}
                                        className="w-6 h-6 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors cursor-pointer"
                                        title="Dismiss"
                                    >
                                        <i className="fa-solid fa-xmark text-xs"></i>
                                    </button>
                                </div>
                            </div>

                            {/* Caller / Host Info */}
                            <div className="flex items-center gap-3.5">
                                <div className="relative shrink-0">
                                    <div
                                        className="w-12 h-12 rounded-2xl flex items-center justify-center font-black text-lg text-white shadow-lg ring-2 ring-emerald-400/60"
                                        style={{ backgroundColor: "var(--org-rail-accent)" }}
                                    >
                                        {inviterInitial}
                                    </div>
                                    <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-emerald-500 border-2 border-slate-900 flex items-center justify-center text-[9px] text-white shadow-xs">
                                        <i className="fa-solid fa-video"></i>
                                    </span>
                                </div>

                                <div className="min-w-0 flex-1">
                                    <h4 className="text-sm font-black text-white truncate" title={invite.title}>
                                        {invite.title || "Instant Meeting"}
                                    </h4>
                                    <p className="text-xs text-slate-300 truncate mt-0.5">
                                        <span
                                            className="font-semibold"
                                            style={{ color: "color-mix(in srgb, var(--org-rail-accent) 40%, #ffffff)" }}
                                        >
                                            {invite.inviterName || "Colleague"}
                                        </span>{" "}
                                        invited you to join
                                    </p>
                                    <span className="inline-block mt-1 font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-slate-300">
                                        {invite.roomCode}
                                    </span>
                                </div>
                            </div>

                            {/* Teams-Style Accept / Decline Buttons */}
                            <div className="grid grid-cols-2 gap-2.5 pt-1">
                                <button
                                    type="button"
                                    onClick={() => handleDecline(invite)}
                                    className="py-2.5 px-3 rounded-xl bg-rose-600/20 hover:bg-rose-600 border border-rose-500/30 text-rose-300 hover:text-white font-bold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer"
                                >
                                    <i className="fa-solid fa-phone-slash"></i>
                                    <span>Decline</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => handleAcceptJoin(invite)}
                                    className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white font-black text-xs shadow-lg shadow-emerald-600/30 transition-all flex items-center justify-center gap-2 cursor-pointer"
                                >
                                    <i className="fa-solid fa-video"></i>
                                    <span>Accept &amp; Join</span>
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })}
        </div>
    );
}
