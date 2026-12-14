import { useEffect, useRef } from "react";

export function RemoteParticipantAudio({ stream, onAutoplayBlocked }) {
    const audioRef = useRef(null);

    useEffect(() => {
        const audioEl = audioRef.current;
        if (!audioEl || !stream) return;

        if (audioEl.srcObject !== stream) {
            audioEl.srcObject = stream;
        }

        const tryPlay = () => {
            if (audioEl) {
                audioEl.play().then(() => {
                    if (onAutoplayBlocked) onAutoplayBlocked(false);
                }).catch((err) => {
                    console.warn("[RemoteAudio] Autoplay pending user interaction:", err.message);
                    if (onAutoplayBlocked) onAutoplayBlocked(true);
                });
            }
        };

        tryPlay();

        const onAddTrack = () => tryPlay();
        stream.addEventListener("addtrack", onAddTrack);

        stream.getAudioTracks().forEach((track) => {
            track.addEventListener("unmute", tryPlay);
        });

        const onUserInteraction = () => {
            tryPlay();
        };

        window.addEventListener("click", onUserInteraction);
        window.addEventListener("touchstart", onUserInteraction);
        window.addEventListener("keydown", onUserInteraction);

        return () => {
            stream.removeEventListener("addtrack", onAddTrack);
            stream.getAudioTracks().forEach((track) => {
                track.removeEventListener("unmute", tryPlay);
            });
            window.removeEventListener("click", onUserInteraction);
            window.removeEventListener("touchstart", onUserInteraction);
            window.removeEventListener("keydown", onUserInteraction);
        };
    }, [stream, onAutoplayBlocked]);

    return (
        <audio
            ref={audioRef}
            autoPlay
            playsInline
            style={{ display: "none" }}
        />
    );
}

export function ParticipantVideo({ stream, isLocal = false, contain = false, onVideoElement = null }) {
    const internalRef = useRef(null);

    useEffect(() => {
        const el = internalRef.current;
        if (!el) return;
        el.muted = true;
        el.defaultMuted = true;

        if (!stream) {
            el.srcObject = null;
            return;
        }

        if (el.srcObject !== stream) {
            el.srcObject = stream;
        }

        const tryPlay = () => {
            if (el && el.paused) {
                el.play().catch(() => {});
            }
        };

        tryPlay();

        const onTrackEvent = () => tryPlay();
        stream.addEventListener("addtrack", onTrackEvent);
        stream.getVideoTracks().forEach((track) => {
            track.addEventListener("unmute", onTrackEvent);
        });

        return () => {
            stream.removeEventListener("addtrack", onTrackEvent);
            stream.getVideoTracks().forEach((track) => {
                track.removeEventListener("unmute", onTrackEvent);
            });
        };
    }, [stream]);

    return (
        <video
            ref={(el) => {
                internalRef.current = el;
                if (onVideoElement) onVideoElement(el);
                if (el) {
                    el.muted = true;
                    el.defaultMuted = true;
                    if (stream && el.srcObject !== stream) {
                        el.srcObject = stream;
                    }
                    if (stream && el.paused) {
                        el.play().catch(() => {});
                    }
                }
            }}
            autoPlay
            playsInline
            muted
            className={`w-full h-full ${contain ? "object-contain" : "object-cover"} ${isLocal ? "-scale-x-100" : ""}`}
        />
    );
}
