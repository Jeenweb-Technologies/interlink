import { useState, useRef, useEffect, useCallback } from "react";
import { ParticipantVideo } from "./MeetingMediaPrimitives";
import { useTaskTimer } from "../../context/TaskTimerContext";

const CARD_WIDTH = 320;
const CARD_APPROX_HEIGHT = 276;
const PILL_APPROX_WIDTH = 340;
const PILL_APPROX_HEIGHT = 56;
const EDGE_PADDING = 16;

export default function FloatingMeetingWindow({
    meeting,
    roomCode,
    elapsedSeconds,
    formatDuration,
    participantCount,
    isHost,
    isMicMuted,
    isCamOff,
    isScreenSharing,
    isRecording,
    unreadChatCount,
    waitingCount,
    previewTile,
    localSelfTile,
    onToggleMic,
    onToggleCam,
    onToggleScreenShare,
    onMaximize,
    onLeave
}) {
    const { activeTimer } = useTaskTimer();
    const [isCompactPill, setIsCompactPill] = useState(false);
    const [customPos, setCustomPos] = useState(null);
    const [viewport, setViewport] = useState(() => ({
        vw: typeof window !== "undefined" ? window.innerWidth : 1280,
        vh: typeof window !== "undefined" ? window.innerHeight : 720
    }));

    const containerRef = useRef(null);
    const dragStateRef = useRef(null);

    const clampCoords = useCallback((x, y, vw, vh, compact) => {
        const w = compact ? PILL_APPROX_WIDTH : CARD_WIDTH;
        const h = compact ? PILL_APPROX_HEIGHT : CARD_APPROX_HEIGHT;
        return {
            x: Math.min(Math.max(EDGE_PADDING, x), Math.max(EDGE_PADDING, vw - w - EDGE_PADDING)),
            y: Math.min(Math.max(EDGE_PADDING, y), Math.max(EDGE_PADDING, vh - h - EDGE_PADDING))
        };
    }, []);

    // Keep within viewport on window resize
    useEffect(() => {
        const handleResize = () => {
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            setViewport({ vw, vh });
        };
        window.addEventListener("resize", handleResize);
        return () => window.removeEventListener("resize", handleResize);
    }, []);

    const bottomGap = activeTimer ? 92 : 24;
    const rightPadding = viewport.vw >= 1024 ? 78 : 24;
    const defaultPos = clampCoords(
        viewport.vw - (isCompactPill ? PILL_APPROX_WIDTH : CARD_WIDTH) - rightPadding,
        viewport.vh - (isCompactPill ? PILL_APPROX_HEIGHT : CARD_APPROX_HEIGHT) - bottomGap,
        viewport.vw,
        viewport.vh,
        isCompactPill
    );

    const position = customPos
        ? clampCoords(customPos.x, customPos.y, viewport.vw, viewport.vh, isCompactPill)
        : defaultPos;

    const handlePointerDown = (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        const startPos = position;
        dragStateRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: startPos.x,
            origY: startPos.y
        };

        const handlePointerMove = (moveEvent) => {
            if (!dragStateRef.current) return;
            const dx = moveEvent.clientX - dragStateRef.current.startX;
            const dy = moveEvent.clientY - dragStateRef.current.startY;
            setCustomPos(
                clampCoords(
                    dragStateRef.current.origX + dx,
                    dragStateRef.current.origY + dy,
                    window.innerWidth,
                    window.innerHeight,
                    isCompactPill
                )
            );
        };

        const handlePointerUp = () => {
            dragStateRef.current = null;
            window.removeEventListener("pointermove", handlePointerMove);
            window.removeEventListener("pointerup", handlePointerUp);
        };

        window.addEventListener("pointermove", handlePointerMove);
        window.addEventListener("pointerup", handlePointerUp);
    };

    const stopDragPropagation = (e) => {
        e.stopPropagation();
    };

    const meetingTitle = meeting?.title || "Active Meeting";

    if (isCompactPill) {
        return (
            <div
                ref={containerRef}
                style={{ left: `${position.x}px`, top: `${position.y}px` }}
                className="fixed z-[65] select-none animate-in fade-in zoom-in-95 duration-150"
            >
                <div
                    onPointerDown={handlePointerDown}
                    className="bg-slate-900/95 hover:bg-slate-900 text-white px-3.5 py-2 rounded-full shadow-2xl shadow-black/50 border border-white/15 backdrop-blur-xl flex items-center gap-2.5 cursor-grab active:cursor-grabbing"
                >
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                    <span className="font-mono text-xs font-bold text-emerald-300 shrink-0">
                        {formatDuration(elapsedSeconds)}
                    </span>

                    <div className="h-4 w-px bg-white/15 shrink-0" />

                    <button
                        type="button"
                        onPointerDown={stopDragPropagation}
                        onClick={() => onMaximize()}
                        className="text-xs font-bold text-white hover:text-[var(--org-rail-accent)] truncate max-w-[130px] text-left cursor-pointer"
                        title="Return to meeting room"
                    >
                        {meetingTitle}
                    </button>

                    {isRecording && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-600 text-[9px] font-black uppercase animate-pulse shrink-0">
                            REC
                        </span>
                    )}

                    <div className="flex items-center gap-1 ml-1" onPointerDown={stopDragPropagation}>
                        <button
                            type="button"
                            onClick={onToggleMic}
                            className={`w-7 h-7 rounded-full flex items-center justify-center text-xs transition-colors cursor-pointer ${
                                isMicMuted
                                    ? "bg-rose-600 text-white"
                                    : "bg-white/10 hover:bg-white/20 text-white"
                            }`}
                            title={isMicMuted ? "Unmute Microphone" : "Mute Microphone"}
                        >
                            <i className={`fa-solid ${isMicMuted ? "fa-microphone-slash" : "fa-microphone"}`} />
                        </button>

                        <button
                            type="button"
                            onClick={() => setIsCompactPill(false)}
                            className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 flex items-center justify-center text-xs transition-colors cursor-pointer"
                            title="Show video preview"
                        >
                            <i className="fa-solid fa-chevron-up" />
                        </button>

                        <button
                            type="button"
                            onClick={() => onMaximize()}
                            className="w-7 h-7 rounded-full hover:opacity-90 text-white flex items-center justify-center text-xs transition-opacity cursor-pointer"
                            style={{ backgroundColor: "var(--org-rail-accent)" }}
                            title="Return to full meeting"
                        >
                            <i className="fa-solid fa-expand" />
                        </button>

                        <button
                            type="button"
                            onClick={onLeave}
                            className="w-7 h-7 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center text-xs transition-colors cursor-pointer"
                            title={isHost ? "End Meeting" : "Leave Meeting"}
                        >
                            <i className="fa-solid fa-phone-slash" />
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    const showLocalPipCorner = Boolean(
        localSelfTile &&
        previewTile &&
        !previewTile.isLocal &&
        !localSelfTile.camOff &&
        localSelfTile.stream
    );

    return (
        <div
            ref={containerRef}
            style={{ left: `${position.x}px`, top: `${position.y}px`, width: `${CARD_WIDTH}px` }}
            className="fixed z-[65] select-none animate-in fade-in zoom-in-95 duration-200"
        >
            <div className="bg-slate-900/95 backdrop-blur-xl border border-white/15 rounded-2xl shadow-2xl shadow-black/60 text-white overflow-hidden">
                {/* Drag Header */}
                <div
                    onPointerDown={handlePointerDown}
                    className="px-3 py-2 bg-slate-950/80 border-b border-white/10 flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing"
                >
                    <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                        <span className="text-xs font-bold text-white truncate" title={meetingTitle}>
                            {meetingTitle}
                        </span>
                        {isRecording && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-600 text-[9px] font-black uppercase animate-pulse shrink-0">
                                REC
                            </span>
                        )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0" onPointerDown={stopDragPropagation}>
                        <span className="font-mono text-[10px] font-semibold text-emerald-300 bg-white/5 px-1.5 py-0.5 rounded">
                            {formatDuration(elapsedSeconds)}
                        </span>
                        <span
                            className="text-[10px] font-bold text-slate-300 bg-white/5 px-1.5 py-0.5 rounded flex items-center gap-1"
                            title={`${participantCount} in call`}
                        >
                            <i
                                className="fa-solid fa-users text-[9px]"
                                style={{ color: "color-mix(in srgb, var(--org-rail-accent) 40%, #ffffff)" }}
                            />
                            {participantCount}
                        </span>
                        <button
                            type="button"
                            onClick={() => setIsCompactPill(true)}
                            className="w-6 h-6 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center text-[11px] transition-colors cursor-pointer"
                            title="Collapse to compact pill"
                        >
                            <i className="fa-solid fa-chevron-down" />
                        </button>
                        <button
                            type="button"
                            onClick={() => onMaximize()}
                            className="w-6 h-6 rounded-lg hover:opacity-90 text-white flex items-center justify-center text-[11px] transition-opacity cursor-pointer"
                            style={{ backgroundColor: "var(--org-rail-accent)" }}
                            title="Expand to full meeting"
                        >
                            <i className="fa-solid fa-expand" />
                        </button>
                    </div>
                </div>

                {/* Video / Audio Stage Preview */}
                <div className="relative aspect-video bg-slate-950 flex items-center justify-center overflow-hidden group">
                    {previewTile && !previewTile.camOff && previewTile.stream ? (
                        <ParticipantVideo
                            stream={previewTile.stream}
                            isLocal={Boolean(previewTile.isLocal && !previewTile.isScreenShare)}
                            contain={Boolean(previewTile.isScreenShare)}
                        />
                    ) : (
                        <div className="flex flex-col items-center justify-center gap-2 p-4 text-center">
                            <div
                                className="w-14 h-14 rounded-full border flex items-center justify-center text-xl font-black text-white shadow-inner"
                                style={{
                                    backgroundColor: "color-mix(in srgb, var(--org-rail-accent) 35%, transparent)",
                                    borderColor: "color-mix(in srgb, var(--org-rail-accent) 45%, transparent)",
                                }}
                            >
                                {previewTile?.displayName ? previewTile.displayName[0].toUpperCase() : "M"}
                            </div>
                            <div className="space-y-0.5">
                                <p className="text-xs font-bold text-slate-200 truncate max-w-[240px]">
                                    {previewTile?.isScreenShare
                                        ? "You are sharing your screen"
                                        : previewTile?.displayName || "Audio Connected"}
                                </p>
                                <p className="text-[10px] text-slate-400">
                                    {isScreenSharing ? "Screen share live across modules" : `Room ${roomCode}`}
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Preview Label Badge */}
                    {previewTile && (
                        <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded-md bg-black/65 backdrop-blur-md border border-white/10 text-[10px] font-bold text-white flex items-center gap-1.5 max-w-[200px]">
                            {previewTile.isScreenShare && (
                                <i className="fa-solid fa-desktop text-emerald-400 text-[9px]" />
                            )}
                            <span className="truncate">
                                {previewTile.subtitle || previewTile.displayName}
                            </span>
                        </div>
                    )}

                    {/* Mini Local Camera Self-View Corner */}
                    {showLocalPipCorner && (
                        <div className="absolute bottom-2 right-2 w-20 aspect-video rounded-lg overflow-hidden border border-white/25 bg-slate-900 shadow-lg">
                            <ParticipantVideo stream={localSelfTile.stream} isLocal={true} />
                        </div>
                    )}

                    {/* Unread Chat & Waiting Room Quick Badges */}
                    {(unreadChatCount > 0 || (isHost && waitingCount > 0)) && (
                        <div className="absolute top-2 left-2 flex items-center gap-1.5">
                            {unreadChatCount > 0 && (
                                <button
                                    type="button"
                                    onClick={() => onMaximize("chat")}
                                    className="px-2 py-0.5 rounded-full bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-[10px] flex items-center gap-1 shadow-md cursor-pointer"
                                    title="Open in-meeting chat"
                                >
                                    <i className="fa-solid fa-comments text-[9px]" />
                                    <span>{unreadChatCount}</span>
                                </button>
                            )}
                            {isHost && waitingCount > 0 && (
                                <button
                                    type="button"
                                    onClick={() => onMaximize("host")}
                                    className="px-2 py-0.5 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[10px] flex items-center gap-1 shadow-md animate-pulse cursor-pointer"
                                    title="Admit waiting participants"
                                >
                                    <i className="fa-solid fa-door-open text-[9px]" />
                                    <span>{waitingCount} waiting</span>
                                </button>
                            )}
                        </div>
                    )}

                    {/* Hover Overlay to Return to Meeting */}
                    <button
                        type="button"
                        onClick={() => onMaximize()}
                        className="absolute top-2 right-2 px-2.5 py-1 rounded-lg bg-black/65 hover:bg-[var(--org-rail-accent)] border border-white/15 text-[10px] font-bold text-white opacity-0 group-hover:opacity-100 transition-all flex items-center gap-1 cursor-pointer backdrop-blur-md"
                    >
                        <i className="fa-solid fa-up-right-and-down-left-from-center text-[9px]" />
                        <span>Return</span>
                    </button>
                </div>

                {/* Quick Controls Footer */}
                <div className="px-3 py-2.5 bg-slate-900 border-t border-white/10 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                        <button
                            type="button"
                            onClick={onToggleMic}
                            className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs transition-all cursor-pointer ${
                                isMicMuted
                                    ? "bg-rose-600 text-white shadow-sm shadow-rose-600/30"
                                    : "bg-slate-800 hover:bg-slate-700 text-white border border-white/10"
                            }`}
                            title={isMicMuted ? "Unmute Microphone" : "Mute Microphone"}
                        >
                            <i className={`fa-solid ${isMicMuted ? "fa-microphone-slash" : "fa-microphone"}`} />
                        </button>

                        <button
                            type="button"
                            onClick={onToggleCam}
                            className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs transition-all cursor-pointer ${
                                isCamOff
                                    ? "bg-rose-600 text-white shadow-sm shadow-rose-600/30"
                                    : "bg-slate-800 hover:bg-slate-700 text-white border border-white/10"
                            }`}
                            title={isCamOff ? "Turn On Camera" : "Turn Off Camera"}
                        >
                            <i className={`fa-solid ${isCamOff ? "fa-video-slash" : "fa-video"}`} />
                        </button>

                        <button
                            type="button"
                            onClick={onToggleScreenShare}
                            className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs transition-all cursor-pointer ${
                                isScreenSharing
                                    ? "bg-emerald-600 text-white shadow-sm shadow-emerald-600/30"
                                    : "bg-slate-800 hover:bg-slate-700 text-white border border-white/10"
                            }`}
                            title={isScreenSharing ? "Stop Sharing Screen" : "Share Screen"}
                        >
                            <i className="fa-solid fa-desktop" />
                        </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                        <button
                            type="button"
                            onClick={() => onMaximize()}
                            className="px-2.5 py-1.5 rounded-xl hover:opacity-90 text-white text-[11px] font-bold flex items-center gap-1 transition-opacity cursor-pointer"
                            style={{ backgroundColor: "var(--org-rail-accent)" }}
                            title="Return to full meeting room"
                        >
                            <i className="fa-solid fa-expand text-[10px]" />
                            <span>Expand</span>
                        </button>

                        <button
                            type="button"
                            onClick={onLeave}
                            className="px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                            title={isHost ? "End Meeting" : "Leave Meeting"}
                        >
                            <i className="fa-solid fa-phone-slash text-[10px]" />
                            <span>{isHost ? "End" : "Leave"}</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
