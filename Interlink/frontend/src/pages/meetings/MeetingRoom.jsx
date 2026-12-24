import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import toast from "react-hot-toast";
import {
    getMeetingDetails,
    endMeeting,
    saveMeetingRecording
} from "../../api/meetingApi";
import { getMeetingSocket } from "../../utils/meetingSocket";
import { useActiveMeeting } from "../../context/ActiveMeetingContext";
import { RemoteParticipantAudio, ParticipantVideo } from "../../components/meetings/MeetingMediaPrimitives";
import FloatingMeetingWindow from "../../components/meetings/FloatingMeetingWindow";
import MeetingWhiteboard from "../../components/meetings/MeetingWhiteboard";
import HostControlsDrawer from "../../components/meetings/HostControlsDrawer";
import MeetingChatDrawer from "../../components/meetings/MeetingChatDrawer";
import MeetingNotesDrawer from "../../components/meetings/MeetingNotesDrawer";
import RecordingConsentModal from "../../components/meetings/RecordingConsentModal";
import ParticipantsInviteDrawer from "../../components/meetings/ParticipantsInviteDrawer";
import { ThemedButton } from "../../components/ui/ThemedControls";

export default function MeetingRoom({ roomCode, initialJoinState = {}, isMinimized = false }) {
    const {
        minimizeMeeting,
        maximizeMeeting,
        clearActiveMeeting,
        drawerTarget,
        setDrawerTarget
    } = useActiveMeeting();

    const user = useMemo(() => {
        try {
            return JSON.parse(localStorage.getItem("user") || "{}");
        } catch {
            return {};
        }
    }, []);
    const isAuthenticated = Boolean(localStorage.getItem("token") && user?.id);
    const preJoinState = initialJoinState || {};

    // Meeting & Token State
    const [meeting, setMeeting] = useState(null);
    const [loading, setLoading] = useState(true);
    const [isMeetingEnded, setIsMeetingEnded] = useState(false);
    const [isAccessRestricted, setIsAccessRestricted] = useState(false);
    const [isHost, setIsHost] = useState(false);
    const [isAutoplayBlocked, setIsAutoplayBlocked] = useState(false);

    // Media Hardware & Streams
    const [localStream, setLocalStream] = useState(null);
    const [remoteStreams, setRemoteStreams] = useState({});
    const [remoteStreamsByPeer, setRemoteStreamsByPeer] = useState({});
    const [screenStream, setScreenStream] = useState(null);
    const [isMicMuted, setIsMicMuted] = useState(preJoinState.initialMicMuted ?? false);
    const [isCamOff, setIsCamOff] = useState(preJoinState.initialCamOff ?? false);
    const [isScreenSharing, setIsScreenSharing] = useState(false);
    const [activeSpeakerId, setActiveSpeakerId] = useState(null);

    // Participants & Lobby
    const [participants, setParticipants] = useState([]);
    const [dbParticipants, setDbParticipants] = useState([]);
    const [waitingParticipants, setWaitingParticipants] = useState([]);
    const [peerMediaStates, setPeerMediaStates] = useState({});
    const [handRaised, setHandRaised] = useState(false);
    const [raisedHands, setRaisedHands] = useState(new Set());

    // In-Room Features & Drawers
    // Whiteboard mode: 'off' | 'split' | 'fullscreen'
    const [whiteboardMode, setWhiteboardMode] = useState("off");
    const [hasWhiteboardActivity, setHasWhiteboardActivity] = useState(false);
    const [isHostDrawerOpen, setIsHostDrawerOpen] = useState(false);
    const [isChatDrawerOpen, setIsChatDrawerOpen] = useState(false);
    const [isNotesDrawerOpen, setIsNotesDrawerOpen] = useState(false);
    const [isInviteDrawerOpen, setIsInviteDrawerOpen] = useState(false);
    const [showFullscreenStrip, setShowFullscreenStrip] = useState(true);
    const [pinnedTileId, setPinnedTileId] = useState(null);
    const [unreadChatCount, setUnreadChatCount] = useState(0);
    const [chatMessages, setChatMessages] = useState([]);
    const [elapsedSeconds, setElapsedSeconds] = useState(0);
    const [meetingSocket, setMeetingSocket] = useState(null);

    // Recording & Governance State
    const [isRecording, setIsRecording] = useState(false);
    const [isRecordingModalOpen, setIsRecordingModalOpen] = useState(false);
    const recordingStartTimeRef = useRef(null);

    // Host Governance Permissions
    const [permissions, setPermissions] = useState({
        canShareScreen: true,
        canEditWhiteboard: true,
        canChat: true,
        canTurnOnVideo: true
    });

    const permissionsRef = useRef(permissions);
    const isChatDrawerOpenRef = useRef(isChatDrawerOpen);
    const whiteboardModeRef = useRef(whiteboardMode);
    const isMicMutedRef = useRef(isMicMuted);
    const isCamOffRef = useRef(isCamOff);
    const isScreenSharingRef = useRef(isScreenSharing);
    const isMinimizedRef = useRef(isMinimized);
    const clearActiveMeetingRef = useRef(clearActiveMeeting);

    useEffect(() => {
        isMinimizedRef.current = isMinimized;
    }, [isMinimized]);

    useEffect(() => {
        clearActiveMeetingRef.current = clearActiveMeeting;
    }, [clearActiveMeeting]);

    useEffect(() => {
        permissionsRef.current = permissions;
    }, [permissions]);
    useEffect(() => {
        isChatDrawerOpenRef.current = isChatDrawerOpen;
    }, [isChatDrawerOpen]);
    useEffect(() => {
        whiteboardModeRef.current = whiteboardMode;
        if (whiteboardMode !== "off") {
            setHasWhiteboardActivity(false);
        }
    }, [whiteboardMode]);
    useEffect(() => {
        isMicMutedRef.current = isMicMuted;
    }, [isMicMuted]);
    useEffect(() => {
        isCamOffRef.current = isCamOff;
    }, [isCamOff]);
    useEffect(() => {
        isScreenSharingRef.current = isScreenSharing;
    }, [isScreenSharing]);

    // Elapsed meeting timer
    useEffect(() => {
        if (!meeting || isMeetingEnded) return;
        const timer = setInterval(() => {
            setElapsedSeconds((s) => s + 1);
        }, 1000);
        return () => clearInterval(timer);
    }, [meeting, isMeetingEnded]);

    // Sync local media state changes to peers
    useEffect(() => {
        if (socketRef.current && socketRef.current.connected) {
            const curScreen = screenStreamRef.current;
            const curCam = localStreamRef.current || localStream;
            socketRef.current.emit("participant_media_state", {
                roomCode,
                micMuted: isMicMuted,
                camOff: isCamOff,
                isScreenSharing,
                screenStreamId: isScreenSharing && curScreen ? curScreen.id : null,
                screenTrackId: isScreenSharing && curScreen ? (curScreen.getVideoTracks()?.[0]?.id || null) : null,
                cameraStreamId: curCam ? curCam.id : null,
                cameraTrackId: curCam ? (curCam.getVideoTracks()?.[0]?.id || null) : null
            });
        }
    }, [isMicMuted, isCamOff, isScreenSharing, screenStream, localStream, roomCode]);

    const toggleDrawer = useCallback((drawer) => {
        setIsHostDrawerOpen(drawer === "host" ? (prev) => !prev : false);
        setIsChatDrawerOpen(drawer === "chat" ? (prev) => !prev : false);
        setIsNotesDrawerOpen(drawer === "notes" ? (prev) => !prev : false);
        setIsInviteDrawerOpen(drawer === "invite" ? (prev) => !prev : false);
        if (drawer === "chat") setUnreadChatCount(0);
    }, []);

    // Open target drawer if user maximized from a floating notification badge (e.g. unread chat or waiting lobby)
    useEffect(() => {
        if (!isMinimized && drawerTarget) {
            queueMicrotask(() => {
                setIsHostDrawerOpen(drawerTarget === "host");
                setIsChatDrawerOpen(drawerTarget === "chat");
                setIsNotesDrawerOpen(drawerTarget === "notes");
                setIsInviteDrawerOpen(drawerTarget === "invite");
                if (drawerTarget === "chat") setUnreadChatCount(0);
                setDrawerTarget(null);
            });
        }
    }, [isMinimized, drawerTarget, setDrawerTarget]);

    const formatDuration = (secs) => {
        const hrs = Math.floor(secs / 3600);
        const mins = Math.floor((secs % 3600) / 60);
        const rem = secs % 60;
        const pad = (n) => String(n).padStart(2, "0");
        return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(rem)}` : `${pad(mins)}:${pad(rem)}`;
    };

    const localVideoRef = useRef(null);
    const screenVideoRef = useRef(null);
    const screenStreamRef = useRef(null);
    const peerMediaStatesRef = useRef({});
    const renegotiatePeerRef = useRef(null);
    const socketRef = useRef(null);
    const peersRef = useRef({});
    const localStreamRef = useRef(null);
    const mediaStartedRef = useRef(false);
    const mediaRecorderRef = useRef(null);
    const recordedChunksRef = useRef([]);

    useEffect(() => {
        peerMediaStatesRef.current = peerMediaStates;
    }, [peerMediaStates]);
    useEffect(() => {
        screenStreamRef.current = screenStream;
    }, [screenStream]);

    // 1. Initialize Meeting & Socket
    useEffect(() => {
        let mounted = true;

        const renegotiatePeer = async (targetSocketId, pc) => {
            if (!pc || pc.signalingState === "closed") return;
            if (pc.signalingState !== "stable") {
                const onStable = () => {
                    if (pc.signalingState === "stable") {
                        pc.removeEventListener("signalingstatechange", onStable);
                        renegotiatePeer(targetSocketId, pc);
                    }
                };
                pc.addEventListener("signalingstatechange", onStable);
                return;
            }
            try {
                const offer = await pc.createOffer({
                    offerToReceiveAudio: true,
                    offerToReceiveVideo: true
                });
                await pc.setLocalDescription(offer);
                if (socketRef.current) {
                    socketRef.current.emit("webrtc_signal", {
                        to: targetSocketId,
                        signal: {
                            type: "offer",
                            sdp: offer
                        }
                    });
                }
            } catch (err) {
                console.error("Error renegotiating peer connection:", err);
            }
        };
        renegotiatePeerRef.current = renegotiatePeer;

        const createPeerConnection = (targetSocketId, isInitiator, targetParticipant) => {
            if (peersRef.current[targetSocketId]) {
                try { peersRef.current[targetSocketId].close(); } catch (e) {}
            }

            const pc = new RTCPeerConnection({
                iceServers: [
                    { urls: "stun:stun.l.google.com:19302" },
                    { urls: "stun:stun1.l.google.com:19302" }
                ]
            });

            peersRef.current[targetSocketId] = pc;
            pc._pendingCandidates = [];
            pc._screenSenders = [];

            // Add local camera/mic tracks if available
            const curStream = localStreamRef.current;
            if (curStream) {
                curStream.getTracks().forEach((track) => {
                    pc.addTrack(track, curStream);
                });
            }

            // Ensure transceivers exist for both audio and video so SDP always has m-lines
            const hasAudio = curStream?.getAudioTracks().length > 0;
            const hasVideo = curStream?.getVideoTracks().length > 0;
            if (!hasAudio) {
                try { pc.addTransceiver("audio", { direction: "sendrecv" }); } catch (e) {}
            }
            if (!hasVideo) {
                try { pc.addTransceiver("video", { direction: "sendrecv" }); } catch (e) {}
            }

            // If we are initiating while already sharing screen, attach screen share tracks as a separate stream
            if (isInitiator && screenStreamRef.current) {
                const sStream = screenStreamRef.current;
                sStream.getTracks().forEach((sTrack) => {
                    try {
                        const sender = pc.addTrack(sTrack, sStream);
                        pc._screenSenders.push(sender);
                    } catch (e) {}
                });
            }

            pc.onicecandidate = (event) => {
                if (event.candidate && socketRef.current) {
                    socketRef.current.emit("webrtc_signal", {
                        to: targetSocketId,
                        signal: {
                            type: "candidate",
                            candidate: event.candidate
                        }
                    });
                }
            };

            const attachPeerStreamKeys = (obj, valFn) => {
                obj[targetSocketId] = valFn(obj[targetSocketId]);
                if (targetParticipant?.id) obj[targetParticipant.id] = valFn(obj[targetParticipant.id]);
                if (targetParticipant?.socketId) obj[targetParticipant.socketId] = valFn(obj[targetParticipant.socketId]);
                if (targetParticipant?.user_id) obj[`user_${targetParticipant.user_id}`] = valFn(obj[`user_${targetParticipant.user_id}`]);
            };

            pc.ontrack = (event) => {
                const incomingStream = (event.streams && event.streams[0]) || new MediaStream([event.track]);
                const streamId = incomingStream.id;

                setRemoteStreamsByPeer((prev) => {
                    const next = { ...prev };
                    attachPeerStreamKeys(next, (existingMap) => ({
                        ...(existingMap || {}),
                        [streamId]: incomingStream
                    }));
                    return next;
                });

                event.track.onended = () => {
                    if (incomingStream.getTracks().every((t) => t.readyState === "ended")) {
                        setRemoteStreamsByPeer((prev) => {
                            const next = { ...prev };
                            attachPeerStreamKeys(next, (existingMap) => {
                                if (!existingMap || !existingMap[streamId]) return existingMap;
                                const copy = { ...existingMap };
                                delete copy[streamId];
                                return copy;
                            });
                            return next;
                        });
                    }
                };

                // Keep remoteStreams for primary camera/audio (skip known screen share stream)
                const rm = peerMediaStatesRef.current[targetSocketId] || peerMediaStatesRef.current[targetParticipant?.id] || {};
                const isKnownScreen =
                    (rm.screenStreamId && streamId === rm.screenStreamId) ||
                    (rm.screenTrackId && event.track.id === rm.screenTrackId);

                if (!isKnownScreen) {
                    setRemoteStreams((prev) => {
                        let stream = (event.streams && event.streams[0]) ? event.streams[0] : prev[targetSocketId];
                        if (!stream) {
                            stream = new MediaStream([event.track]);
                        } else if (!stream.getTracks().some((t) => t.id === event.track.id)) {
                            stream.addTrack(event.track);
                        }
                        const next = { ...prev, [targetSocketId]: stream };
                        if (targetParticipant?.id) next[targetParticipant.id] = stream;
                        if (targetParticipant?.socketId) next[targetParticipant.socketId] = stream;
                        if (targetParticipant?.user_id) next[`user_${targetParticipant.user_id}`] = stream;
                        return next;
                    });
                }
            };

            pc.onconnectionstatechange = () => {
                if (pc.connectionState === "disconnected" || pc.connectionState === "failed" || pc.connectionState === "closed") {
                    setRemoteStreams((prev) => {
                        const next = { ...prev };
                        delete next[targetSocketId];
                        if (targetParticipant?.id) delete next[targetParticipant.id];
                        if (targetParticipant?.socketId) delete next[targetParticipant.socketId];
                        if (targetParticipant?.user_id) delete next[`user_${targetParticipant.user_id}`];
                        return next;
                    });
                    setRemoteStreamsByPeer((prev) => {
                        const next = { ...prev };
                        delete next[targetSocketId];
                        if (targetParticipant?.id) delete next[targetParticipant.id];
                        if (targetParticipant?.socketId) delete next[targetParticipant.socketId];
                        if (targetParticipant?.user_id) delete next[`user_${targetParticipant.user_id}`];
                        return next;
                    });
                }
            };

            if (isInitiator) {
                (async () => {
                    try {
                        const offer = await pc.createOffer({
                            offerToReceiveAudio: true,
                            offerToReceiveVideo: true
                        });
                        await pc.setLocalDescription(offer);
                        if (socketRef.current) {
                            socketRef.current.emit("webrtc_signal", {
                                to: targetSocketId,
                                signal: {
                                    type: "offer",
                                    sdp: offer
                                }
                            });
                        }
                    } catch (err) {
                        console.error("Error creating WebRTC offer:", err);
                    }
                })();
            }

            return pc;
        };

        const initRoom = async () => {
            try {
                const res = await getMeetingDetails(roomCode);
                if (!mounted) return;

                if (res.data?.success && res.data.meeting) {
                    const m = res.data.meeting;
                    setMeeting(m);

                    // If meeting is already ended or cancelled, do not start room or hardware
                    if (m.status === "ended" || m.status === "cancelled") {
                        setIsMeetingEnded(true);
                        setLoading(false);
                        return;
                    }

                    const userIsHost = Boolean(user.id && user.id === m.host_id);
                    setIsHost(userIsHost);

                    const myUserId = user.id;
                    const myDisplayName = preJoinState.displayName || user.name || "Guest";

                    // Live video grid begins empty and is populated purely by active WebRTC/Socket peers
                    setParticipants([]);
                    setDbParticipants(res.data.participants || []);
                    setWaitingParticipants((res.data.participants || []).filter((p) => p.status === "waiting_room"));
                } else {
                    toast.error("Meeting not found");
                    clearActiveMeetingRef.current("/meetings", { replace: true });
                    return;
                }

                // Connect to meeting socket room
                const socket = getMeetingSocket();
                socketRef.current = socket;
                setMeetingSocket(socket);

                const myIdentity = user.id ? `user_${user.id}` : `guest_${Date.now()}`;
                const myDisplayName = preJoinState.displayName || user.name || "Guest";
                const myUserId = user.id;

                // Helper to check if a participant object is the local user
                const isSelf = (p) => {
                    if (!p) return false;
                    if (socketRef.current && p.socketId && p.socketId === socketRef.current.id) return true;
                    if (myIdentity && p.id && String(p.id) === String(myIdentity)) return true;

                    const pUserId = p.user_id || (typeof p.id === "string" && p.id.startsWith("user_") ? p.id.replace("user_", "") : p.id);
                    if (myUserId && pUserId && String(pUserId) === String(myUserId)) return true;

                    const pName = p.name || p.display_name || p.guest_name;
                    if (pName && myDisplayName && pName === myDisplayName && !pUserId && !myUserId) return true;

                    return false;
                };

                // Helper to check if two participant entries correspond to the same human/peer
                const isSamePeer = (p1, p2) => {
                    if (!p1 || !p2) return false;
                    if (p1.socketId && p2.socketId && p1.socketId === p2.socketId) return true;
                    if (p1.id && p2.id && String(p1.id) === String(p2.id)) return true;

                    const p1UserId = p1.user_id || (typeof p1.id === "string" && p1.id.startsWith("user_") ? p1.id.replace("user_", "") : null);
                    const p2UserId = p2.user_id || (typeof p2.id === "string" && p2.id.startsWith("user_") ? p2.id.replace("user_", "") : null);
                    if (p1UserId && p2UserId && String(p1UserId) === String(p2UserId)) return true;

                    if (p1.role === "host" && p2.role === "host") return true;

                    return false;
                };

                socket.emit("join_meeting_room", {
                    roomCode,
                    participant: {
                        id: myIdentity,
                        user_id: myUserId,
                        name: myDisplayName,
                        role: user.id && user.id === res.data.meeting.host_id ? "host" : "participant"
                    },
                    mediaState: {
                        micMuted: isMicMutedRef.current,
                        camOff: isCamOffRef.current,
                        isScreenSharing: isScreenSharingRef.current,
                        screenStreamId: isScreenSharingRef.current && screenStreamRef.current ? screenStreamRef.current.id : null,
                        screenTrackId: isScreenSharingRef.current && screenStreamRef.current ? (screenStreamRef.current.getVideoTracks()?.[0]?.id || null) : null,
                        cameraStreamId: localStreamRef.current ? localStreamRef.current.id : null,
                        cameraTrackId: localStreamRef.current ? (localStreamRef.current.getVideoTracks()?.[0]?.id || null) : null
                    }
                });

                // Socket Event Handlers
                socket.on("existing_meeting_peers", ({ peers }) => {
                    if (!peers || !Array.isArray(peers)) return;

                    setPeerMediaStates((prev) => {
                        const next = { ...prev };
                        peers.forEach(({ socketId, participant }) => {
                            if (participant?.mediaState) {
                                if (socketId) next[socketId] = participant.mediaState;
                                if (participant.id) next[participant.id] = participant.mediaState;
                            }
                        });
                        return next;
                    });

                    setParticipants((prev) => {
                        const next = [...prev];
                        peers.forEach(({ socketId, participant }) => {
                            const partWithSocket = { ...(participant || {}), socketId };
                            if (isSelf(partWithSocket)) return;

                            const existingIdx = next.findIndex((p) => isSamePeer(p, partWithSocket));
                            if (existingIdx >= 0) {
                                next[existingIdx] = { ...next[existingIdx], ...partWithSocket };
                            } else {
                                next.push(partWithSocket);
                            }
                        });
                        return next;
                    });

                    // Initiate WebRTC connection to each existing peer
                    peers.forEach(({ socketId, participant }) => {
                        const partWithSocket = { ...(participant || {}), socketId };
                        if (!isSelf(partWithSocket)) {
                            createPeerConnection(socketId, true, participant);
                        }
                    });
                });

                socket.on("webrtc_signal", async ({ from, fromParticipant, signal }) => {
                    if (!from || !signal) return;

                    try {
                        if (signal.type === "offer") {
                            const existingPc = peersRef.current[from];
                            const isNewPc = !existingPc || existingPc.signalingState === "closed";
                            const pc = isNewPc
                                ? createPeerConnection(from, false, fromParticipant)
                                : existingPc;

                            await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));

                            if (pc._pendingCandidates && pc._pendingCandidates.length > 0) {
                                for (const cand of pc._pendingCandidates) {
                                    await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
                                }
                                pc._pendingCandidates = [];
                            }

                            // Ensure transceivers on answerer are set to sendrecv so host audio/video are always transmitted
                            pc.getTransceivers().forEach((t) => {
                                if (t.direction === "recvonly") {
                                    t.direction = "sendrecv";
                                }
                            });

                            const answer = await pc.createAnswer();
                            await pc.setLocalDescription(answer);

                            socket.emit("webrtc_signal", {
                                to: from,
                                signal: {
                                    type: "answer",
                                    sdp: answer
                                }
                            });

                            // If this peer just connected while we are already sharing screen, add screen tracks & renegotiate
                            if (isNewPc && screenStreamRef.current) {
                                const sStream = screenStreamRef.current;
                                sStream.getTracks().forEach((sTrack) => {
                                    try {
                                        const sender = pc.addTrack(sTrack, sStream);
                                        if (!pc._screenSenders) pc._screenSenders = [];
                                        pc._screenSenders.push(sender);
                                    } catch (e) {}
                                });
                                renegotiatePeer(from, pc);
                            }
                        } else if (signal.type === "answer") {
                            const pc = peersRef.current[from];
                            if (pc) {
                                await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
                                if (pc._pendingCandidates && pc._pendingCandidates.length > 0) {
                                    for (const cand of pc._pendingCandidates) {
                                        await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
                                    }
                                    pc._pendingCandidates = [];
                                }
                            }
                        } else if (signal.type === "candidate") {
                            const pc = peersRef.current[from];
                            if (pc) {
                                if (pc.remoteDescription && pc.remoteDescription.type) {
                                    await pc.addIceCandidate(new RTCIceCandidate(signal.candidate)).catch(() => {});
                                } else {
                                    if (!pc._pendingCandidates) pc._pendingCandidates = [];
                                    pc._pendingCandidates.push(signal.candidate);
                                }
                            }
                        }
                    } catch (err) {
                        console.error("Error processing WebRTC signal:", err);
                    }
                });

                socket.on("peer_joined", ({ participant, socketId }) => {
                    const partWithSocket = { ...(participant || {}), socketId };
                    // Ignore self
                    if (isSelf(partWithSocket)) {
                        return;
                    }
                    const displayName = participant?.name || participant?.display_name || "A participant";
                    toast.success(`${displayName} joined the room`);
                    setParticipants((prev) => {
                        const existingIdx = prev.findIndex((p) => isSamePeer(p, partWithSocket));
                        if (existingIdx >= 0) {
                            const next = [...prev];
                            next[existingIdx] = { ...next[existingIdx], ...partWithSocket };
                            return next;
                        }
                        return [...prev, partWithSocket];
                    });

                    // Sync current media state to newcomer
                    if (socketRef.current) {
                        const curScreen = screenStreamRef.current;
                        const curCam = localStreamRef.current;
                        socketRef.current.emit("participant_media_state", {
                            roomCode,
                            micMuted: isMicMutedRef.current,
                            camOff: isCamOffRef.current,
                            isScreenSharing: isScreenSharingRef.current,
                            screenStreamId: isScreenSharingRef.current && curScreen ? curScreen.id : null,
                            screenTrackId: isScreenSharingRef.current && curScreen ? (curScreen.getVideoTracks()?.[0]?.id || null) : null,
                            cameraStreamId: curCam ? curCam.id : null,
                            cameraTrackId: curCam ? (curCam.getVideoTracks()?.[0]?.id || null) : null
                        });
                    }

                    if (participant?.mediaState) {
                        setPeerMediaStates((prev) => ({
                            ...prev,
                            ...(socketId ? { [socketId]: participant.mediaState } : {}),
                            ...(participant.id ? { [participant.id]: participant.mediaState } : {})
                        }));
                    }

                    // Sync current room permissions to newcomer if this client is host
                    if (userIsHost && socketRef.current) {
                        socketRef.current.emit("host_control_action", {
                            roomCode,
                            action: "update_permissions",
                            payload: permissionsRef.current
                        });
                    }
                });

                socket.on("participant_media_state", ({ socketId, participantId, micMuted, camOff, isScreenSharing: peerSharing, screenStreamId, screenTrackId, cameraStreamId, cameraTrackId }) => {
                    const nextState = {
                        micMuted: Boolean(micMuted),
                        camOff: Boolean(camOff),
                        isScreenSharing: Boolean(peerSharing),
                        screenStreamId: screenStreamId || null,
                        screenTrackId: screenTrackId || null,
                        cameraStreamId: cameraStreamId || null,
                        cameraTrackId: cameraTrackId || null
                    };
                    setPeerMediaStates((prev) => ({
                        ...prev,
                        ...(socketId ? { [socketId]: nextState } : {}),
                        ...(participantId ? { [participantId]: nextState } : {})
                    }));
                });

                socket.on("meeting_participants_updated", ({ participants: updatedList }) => {
                    if (Array.isArray(updatedList)) {
                        setDbParticipants(updatedList);
                        setWaitingParticipants(updatedList.filter((p) => p.status === "waiting_room"));
                    }
                });

                socket.on("meeting_invite_responded", ({ userName, response }) => {
                    if (response === "declined") {
                        toast(`${userName || "Participant"} declined the meeting invite`, { icon: "📵" });
                    }
                });

                socket.on("whiteboard_draw", () => {
                    if (whiteboardModeRef.current === "off") {
                        setHasWhiteboardActivity(true);
                    }
                });

                socket.on("peer_left", ({ socketId, participantId }) => {
                    if (socketId && peersRef.current[socketId]) {
                        try { peersRef.current[socketId].close(); } catch (e) {}
                        delete peersRef.current[socketId];
                    }
                    setRemoteStreams((prev) => {
                        const next = { ...prev };
                        if (socketId) delete next[socketId];
                        if (participantId) delete next[participantId];
                        return next;
                    });
                    setRemoteStreamsByPeer((prev) => {
                        const next = { ...prev };
                        if (socketId) delete next[socketId];
                        if (participantId) delete next[participantId];
                        return next;
                    });
                    setParticipants((prev) =>
                        prev.filter((p) => p.socketId !== socketId && p.id !== participantId && p.identity !== participantId)
                    );
                });

                socket.on("lobby_updated", (data) => {
                    const partId = data.participantId || data.id;
                    setWaitingParticipants((prev) => {
                        if (prev.some((p) => (p.id || p.participantId) === partId)) return prev;
                        return [...prev, data];
                    });
                    const displayName = data.display_name || data.name || "A guest";
                    toast((t) => (
                        <div className="flex items-center gap-2 text-xs">
                            <i className="fa-solid fa-door-open text-amber-500"></i>
                            <span>{displayName} is waiting in the lobby.</span>
                        </div>
                    ));
                });

                socket.on("participant_admitted", ({ participantId }) => {
                    setWaitingParticipants((prev) => prev.filter((p) => (p.id || p.participantId) !== participantId));
                });

                socket.on("meeting_chat_message", (msg) => {
                    setChatMessages((prev) => [...prev, msg]);
                    if (!isChatDrawerOpenRef.current) {
                        setUnreadChatCount((c) => c + 1);
                    }
                });

                socket.on("meeting_raise_hand", ({ participantId, participantName, raised }) => {
                    setRaisedHands((prev) => {
                        const next = new Set(prev);
                        if (raised) next.add(participantId);
                        else next.delete(participantId);
                        return next;
                    });
                    if (raised) {
                        toast(`${participantName} raised their hand ✋`);
                    }
                });

                socket.on("meeting_ended", () => {
                    setIsMeetingEnded(true);
                    if (localStreamRef.current) {
                        localStreamRef.current.getTracks().forEach((t) => t.stop());
                    }
                    if (screenStreamRef.current) {
                        screenStreamRef.current.getTracks().forEach((t) => t.stop());
                    }
                    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
                        try { mediaRecorderRef.current.stop(); } catch (_) {}
                    }

                    const historyPath = res.data?.meeting?.id ? `/meetings/history/${res.data.meeting.id}` : "/meetings";
                    if (isMinimizedRef.current) {
                        toast("The meeting has concluded.", {
                            icon: "👋",
                            style: {
                                borderRadius: "12px",
                                background: "#0f172a",
                                color: "#f8fafc",
                                border: "1px solid rgba(255, 255, 255, 0.1)"
                            }
                        });
                        clearActiveMeetingRef.current();
                    } else {
                        toast("The meeting has concluded.", {
                            icon: "👋",
                            style: {
                                borderRadius: "12px",
                                background: "#0f172a",
                                color: "#f8fafc",
                                border: "1px solid rgba(255, 255, 255, 0.1)"
                            }
                        });
                        clearActiveMeetingRef.current(historyPath, { replace: true });
                    }
                });

                socket.on("host_control_action", ({ action, targetParticipantId, payload }) => {
                    if (action === "mute_all") {
                        handleMuteLocal();
                        toast("All participants were muted by the host.");
                    } else if (action === "mute_participant" && targetParticipantId === (user.id || myIdentity)) {
                        handleMuteLocal();
                        toast("You have been muted by the host.");
                    } else if (action === "kick_participant" && targetParticipantId === (user.id || myIdentity)) {
                        if (localStreamRef.current) {
                            localStreamRef.current.getTracks().forEach((t) => t.stop());
                        }
                        if (screenStreamRef.current) {
                            screenStreamRef.current.getTracks().forEach((t) => t.stop());
                        }
                        toast.error("You have been removed from the meeting.");
                        if (isMinimizedRef.current) {
                            clearActiveMeetingRef.current();
                        } else {
                            clearActiveMeetingRef.current("/meetings", { replace: true });
                        }
                    } else if (action === "update_permissions" && payload) {
                        setPermissions(payload);
                        if (payload.canTurnOnVideo === false && !userIsHost) {
                            const curStream = localStreamRef.current;
                            if (curStream) {
                                curStream.getVideoTracks().forEach((t) => (t.enabled = false));
                            }
                            setIsCamOff(true);
                            toast("Host has disabled participant cameras.", { icon: "📹" });
                        }
                    }
                });
            } catch (err) {
                if (err.response?.status === 403 || err.response?.data?.isPrivateRestricted) {
                    setIsAccessRestricted(true);
                    return;
                }
                console.error("Room init error:", err);
                toast.error(err.response?.data?.message || "Failed to load meeting room");
            } finally {
                if (mounted) setLoading(false);
            }
        };

        initRoom();

        return () => {
            mounted = false;
            if (socketRef.current) {
                socketRef.current.emit("leave_meeting_room", { roomCode });
                socketRef.current.disconnect();
                setMeetingSocket(null);
            }
            Object.values(peersRef.current).forEach((pc) => {
                try { pc.close(); } catch (e) {}
            });
            peersRef.current = {};
        };
    }, [roomCode, user.id]);

    // 2. Initialize Camera & Mic Stream
    useEffect(() => {
        if (!meeting || isMeetingEnded || meeting.status === "ended" || meeting.status === "cancelled") return;
        if (mediaStartedRef.current) return;
        mediaStartedRef.current = true;
        let active = true;

        const startLocalMedia = async () => {
            let stream = null;
            let cameraBusy = false;

            const audioConstraints = {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
                ...(preJoinState.selectedAudioInputId ? { deviceId: { exact: preJoinState.selectedAudioInputId } } : {})
            };

            const videoConstraints = preJoinState.selectedVideoId
                ? { deviceId: { exact: preJoinState.selectedVideoId } }
                : true;

            try {
                stream = await navigator.mediaDevices.getUserMedia({
                    video: videoConstraints,
                    audio: audioConstraints
                });
            } catch (err) {
                console.warn("Could not start local camera stream:", err.message);
                // Fallback to audio-only if camera is busy / locked by another window
                try {
                    stream = await navigator.mediaDevices.getUserMedia({
                        video: false,
                        audio: audioConstraints
                    });
                    cameraBusy = true;
                    setIsCamOff(true);
                    toast("Camera is in use by another window. Audio connected.", { icon: "ℹ️", id: "cam-busy" });
                } catch (audioErr) {
                    console.warn("Could not start local audio stream:", audioErr.message);
                }
            }

            if (!active) {
                if (stream) stream.getTracks().forEach((t) => t.stop());
                return;
            }

            if (stream) {
                localStreamRef.current = stream;
                setLocalStream(stream);

                // Apply initial state from Green Room
                if (preJoinState.initialMicMuted) {
                    stream.getAudioTracks().forEach((t) => (t.enabled = false));
                } else {
                    stream.getAudioTracks().forEach((t) => (t.enabled = true));
                }
                if (preJoinState.initialCamOff || cameraBusy) {
                    stream.getVideoTracks().forEach((t) => (t.enabled = false));
                    setIsCamOff(true);
                } else {
                    stream.getVideoTracks().forEach((t) => (t.enabled = true));
                    setIsCamOff(false);
                }

                if (localVideoRef.current && !cameraBusy) {
                    if (localVideoRef.current.srcObject !== stream) {
                        localVideoRef.current.srcObject = stream;
                    }
                }
            }
        };

        startLocalMedia();

        return () => {
            active = false;
            mediaStartedRef.current = false;
            if (localStreamRef.current) {
                localStreamRef.current.getTracks().forEach((t) => t.stop());
            }
        };
    }, [meeting, isMeetingEnded]);

    // Keep screenVideoRef attached whenever screenStream or layout updates
    useEffect(() => {
        if (screenVideoRef.current && screenStream) {
            if (screenVideoRef.current.srcObject !== screenStream) {
                screenVideoRef.current.srcObject = screenStream;
            }
            screenVideoRef.current.play?.().catch(() => {});
        }
    }, [screenStream, isScreenSharing, whiteboardMode]);

    // Sync localStream tracks to peer connections when stream changes
    useEffect(() => {
        localStreamRef.current = localStream;
        if (!localStream) return;

        Object.entries(peersRef.current).forEach(([targetSocketId, pc]) => {
            try {
                const screenSenders = pc._screenSenders || [];
                let addedNewTrack = false;
                localStream.getTracks().forEach((track) => {
                    const transceivers = pc.getTransceivers ? pc.getTransceivers() : [];
                    const existingTransceiver = transceivers.find(
                        (t) =>
                            !screenSenders.includes(t.sender) &&
                            (t.sender?.track?.kind === track.kind || t.receiver?.track?.kind === track.kind)
                    );
                    if (existingTransceiver && existingTransceiver.sender) {
                        existingTransceiver.sender.replaceTrack(track).catch(() => {});
                        if (existingTransceiver.direction === "recvonly") {
                            existingTransceiver.direction = "sendrecv";
                        }
                    } else {
                        const senders = pc.getSenders();
                        const existingSender = senders.find(
                            (s) => !screenSenders.includes(s) && s.track && s.track.kind === track.kind
                        );
                        if (existingSender) {
                            existingSender.replaceTrack(track).catch(() => {});
                        } else {
                            pc.addTrack(track, localStream);
                            addedNewTrack = true;
                        }
                    }
                });
                if (addedNewTrack && renegotiatePeerRef.current) {
                    renegotiatePeerRef.current(targetSocketId, pc);
                }
            } catch (err) {
                console.warn("Could not sync track to peer:", err);
            }
        });
    }, [localStream]);

    // Toggle Mic
    const handleToggleMic = () => {
        const stream = localStreamRef.current || localStream;
        if (stream) {
            stream.getAudioTracks().forEach((t) => {
                t.enabled = isMicMuted;
            });
        }
        setIsMicMuted(!isMicMuted);
    };

    const handleMuteLocal = () => {
        const stream = localStreamRef.current || localStream;
        if (stream) {
            stream.getAudioTracks().forEach((t) => {
                t.enabled = false;
            });
        }
        setIsMicMuted(true);
    };

    // Toggle Camera
    const handleToggleCam = async () => {
        if (permissions.canTurnOnVideo === false && !isHost && isCamOff) {
            toast.error("Host has disabled participant cameras.");
            return;
        }

        const stream = localStreamRef.current || localStream;
        if (stream) {
            const videoTracks = stream.getVideoTracks();
            const activeVideoTracks = videoTracks.filter((t) => t.readyState !== "ended");
            if (activeVideoTracks.length === 0) {
                // If stream was audio-only (e.g. camera was locked upon join), try to acquire video track now
                try {
                    const vStream = await navigator.mediaDevices.getUserMedia({
                        video: preJoinState.selectedVideoId
                            ? { deviceId: { exact: preJoinState.selectedVideoId } }
                            : true
                    });
                    const vTrack = vStream.getVideoTracks()[0];
                    if (vTrack) {
                        stream.addTrack(vTrack);
                        const updatedStream = new MediaStream(stream.getTracks());
                        localStreamRef.current = updatedStream;
                        setLocalStream(updatedStream);

                        if (localVideoRef.current) {
                            localVideoRef.current.srcObject = updatedStream;
                            localVideoRef.current.play().catch(() => {});
                        }
                        // Update peer connections with new video track (skipping any screen share senders)
                        Object.entries(peersRef.current).forEach(([targetSocketId, pc]) => {
                            const screenSenders = pc._screenSenders || [];
                            const transceivers = pc.getTransceivers ? pc.getTransceivers() : [];
                            const camTransceiver = transceivers.find(
                                (t) =>
                                    !screenSenders.includes(t.sender) &&
                                    (t.sender?.track?.kind === "video" || t.receiver?.track?.kind === "video")
                            );
                            if (camTransceiver && camTransceiver.sender) {
                                camTransceiver.sender.replaceTrack(vTrack).catch(() => {});
                                if (camTransceiver.direction === "recvonly") {
                                    camTransceiver.direction = "sendrecv";
                                }
                            } else {
                                const senders = pc.getSenders();
                                const existingSender = senders.find(
                                    (s) => !screenSenders.includes(s) && ((s.track && s.track.kind === "video") || s.kind === "video")
                                );
                                if (existingSender) {
                                    existingSender.replaceTrack(vTrack).catch(() => {});
                                } else {
                                    pc.addTrack(vTrack, updatedStream);
                                    if (renegotiatePeerRef.current) {
                                        renegotiatePeerRef.current(targetSocketId, pc);
                                    }
                                }
                            }
                        });
                        setIsCamOff(false);
                        toast.success("Camera connected");
                    }
                } catch (err) {
                    toast.error("Camera is in use by another window or application.");
                }
                return;
            }

            const nextCamState = !isCamOff;
            activeVideoTracks.forEach((t) => {
                t.enabled = isCamOff; // if currently off, enable track; if on, disable track
            });
            setIsCamOff(nextCamState);
        } else {
            try {
                const newStream = await navigator.mediaDevices.getUserMedia({
                    video: true,
                    audio: !isMicMuted
                });
                setLocalStream(newStream);
                localStreamRef.current = newStream;
                if (localVideoRef.current) {
                    localVideoRef.current.srcObject = newStream;
                }
                setIsCamOff(false);
                toast.success("Camera connected");
            } catch (err) {
                toast.error("Could not access camera.");
            }
        }
    };

    const stopScreenShare = () => {
        const curScreen = screenStreamRef.current || screenStream;
        if (curScreen) {
            curScreen.getTracks().forEach((t) => t.stop());
        }
        screenStreamRef.current = null;

        if (socketRef.current && socketRef.current.connected) {
            const curCam = localStreamRef.current || localStream;
            socketRef.current.emit("participant_media_state", {
                roomCode,
                micMuted: isMicMutedRef.current,
                camOff: isCamOffRef.current,
                isScreenSharing: false,
                screenStreamId: null,
                screenTrackId: null,
                cameraStreamId: curCam ? curCam.id : null,
                cameraTrackId: curCam ? (curCam.getVideoTracks()?.[0]?.id || null) : null
            });
        }

        Object.entries(peersRef.current).forEach(([targetSocketId, pc]) => {
            try {
                if (Array.isArray(pc._screenSenders) && pc._screenSenders.length > 0) {
                    pc._screenSenders.forEach((sender) => {
                        try { pc.removeTrack(sender); } catch (e) {}
                    });
                    pc._screenSenders = [];
                    if (renegotiatePeerRef.current) {
                        renegotiatePeerRef.current(targetSocketId, pc);
                    }
                }
            } catch (e) {
                console.warn("Could not remove screen share track:", e);
            }
        });

        setScreenStream(null);
        setIsScreenSharing(false);
    };

    // Toggle Screen Share
    const handleToggleScreenShare = async () => {
        if (permissions.canShareScreen === false && !isHost) {
            toast.error("Screen sharing has been disabled by the host.");
            return;
        }

        if (isScreenSharing) {
            stopScreenShare();
        } else {
            try {
                const stream = await navigator.mediaDevices.getDisplayMedia({
                    video: true,
                    audio: true
                });

                const screenTrack = stream.getVideoTracks()[0];
                screenStreamRef.current = stream;

                // Notify peers BEFORE renegotiating so receivers identify screenStreamId in pc.ontrack immediately
                if (socketRef.current && socketRef.current.connected) {
                    const curCam = localStreamRef.current || localStream;
                    socketRef.current.emit("participant_media_state", {
                        roomCode,
                        micMuted: isMicMutedRef.current,
                        camOff: isCamOffRef.current,
                        isScreenSharing: true,
                        screenStreamId: stream.id,
                        screenTrackId: screenTrack?.id || null,
                        cameraStreamId: curCam ? curCam.id : null,
                        cameraTrackId: curCam ? (curCam.getVideoTracks()?.[0]?.id || null) : null
                    });
                }

                // Attach screen share as dedicated WebRTC stream (keeps camera stream separate & intact)
                Object.entries(peersRef.current).forEach(([targetSocketId, pc]) => {
                    try {
                        if (Array.isArray(pc._screenSenders) && pc._screenSenders.length > 0) {
                            pc._screenSenders.forEach((sender) => {
                                try { pc.removeTrack(sender); } catch (e) {}
                            });
                        }
                        pc._screenSenders = [];
                        stream.getTracks().forEach((sTrack) => {
                            const sender = pc.addTrack(sTrack, stream);
                            pc._screenSenders.push(sender);
                        });
                        if (renegotiatePeerRef.current) {
                            renegotiatePeerRef.current(targetSocketId, pc);
                        }
                    } catch (e) {
                        console.warn("Could not add screen share track to peer:", e);
                    }
                });

                setScreenStream(stream);
                setIsScreenSharing(true);
                setWhiteboardMode("off");

                if (screenVideoRef.current) {
                    screenVideoRef.current.srcObject = stream;
                    screenVideoRef.current.play?.().catch(() => {});
                }

                if (screenTrack) {
                    screenTrack.onended = () => {
                        stopScreenShare();
                    };
                }
            } catch (err) {
                console.warn("Screen share cancelled:", err.message);
            }
        }
    };

    // Toggle Hand Raise
    const handleToggleHandRaise = () => {
        const nextState = !handRaised;
        setHandRaised(nextState);

        const myId = user.id ? `user_${user.id}` : `guest_${Date.now()}`;
        if (socketRef.current) {
            socketRef.current.emit("meeting_raise_hand", {
                roomCode,
                participantId: myId,
                participantName: user.name || "Participant",
                raised: nextState
            });
        }
    };

    // Send Chat Message
    const handleSendMessage = (text) => {
        if (!socketRef.current) return;
        socketRef.current.emit("meeting_chat_message", {
            roomCode,
            message: {
                text,
                senderId: user.id || socketRef.current.id,
                senderName: user.name || preJoinState.displayName || "Participant"
            }
        });
    };

    // Host Action Forwarder
    const handleHostAction = (action, targetParticipantId, payload) => {
        if (!socketRef.current) return;
        socketRef.current.emit("host_control_action", {
            roomCode,
            action,
            targetParticipantId,
            payload
        });
    };

    // Host Permissions Updater
    const handleUpdatePermissions = (newPermissions) => {
        setPermissions(newPermissions);
        if (socketRef.current && isHost) {
            socketRef.current.emit("host_control_action", {
                roomCode,
                action: "update_permissions",
                payload: newPermissions
            });
        }
    };

    // Start / Stop Recording
    const handleStartRecording = () => {
        try {
            const streamToRecord = screenStream || localStream;
            if (!streamToRecord) {
                toast.error("No active video feed available to record");
                return;
            }

            recordedChunksRef.current = [];
            const startedAt = Date.now();
            recordingStartTimeRef.current = startedAt;
            const recorder = new MediaRecorder(streamToRecord, { mimeType: "video/webm;codecs=vp9" });
            mediaRecorderRef.current = recorder;

            recorder.ondataavailable = (e) => {
                if (e.data && e.data.size > 0) {
                    recordedChunksRef.current.push(e.data);
                }
            };

            recorder.onstop = async () => {
                const blob = new Blob(recordedChunksRef.current, { type: "video/webm" });
                const startTs = recordingStartTimeRef.current || startedAt;
                const duration = Math.max(1, Math.round((Date.now() - startTs) / 1000));

                // Save recording metadata
                try {
                    await saveMeetingRecording(meeting.id, {
                        file_url: URL.createObjectURL(blob),
                        file_size_bytes: blob.size,
                        duration_seconds: duration
                    });
                    toast.success("Recording archived to workspace project portfolio! 🎬");
                } catch (e) {
                    console.warn("Could not archive recording:", e);
                }
            };

            recorder.start(1000);
            setIsRecording(true);
            toast.success("Recording started with workspace legal audit banner active.");
        } catch (e) {
            console.error("Recording start error:", e);
            toast.error("Could not start recording: " + e.message);
        }
    };

    const handleStopRecording = () => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
            mediaRecorderRef.current.stop();
        }
        setIsRecording(false);
    };

    // Leave or End Meeting
    const handleLeaveRoom = async (endForAll = false) => {
        if (isRecording) {
            handleStopRecording();
        }

        if (endForAll && isHost) {
            try {
                await endMeeting(roomCode);
            } catch (e) {
                // proceed
            }
        }

        const camStream = localStreamRef.current || localStream;
        if (camStream) {
            camStream.getTracks().forEach((t) => t.stop());
        }
        const curScreen = screenStreamRef.current || screenStream;
        if (curScreen) {
            curScreen.getTracks().forEach((t) => t.stop());
        }

        if (isMinimizedRef.current) {
            toast(endForAll && isHost ? "Meeting ended" : "Left meeting", { icon: "👋" });
            clearActiveMeeting();
            return;
        }

        if (meeting?.id) {
            clearActiveMeeting(`/meetings/history/${meeting.id}`, { replace: true });
        } else {
            clearActiveMeeting("/meetings", { replace: true });
        }
    };

    if (loading) {
        if (isMinimized) {
            return (
                <FloatingMeetingWindow
                    meeting={meeting}
                    roomCode={roomCode}
                    elapsedSeconds={elapsedSeconds}
                    formatDuration={formatDuration}
                    participantCount={1}
                    isHost={isHost}
                    isMicMuted={isMicMuted}
                    isCamOff={isCamOff}
                    isScreenSharing={isScreenSharing}
                    isRecording={isRecording}
                    unreadChatCount={0}
                    waitingCount={0}
                    previewTile={null}
                    localSelfTile={null}
                    onToggleMic={handleToggleMic}
                    onToggleCam={handleToggleCam}
                    onToggleScreenShare={handleToggleScreenShare}
                    onMaximize={maximizeMeeting}
                    onLeave={() => handleLeaveRoom(isHost)}
                />
            );
        }
        return (
            <div className="fixed inset-0 z-[80] min-h-screen bg-slate-950 flex flex-col items-center justify-center text-white gap-3">
                <i className="fa-solid fa-circle-notch fa-spin text-4xl" style={{ color: "var(--org-rail-accent)" }}></i>
                <p className="text-sm font-medium text-slate-300">Entering meeting room...</p>
            </div>
        );
    }

    if (isAccessRestricted) {
        return (
            <div className="fixed inset-0 z-[80] min-h-screen w-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6 select-none font-sans">
                <div className="max-w-md w-full bg-slate-900 border border-amber-500/20 rounded-3xl p-8 text-center shadow-2xl space-y-6">
                    <div className="w-20 h-20 mx-auto rounded-3xl bg-amber-500/10 border border-amber-500/25 text-amber-400 flex items-center justify-center text-3xl shadow-inner">
                        <i className="fa-solid fa-lock"></i>
                    </div>
                    <div className="space-y-2">
                        <span className="px-3.5 py-1 rounded-full bg-amber-500/10 text-amber-400 text-[11px] font-bold uppercase tracking-wider border border-amber-500/20">
                            Private Meeting
                        </span>
                        <h2 className="text-2xl font-black text-white tracking-tight">
                            Access Restricted
                        </h2>
                        <p className="text-sm text-slate-300 leading-relaxed">
                            This meeting is private and restricted to invited participants, the host, and administrators.
                        </p>
                    </div>
                    <ThemedButton
                        onClick={() => clearActiveMeeting("/meetings", { replace: true })}
                        variant="primary"
                        size="md"
                        className="w-full py-3 rounded-xl"
                    >
                        <i className="fa-solid fa-arrow-left"></i>
                        <span>Back to Meetings Hub</span>
                    </ThemedButton>
                </div>
            </div>
        );
    }

    if (isMeetingEnded || (meeting && (meeting.status === "ended" || meeting.status === "cancelled"))) {
        return (
            <div className="fixed inset-0 z-[80] min-h-screen w-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6 select-none font-sans">
                <div className="max-w-md w-full bg-slate-900 border border-white/10 rounded-3xl p-8 text-center shadow-2xl space-y-6">
                    <div
                        className="w-20 h-20 mx-auto rounded-3xl border flex items-center justify-center text-3xl shadow-inner"
                        style={{
                            backgroundColor: "color-mix(in srgb, var(--org-rail-accent) 12%, transparent)",
                            borderColor: "color-mix(in srgb, var(--org-rail-accent) 25%, transparent)",
                            color: "color-mix(in srgb, var(--org-rail-accent) 35%, #ffffff)",
                        }}
                    >
                        <i className="fa-solid fa-circle-check"></i>
                    </div>

                    <div className="space-y-2">
                        <span
                            className="px-3.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider border inline-block"
                            style={{
                                backgroundColor: "color-mix(in srgb, var(--org-rail-accent) 12%, transparent)",
                                borderColor: "color-mix(in srgb, var(--org-rail-accent) 25%, transparent)",
                                color: "color-mix(in srgb, var(--org-rail-accent) 35%, #ffffff)",
                            }}
                        >
                            Meeting Concluded
                        </span>
                        <h2 className="text-2xl font-black text-white tracking-tight">
                            Meeting Has Ended
                        </h2>
                        <p className="text-sm text-slate-300 leading-relaxed">
                            Thank you for participating. {meeting?.title ? `"${meeting.title}"` : "The meeting session"} has concluded.
                        </p>
                    </div>

                    <div className="p-4 rounded-2xl bg-white/5 border border-white/10 text-xs text-slate-300 space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-slate-400">Host:</span>
                            <span className="font-semibold text-slate-200">{meeting?.host_name || "Meeting Host"}</span>
                        </div>
                        {meeting?.scheduled_end && (
                            <div className="flex items-center justify-between">
                                <span className="text-slate-400">Ended At:</span>
                                <span className="font-semibold text-slate-200">
                                    {new Date(meeting.scheduled_end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                </span>
                            </div>
                        )}
                    </div>

                    <div className="pt-2 flex flex-col gap-3">
                        {meeting?.id && (
                            <ThemedButton
                                onClick={() => clearActiveMeeting(`/meetings/history/${meeting.id}`, { replace: true })}
                                variant="primary"
                                size="md"
                                className="w-full py-3 rounded-xl"
                            >
                                <i className="fa-solid fa-file-lines"></i>
                                <span>View Meeting Summary &amp; Notes</span>
                            </ThemedButton>
                        )}
                        <button
                            onClick={() => clearActiveMeeting("/meetings", { replace: true })}
                            className="w-full py-3 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-slate-300 font-semibold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
                        >
                            <i className="fa-solid fa-arrow-left"></i>
                            <span>Back to Meetings Hub</span>
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    const resolvePeerStreams = (p) => {
        if (!p) return { cameraStream: null, screenStream: null };
        const rm = peerMediaStates[p.socketId] || peerMediaStates[p.id] || p.mediaState || {};
        const streamsMap =
            (p.socketId && remoteStreamsByPeer[p.socketId]) ||
            (p.id && remoteStreamsByPeer[p.id]) ||
            (p.identity && remoteStreamsByPeer[p.identity]) ||
            (p.user_id && remoteStreamsByPeer[`user_${p.user_id}`]) ||
            {};
        const streamList = Object.values(streamsMap).filter(Boolean);

        let resolvedScreen = null;
        if (rm.isScreenSharing) {
            if (rm.screenStreamId && streamsMap[rm.screenStreamId]) {
                resolvedScreen = streamsMap[rm.screenStreamId];
            } else if (rm.screenTrackId) {
                resolvedScreen = streamList.find((s) =>
                    s.getVideoTracks().some((t) => t.id === rm.screenTrackId)
                ) || null;
            } else {
                const videoStreams = streamList.filter((s) => s.getVideoTracks().length > 0);
                if (videoStreams.length > 1) {
                    resolvedScreen = videoStreams[videoStreams.length - 1];
                }
            }
        }

        const fallbackPrimary =
            (p.socketId && remoteStreams[p.socketId]) ||
            (p.id && remoteStreams[p.id]) ||
            (p.identity && remoteStreams[p.identity]) ||
            (p.user_id && remoteStreams[`user_${p.user_id}`]) ||
            null;

        const hasLiveVideo = (s) =>
            Boolean(s && s !== resolvedScreen && s.getVideoTracks().some((t) => t.readyState !== "ended"));

        const resolvedCamera =
            (rm.cameraStreamId && streamsMap[rm.cameraStreamId] && streamsMap[rm.cameraStreamId] !== resolvedScreen
                ? streamsMap[rm.cameraStreamId]
                : null) ||
            (rm.cameraTrackId
                ? streamList.find((s) => s !== resolvedScreen && s.getVideoTracks().some((t) => t.id === rm.cameraTrackId))
                : null) ||
            streamList.find((s) => hasLiveVideo(s)) ||
            (hasLiveVideo(fallbackPrimary) ? fallbackPrimary : null) ||
            streamList.find((s) => s !== resolvedScreen && (s.getAudioTracks().length > 0 || s.getVideoTracks().length > 0)) ||
            (fallbackPrimary && fallbackPrimary !== resolvedScreen ? fallbackPrimary : null);

        return { cameraStream: resolvedCamera, screenStream: resolvedScreen };
    };

    const remoteScreenSharer = participants.find((p) => {
        const rm = peerMediaStates[p.socketId] || peerMediaStates[p.id] || p.mediaState || {};
        return rm.isScreenSharing;
    });
    const remoteScreenStream = remoteScreenSharer
        ? resolvePeerStreams(remoteScreenSharer).screenStream
        : null;
    const hasRemoteScreen = Boolean(remoteScreenSharer && remoteScreenStream);
    const isPresenting = isScreenSharing || hasRemoteScreen;
    const isAnyDrawerOpen = isHostDrawerOpen || isChatDrawerOpen || isNotesDrawerOpen || isInviteDrawerOpen;
    const hasWhiteboard = whiteboardMode !== "off";
    const isFullscreenWb = whiteboardMode === "fullscreen";
    const useHorizontalFilmstrip = isFullscreenWb || ((hasWhiteboard || isPresenting) && isAnyDrawerOpen);
    const useVerticalSideStrip = (whiteboardMode === "split" || (!hasWhiteboard && isPresenting)) && !isAnyDrawerOpen;

    const localTile = {
        tileId: "me",
        isLocal: true,
        displayName: user.name || preJoinState.displayName || "You",
        isHostTile: isHost,
        micMuted: isMicMuted,
        camOff: isCamOff,
        isHandRaised: handRaised,
        isSharingScreen: isScreenSharing,
        isActiveSpeaker: activeSpeakerId === "me",
        stream: localStreamRef.current || localStream
    };

    const remoteTiles = participants.map((p) => {
        const pId = p.socketId || p.id || p.identity;
        const remoteMedia = peerMediaStates[p.socketId] || peerMediaStates[p.id] || p.mediaState || {};
        const { cameraStream: remoteCamStream } = resolvePeerStreams(p);
        const hasVideo =
            !remoteMedia.camOff &&
            remoteCamStream &&
            remoteCamStream.getVideoTracks().length > 0 &&
            remoteCamStream.getVideoTracks().some((t) => t.enabled);

        return {
            tileId: pId,
            isLocal: false,
            displayName: p.display_name || p.user_name || p.name || p.guest_name || "Participant",
            isHostTile: p.role === "host",
            micMuted: Boolean(remoteMedia.micMuted),
            camOff: !hasVideo,
            isHandRaised: raisedHands.has(pId) || (p.id && raisedHands.has(p.id)),
            isSharingScreen: Boolean(remoteMedia.isScreenSharing),
            isActiveSpeaker: activeSpeakerId === pId,
            stream: remoteCamStream
        };
    });

    const allTiles = [localTile, ...remoteTiles];
    const activePinnedTile =
        !hasWhiteboard && !isPresenting && pinnedTileId
            ? allTiles.find((t) => t.tileId === pinnedTileId) || null
            : null;
    const remainingTiles = activePinnedTile
        ? allTiles.filter((t) => t.tileId !== activePinnedTile.tileId)
        : allTiles;
    const totalCount = allTiles.length;

    const getFloatingPreviewTile = () => {
        if (hasRemoteScreen) {
            const sharerName = remoteScreenSharer.display_name || remoteScreenSharer.name || "Participant";
            return {
                displayName: sharerName,
                subtitle: `${sharerName} • Screen`,
                isLocal: false,
                isScreenShare: true,
                camOff: false,
                stream: remoteScreenStream
            };
        }
        if (isScreenSharing && screenStream) {
            return {
                displayName: "You",
                subtitle: "You are sharing screen",
                isLocal: true,
                isScreenShare: true,
                camOff: false,
                stream: screenStream
            };
        }
        if (activePinnedTile) {
            return { ...activePinnedTile, isScreenShare: false };
        }
        if (activeSpeakerId) {
            const speaker = allTiles.find((t) => t.tileId === activeSpeakerId);
            if (speaker) return { ...speaker, isScreenShare: false };
        }
        const remoteWithVideo = remoteTiles.find((t) => !t.camOff && t.stream);
        if (remoteWithVideo) return { ...remoteWithVideo, isScreenShare: false };
        if (remoteTiles.length > 0) return { ...remoteTiles[0], isScreenShare: false };
        return { ...localTile, subtitle: `${localTile.displayName} (You)`, isScreenShare: false };
    };

    const uniqueRemoteAudioStreams = Object.entries(remoteStreams).reduce((acc, [, s]) => {
        if (s && s.getAudioTracks && s.getAudioTracks().length > 0 && !acc.some((item) => item.id === s.id)) {
            acc.push(s);
        }
        return acc;
    }, []);

    return (
        <>
            {/* Global Dedicated Remote Audio Sink: always mounted in both Fullscreen and Floating modes so audio never cuts out */}
            {uniqueRemoteAudioStreams.map((stream) => (
                <RemoteParticipantAudio
                    key={stream.id}
                    stream={stream}
                    onAutoplayBlocked={setIsAutoplayBlocked}
                />
            ))}

            {/* Autoplay Unlock Banner for participants whose browsers suspended unmuted audio */}
            {isAutoplayBlocked && (
                <div
                    onClick={() => {
                        document.querySelectorAll("audio").forEach((el) => {
                            el.play?.().catch(() => {});
                        });
                        setIsAutoplayBlocked(false);
                    }}
                    className="fixed top-16 left-1/2 -translate-x-1/2 z-[90] bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs px-4 py-2.5 rounded-full shadow-2xl flex items-center gap-2 cursor-pointer transition-all animate-pulse border border-amber-300"
                >
                    <i className="fa-solid fa-volume-high"></i>
                    <span>Click anywhere to enable meeting audio</span>
                </div>
            )}

            {/* Floating / Minimized Window (shown when user navigates to other modules) */}
            {isMinimized && (
                <FloatingMeetingWindow
                    meeting={meeting}
                    roomCode={roomCode}
                    elapsedSeconds={elapsedSeconds}
                    formatDuration={formatDuration}
                    participantCount={totalCount}
                    isHost={isHost}
                    isMicMuted={isMicMuted}
                    isCamOff={isCamOff}
                    isScreenSharing={isScreenSharing}
                    isRecording={isRecording}
                    unreadChatCount={unreadChatCount}
                    waitingCount={waitingParticipants.length}
                    previewTile={getFloatingPreviewTile()}
                    localSelfTile={localTile}
                    onToggleMic={handleToggleMic}
                    onToggleCam={handleToggleCam}
                    onToggleScreenShare={handleToggleScreenShare}
                    onMaximize={maximizeMeeting}
                    onLeave={() => handleLeaveRoom(isHost)}
                />
            )}

            {/* Fullscreen Meeting Container (hidden rather than unmounted when minimized so Whiteboard & UI state persist) */}
            <div
                className={
                    isMinimized
                        ? "hidden"
                        : "fixed inset-0 z-[80] h-screen w-screen bg-slate-950 text-white flex flex-col overflow-hidden select-none font-sans"
                }
            >
            {/* 1. Flashing Recording Legal Banner (Section 5.3) */}
            {isRecording && (
                <div className="bg-rose-600 text-white px-4 py-1.5 flex items-center justify-between text-xs font-bold shadow-lg shrink-0 z-40 animate-pulse">
                    <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-white animate-ping"></span>
                        <i className="fa-solid fa-record-vinyl text-white"></i>
                        <span>RECORDING IN PROGRESS — This meeting is being recorded for workspace documentation and legal audit compliance.</span>
                    </div>
                    {isHost && (
                        <button
                            onClick={handleStopRecording}
                            className="px-2.5 py-0.5 rounded-md bg-white text-rose-600 hover:bg-slate-100 font-black text-[11px] transition-colors cursor-pointer"
                        >
                            Stop Recording
                        </button>
                    )}
                </div>
            )}

            {/* 2. Top Header Bar */}
            <div className="h-14 px-4 sm:px-6 bg-slate-900/90 border-b border-white/10 flex items-center justify-between shrink-0 z-30">
                <div className="flex items-center gap-3 min-w-0">
                    <div
                        className="w-8 h-8 rounded-xl flex items-center justify-center font-bold text-white text-sm shadow-md shrink-0"
                        style={{ backgroundColor: "var(--org-rail-accent)" }}
                    >
                        <i className="fa-solid fa-video"></i>
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                            <h1 className="font-bold text-sm text-white truncate max-w-[160px] sm:max-w-md">
                                {meeting?.title || "Interlink Meeting"}
                            </h1>
                            {Boolean(meeting?.is_private) && (
                                <span
                                    title="Private Meeting (Invited & Admins Only)"
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-400/30 shrink-0"
                                >
                                    <i className="fa-solid fa-lock text-[9px]"></i>
                                    Private
                                </span>
                            )}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-slate-400">
                            <span className="inline-flex items-center gap-1 text-emerald-400 font-mono font-semibold">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                                {formatDuration(elapsedSeconds)}
                            </span>
                            <span>•</span>
                            <span className="font-mono text-slate-300 hidden sm:inline">{roomCode}</span>
                            <span className="hidden sm:inline">•</span>
                            <span>{participants.length + 1} in call</span>
                        </div>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    {/* Quick Copy Invite Link */}
                    <button
                        onClick={() => {
                            navigator.clipboard.writeText(`${window.location.origin}/meetings/join/${roomCode}`);
                            toast.success("Meeting join link copied!");
                        }}
                        className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-colors cursor-pointer"
                        title="Copy meeting invite link"
                    >
                        <i className="fa-regular fa-copy text-[11px]"></i>
                        <span>Copy Link</span>
                    </button>

                    {/* Inside Meeting Invite Participant Button */}
                    <button
                        onClick={() => toggleDrawer("invite")}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer border ${
                            isInviteDrawerOpen
                                ? "bg-emerald-600 text-white border-emerald-500 shadow-md shadow-emerald-600/25"
                                : "bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-300 border-emerald-500/30"
                        }`}
                        title="Invite participants into this meeting"
                    >
                        <i className="fa-solid fa-user-plus text-[11px]"></i>
                        <span className="hidden sm:inline">Invite</span>
                    </button>

                    {/* Whiteboard Toggle (Split / Fullscreen / Off) */}
                    <div className="flex items-center bg-slate-800 p-0.5 rounded-xl border border-white/10">
                        <button
                            onClick={() => setWhiteboardMode(whiteboardMode === "off" ? "split" : "off")}
                            className={`relative px-3 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                whiteboardMode !== "off"
                                    ? "text-white shadow-xs"
                                    : "text-slate-400 hover:text-white"
                            }`}
                            style={whiteboardMode !== "off" ? { backgroundColor: "var(--org-rail-accent)" } : undefined}
                        >
                            <i className="fa-solid fa-chalkboard-user"></i>
                            <span className="hidden sm:inline">Whiteboard</span>
                            {hasWhiteboardActivity && whiteboardMode === "off" && (
                                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" title="Live whiteboard activity"></span>
                            )}
                        </button>

                        {whiteboardMode !== "off" && (
                            <button
                                onClick={() =>
                                    setWhiteboardMode(whiteboardMode === "split" ? "fullscreen" : "split")
                                }
                                className="px-2 py-1 text-slate-400 hover:text-white text-xs cursor-pointer"
                                title={whiteboardMode === "split" ? "Expand Fullscreen" : "Split Screen"}
                            >
                                <i
                                    className={`fa-solid ${
                                        whiteboardMode === "split" ? "fa-expand" : "fa-compress"
                                    }`}
                                ></i>
                            </button>
                        )}
                    </div>

                    {/* Minimize to Floating Window (Authenticated Users) */}
                    {isAuthenticated && (
                        <button
                            type="button"
                            onClick={minimizeMeeting}
                            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-xs font-bold text-slate-200 hover:text-white transition-all flex items-center gap-1.5 cursor-pointer"
                            title="Minimize meeting to floating window and open other modules"
                        >
                            <i className="fa-solid fa-window-minimize text-[11px] -translate-y-0.5"></i>
                            <span className="hidden sm:inline">Minimize</span>
                        </button>
                    )}
                </div>
            </div>

            {/* 3. Main Stage & Video Layout Grid */}
            {(() => {
                const getGalleryGridClass = () => {
                    if (totalCount === 1) return "grid-cols-1 max-w-3xl mx-auto";
                    if (totalCount === 2) return `grid-cols-1 ${isAnyDrawerOpen ? "lg:grid-cols-2" : "md:grid-cols-2"} max-w-6xl mx-auto`;
                    if (totalCount <= 4) return "grid-cols-1 sm:grid-cols-2 max-w-5xl mx-auto";
                    if (totalCount <= 6) return `grid-cols-1 sm:grid-cols-2 ${isAnyDrawerOpen ? "xl:grid-cols-3" : "lg:grid-cols-3"} max-w-6xl mx-auto`;
                    return `grid-cols-1 sm:grid-cols-2 ${isAnyDrawerOpen ? "xl:grid-cols-3" : "lg:grid-cols-3 xl:grid-cols-4"} max-w-7xl mx-auto`;
                };

                const renderTileCard = (tile, variant = "grid") => {
                    const isCompact = variant === "filmstrip";
                    const isStageSpotlight = variant === "spotlight";
                    const isPinned = pinnedTileId === tile.tileId;

                    return (
                        <div
                            key={tile.tileId}
                            className={`relative aspect-video rounded-2xl overflow-hidden bg-slate-900 border transition-all shadow-lg group flex items-center justify-center ${
                                isCompact
                                    ? "w-40 sm:w-44 md:w-48 h-full shrink-0"
                                    : isStageSpotlight
                                    ? "w-full h-full max-h-full"
                                    : "w-full"
                            } ${
                                tile.isActiveSpeaker
                                    ? "border-emerald-500 ring-2 ring-emerald-500/50"
                                    : tile.isSharingScreen
                                    ? "border-emerald-500/70 ring-1 ring-emerald-500/30"
                                    : isPinned
                                    ? "border-[var(--org-rail-accent)] ring-2 ring-[var(--org-rail-accent)]/40"
                                    : "border-white/10 hover:border-white/25"
                            }`}
                        >
                            {tile.camOff ? (
                                <div className="flex flex-col items-center gap-1.5 text-slate-400 p-2">
                                    <div
                                        className={`rounded-full flex items-center justify-center font-bold border ${
                                            isCompact ? "w-10 h-10 text-sm" : "w-16 h-16 text-2xl"
                                        } ${
                                            tile.isLocal
                                                ? ""
                                                : "bg-slate-800 border-white/15 text-white"
                                        }`}
                                        style={tile.isLocal ? {
                                            backgroundColor: "color-mix(in srgb, var(--org-rail-accent) 30%, transparent)",
                                            borderColor: "color-mix(in srgb, var(--org-rail-accent) 45%, transparent)",
                                            color: "color-mix(in srgb, var(--org-rail-accent) 35%, #ffffff)",
                                        } : undefined}
                                    >
                                        {tile.displayName ? tile.displayName[0].toUpperCase() : "P"}
                                    </div>
                                    {!isCompact && (
                                        <span className="text-xs font-semibold text-slate-300 truncate max-w-[160px]">
                                            {tile.displayName}
                                        </span>
                                    )}
                                </div>
                            ) : (
                                <ParticipantVideo
                                    stream={tile.stream}
                                    isLocal={tile.isLocal}
                                    onVideoElement={tile.isLocal ? (el) => { localVideoRef.current = el; } : null}
                                />
                            )}

                            {/* Bottom-left Name & Role Pill */}
                            <div
                                className={`absolute bottom-2 left-2 bg-black/65 backdrop-blur-md rounded-lg font-bold text-white flex items-center gap-1.5 border border-white/10 max-w-[calc(100%-16px)] ${
                                    isCompact ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-1 text-xs"
                                }`}
                            >
                                <span className="truncate">
                                    {tile.displayName}{tile.isLocal ? " (You)" : ""}
                                </span>
                                {tile.isHostTile && (
                                    <span
                                        className="px-1.5 py-0.2 rounded-sm text-[9px] font-black uppercase shrink-0"
                                        style={{ backgroundColor: "var(--org-rail-accent)" }}
                                    >
                                        Host
                                    </span>
                                )}
                                {tile.isSharingScreen && (
                                    <span className="px-1.5 py-0.2 rounded-sm bg-emerald-600 text-[9px] font-black uppercase shrink-0">
                                        Sharing
                                    </span>
                                )}
                            </div>

                            {/* Top-left Pin Button (visible on hover in gallery/spotlight) */}
                            {!hasWhiteboard && !isPresenting && totalCount > 1 && (
                                <button
                                    type="button"
                                    onClick={() => setPinnedTileId((prev) => (prev === tile.tileId ? null : tile.tileId))}
                                    className={`absolute top-2 left-2 w-7 h-7 rounded-lg backdrop-blur-md flex items-center justify-center text-[11px] transition-all cursor-pointer border ${
                                        isPinned
                                            ? "text-white opacity-100"
                                            : "bg-black/55 text-slate-200 border-white/15 opacity-0 group-hover:opacity-100 hover:bg-[var(--org-rail-accent)]"
                                    }`}
                                    style={isPinned ? { backgroundColor: "var(--org-rail-accent)", borderColor: "var(--org-rail-accent)" } : undefined}
                                    title={isPinned ? "Unpin tile" : "Spotlight / Pin participant"}
                                >
                                    <i className="fa-solid fa-thumbtack"></i>
                                </button>
                            )}

                            {/* Top-right Hand Raise & Mic Muted Badges */}
                            <div className="absolute top-2 right-2 flex items-center gap-1.5">
                                {tile.isHandRaised && (
                                    <span
                                        className={`rounded-full bg-amber-500 text-slate-950 flex items-center justify-center font-bold shadow-lg animate-bounce ${
                                            isCompact ? "w-5 h-5 text-[10px]" : "w-7 h-7 text-xs"
                                        }`}
                                    >
                                        ✋
                                    </span>
                                )}
                                {tile.micMuted && (
                                    <span
                                        className={`rounded-full bg-rose-600/90 text-white flex items-center justify-center shadow-md ${
                                            isCompact ? "w-5 h-5 text-[10px]" : "w-7 h-7 text-xs"
                                        }`}
                                        title="Muted"
                                    >
                                        <i className="fa-solid fa-microphone-slash"></i>
                                    </span>
                                )}
                            </div>
                        </div>
                    );
                };

                return (
            <div className="flex-1 relative flex min-h-0 overflow-hidden">
                {/* Stage + Participant Showcase Area (automatically resizes when any right drawer/tab opens) */}
                <div
                    className={`flex-1 flex min-w-0 min-h-0 relative overflow-hidden ${
                        useVerticalSideStrip ? "flex-col md:flex-row" : "flex-col"
                    }`}
                >
                    {/* Persistent Whiteboard Stage (kept mounted when minimized/off so canvas & history persist) */}
                    <div
                        className={
                            hasWhiteboard
                                ? "flex-1 min-w-0 min-h-0 relative border-b md:border-b-0 md:border-r border-white/10"
                                : "hidden"
                        }
                    >
                        <MeetingWhiteboard
                            roomCode={roomCode}
                            meetingId={meeting?.id}
                            projectId={meeting?.project_id}
                            socket={meetingSocket}
                            currentUser={user}
                            canEdit={permissions.canEditWhiteboard || isHost}
                            isVisible={hasWhiteboard}
                        />
                        {hasWhiteboard && isFullscreenWb && (
                            <button
                                type="button"
                                onClick={() => setShowFullscreenStrip((s) => !s)}
                                className="absolute bottom-3 right-3 z-20 px-3 py-1.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-white/15 text-xs font-bold text-slate-200 flex items-center gap-1.5 shadow-xl cursor-pointer backdrop-blur-md"
                                title={showFullscreenStrip ? "Hide participant tiles" : "Show participant tiles"}
                            >
                                <i className={`fa-solid ${showFullscreenStrip ? "fa-eye-slash" : "fa-users"}`}></i>
                                <span>{showFullscreenStrip ? "Hide Tiles" : `Tiles (${totalCount})`}</span>
                            </button>
                        )}
                    </div>

                    {/* Screen Share or Pinned Spotlight when Whiteboard is off */}
                    {!hasWhiteboard && isScreenSharing ? (
                        <div className="flex-1 min-w-0 min-h-[240px] bg-black flex items-center justify-center relative p-2 border-b md:border-b-0 md:border-r border-white/10">
                            <ParticipantVideo
                                stream={screenStream}
                                isLocal={false}
                                contain={true}
                                onVideoElement={(el) => { screenVideoRef.current = el; }}
                            />
                            <div className="absolute top-4 left-4 bg-black/70 backdrop-blur-md px-3 py-1.5 rounded-full text-xs font-bold text-white flex items-center gap-2 border border-white/15 shadow-lg">
                                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                                <i
                                    className="fa-solid fa-desktop"
                                    style={{ color: "color-mix(in srgb, var(--org-rail-accent) 40%, #ffffff)" }}
                                ></i>
                                <span>You are sharing your screen</span>
                                <button
                                    type="button"
                                    onClick={stopScreenShare}
                                    className="ml-1 px-2 py-0.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold transition-colors cursor-pointer"
                                >
                                    Stop
                                </button>
                            </div>
                        </div>
                    ) : !hasWhiteboard && hasRemoteScreen ? (
                        <div className="flex-1 min-w-0 min-h-[240px] bg-black flex items-center justify-center relative p-2 border-b md:border-b-0 md:border-r border-white/10">
                            <ParticipantVideo
                                stream={remoteScreenStream}
                                isLocal={false}
                                contain={true}
                            />
                            <div className="absolute top-4 left-4 bg-black/70 backdrop-blur-md px-3 py-1.5 rounded-full text-xs font-bold text-white flex items-center gap-2 border border-white/15 shadow-lg">
                                <i className="fa-solid fa-desktop text-emerald-400"></i>
                                <span>{remoteScreenSharer.display_name || remoteScreenSharer.name || "Participant"} is sharing screen</span>
                            </div>
                        </div>
                    ) : !hasWhiteboard && activePinnedTile ? (
                        <div className="flex-1 min-w-0 min-h-0 p-3 flex flex-col gap-3 overflow-hidden">
                            <div className="flex-1 min-h-0 flex items-center justify-center">
                                {renderTileCard(activePinnedTile, "spotlight")}
                            </div>
                            {remainingTiles.length > 0 && (
                                <div className="h-28 sm:h-32 shrink-0 flex items-center gap-2.5 overflow-x-auto pb-1">
                                    {remainingTiles.map((t) => renderTileCard(t, "filmstrip"))}
                                </div>
                            )}
                        </div>
                    ) : null}

                    {/* Participant Tile Showcase:
                        - Gallery Grid when no whiteboard/screen share/pin is active
                        - Side Vertical Showcase when Whiteboard Split or Screen Share is active & no right drawer is open
                        - Bottom Horizontal Filmstrip when Whiteboard/Screen Share + right drawer are open, OR in Fullscreen Whiteboard */}
                    {!hasWhiteboard && !isPresenting && !activePinnedTile ? (
                        <div className="flex-1 min-w-0 min-h-0 p-3 sm:p-5 overflow-y-auto flex items-center justify-center">
                            <div className={`grid gap-3 sm:gap-4 w-full my-auto ${getGalleryGridClass()}`}>
                                {allTiles.map((t) => renderTileCard(t, "grid"))}
                            </div>
                        </div>
                    ) : useVerticalSideStrip ? (
                        <div className="w-full h-32 md:h-full md:w-64 lg:w-72 shrink-0 bg-slate-950/70 p-2.5 flex flex-row md:flex-col gap-2.5 overflow-x-auto md:overflow-x-hidden md:overflow-y-auto border-t md:border-t-0 md:border-l border-white/10">
                            <div className="hidden md:flex items-center justify-between px-1 pb-1 border-b border-white/10 text-[11px] font-bold uppercase tracking-wider text-slate-400 shrink-0">
                                <span>Participants ({totalCount})</span>
                                <span className="text-emerald-400 text-[10px]">Live</span>
                            </div>
                            {allTiles.map((t) => (
                                <div key={t.tileId} className="w-44 md:w-full shrink-0">
                                    {renderTileCard(t, "side")}
                                </div>
                            ))}
                        </div>
                    ) : useHorizontalFilmstrip && (!isFullscreenWb || showFullscreenStrip) ? (
                        <div className="h-28 sm:h-32 shrink-0 bg-slate-950/90 border-t border-white/10 px-3 py-2 flex items-center gap-2.5 overflow-x-auto">
                            {allTiles.map((t) => renderTileCard(t, "filmstrip"))}
                        </div>
                    ) : null}
                </div>

                {/* Drawers */}
                <HostControlsDrawer
                    isOpen={isHostDrawerOpen}
                    onClose={() => setIsHostDrawerOpen(false)}
                    roomCode={roomCode}
                    meeting={meeting}
                    waitingParticipants={waitingParticipants}
                    activeParticipants={participants}
                    onAdmitSuccess={(admittedId) => {
                        if (admittedId === "all") {
                            setWaitingParticipants([]);
                        } else {
                            setWaitingParticipants((prev) =>
                                prev.filter((p) => (p.id || p.participantId) !== admittedId)
                            );
                        }
                    }}
                    onDenySuccess={(pId) => {
                        setWaitingParticipants((prev) => prev.filter((p) => (p.id || p.participantId) !== pId));
                    }}
                    onHostAction={handleHostAction}
                    permissions={permissions}
                    onUpdatePermissions={handleUpdatePermissions}
                />

                <MeetingChatDrawer
                    isOpen={isChatDrawerOpen}
                    onClose={() => setIsChatDrawerOpen(false)}
                    messages={chatMessages}
                    onSendMessage={handleSendMessage}
                    canChat={permissions.canChat || isHost}
                    currentUser={user}
                />

                <MeetingNotesDrawer
                    isOpen={isNotesDrawerOpen}
                    onClose={() => setIsNotesDrawerOpen(false)}
                    meetingId={meeting?.id}
                    currentUser={user}
                />

                <ParticipantsInviteDrawer
                    isOpen={isInviteDrawerOpen}
                    onClose={() => setIsInviteDrawerOpen(false)}
                    roomCode={roomCode}
                    meeting={meeting}
                    currentUser={user}
                    isHost={isHost}
                    activeParticipants={participants}
                    dbParticipants={dbParticipants}
                    peerMediaStates={peerMediaStates}
                    raisedHands={raisedHands}
                    localMicMuted={isMicMuted}
                    localCamOff={isCamOff}
                    onParticipantsUpdated={(list) => setDbParticipants(list)}
                />
            </div>
                );
            })()}

            {/* 4. Bottom Control Bar (Screen 3 & 4) */}
            <div className="h-18 px-4 sm:px-6 bg-slate-900 border-t border-white/10 flex items-center justify-between shrink-0 z-30">
                {/* Left Area: Room Details Pill */}
                <div className="hidden sm:flex items-center gap-2">
                    <span className="font-mono text-xs px-2.5 py-1 rounded-lg bg-white/5 text-slate-300 border border-white/10">
                        {roomCode}
                    </span>
                </div>

                {/* Center Area: Primary A/V Controls */}
                <div className="flex items-center gap-2 sm:gap-3 mx-auto sm:mx-0">
                    {/* Microphone Toggle */}
                    <button
                        onClick={handleToggleMic}
                        className={`w-12 h-12 rounded-2xl flex items-center justify-center text-lg shadow-md transition-all active:scale-95 cursor-pointer ${
                            isMicMuted
                                ? "bg-rose-600 text-white shadow-rose-600/30"
                                : "bg-slate-800 hover:bg-slate-700 text-white border border-white/10"
                        }`}
                        title={isMicMuted ? "Unmute Microphone" : "Mute Microphone"}
                    >
                        <i className={`fa-solid ${isMicMuted ? "fa-microphone-slash" : "fa-microphone"}`}></i>
                    </button>

                    {/* Camera Toggle */}
                    <button
                        onClick={handleToggleCam}
                        className={`w-12 h-12 rounded-2xl flex items-center justify-center text-lg shadow-md transition-all active:scale-95 cursor-pointer ${
                            isCamOff
                                ? "bg-rose-600 text-white shadow-rose-600/30"
                                : "bg-slate-800 hover:bg-slate-700 text-white border border-white/10"
                        }`}
                        title={isCamOff ? "Turn On Camera" : "Turn Off Camera"}
                    >
                        <i className={`fa-solid ${isCamOff ? "fa-video-slash" : "fa-video"}`}></i>
                    </button>

                    {/* Screen Share Toggle */}
                    <button
                        onClick={handleToggleScreenShare}
                        className={`w-12 h-12 rounded-2xl flex items-center justify-center text-lg shadow-md transition-all active:scale-95 cursor-pointer ${
                            isScreenSharing
                                ? "bg-emerald-600 text-white shadow-emerald-600/30"
                                : "bg-slate-800 hover:bg-slate-700 text-white border border-white/10"
                        }`}
                        title={isScreenSharing ? "Stop Sharing Screen" : "Share Screen"}
                    >
                        <i className="fa-solid fa-desktop"></i>
                    </button>

                    {/* Hand Raise */}
                    <button
                        onClick={handleToggleHandRaise}
                        className={`w-12 h-12 rounded-2xl flex items-center justify-center text-lg shadow-md transition-all active:scale-95 cursor-pointer ${
                            handRaised
                                ? "bg-amber-500 text-slate-900 shadow-amber-500/30 font-bold"
                                : "bg-slate-800 hover:bg-slate-700 text-white border border-white/10"
                        }`}
                        title={handRaised ? "Lower Hand" : "Raise Hand"}
                    >
                        <span>✋</span>
                    </button>
                </div>

                {/* Right Area: Drawers & End Meeting */}
                <div className="flex items-center gap-2">
                    {/* People & Invite Drawer Toggle */}
                    <button
                        onClick={() => toggleDrawer("invite")}
                        className={`relative w-10 h-10 rounded-xl flex items-center justify-center text-sm transition-all cursor-pointer ${
                            isInviteDrawerOpen
                                ? "bg-emerald-600 text-white"
                                : "bg-slate-800 hover:bg-slate-700 text-slate-300 border border-white/10"
                        }`}
                        title="Participants &amp; Invite"
                    >
                        <i className="fa-solid fa-user-group"></i>
                        <span
                            className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-white font-black text-[10px] flex items-center justify-center shadow-md"
                            style={{ backgroundColor: "var(--org-rail-accent)" }}
                        >
                            {participants.length + 1}
                        </span>
                    </button>

                    {/* Chat Drawer Toggle */}
                    <button
                        onClick={() => toggleDrawer("chat")}
                        className={`relative w-10 h-10 rounded-xl flex items-center justify-center text-sm transition-all cursor-pointer ${
                            isChatDrawerOpen
                                ? "text-white"
                                : "bg-slate-800 hover:bg-slate-700 text-slate-300 border border-white/10"
                        }`}
                        style={isChatDrawerOpen ? { backgroundColor: "var(--org-rail-accent)" } : undefined}
                        title="In-Meeting Chat"
                    >
                        <i className="fa-solid fa-comments"></i>
                        {unreadChatCount > 0 && !isChatDrawerOpen && (
                            <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-cyan-500 text-slate-950 font-black text-[10px] flex items-center justify-center shadow-md">
                                {unreadChatCount}
                            </span>
                        )}
                    </button>

                    {/* Notes Drawer Toggle */}
                    <button
                        onClick={() => toggleDrawer("notes")}
                        className={`w-10 h-10 rounded-xl flex items-center justify-center text-sm transition-all cursor-pointer ${
                            isNotesDrawerOpen
                                ? "bg-amber-500 text-slate-900 font-bold"
                                : "bg-slate-800 hover:bg-slate-700 text-slate-300 border border-white/10"
                        }`}
                        title="Meeting Notes &amp; Action Items"
                    >
                        <i className="fa-solid fa-note-sticky"></i>
                    </button>

                    {/* Recording Toggle (Host only) */}
                    {isHost && (
                        <button
                            onClick={() => {
                                if (isRecording) {
                                    handleStopRecording();
                                } else {
                                    setIsRecordingModalOpen(true);
                                }
                            }}
                            className={`w-10 h-10 rounded-xl flex items-center justify-center text-sm transition-all cursor-pointer ${
                                isRecording
                                    ? "bg-rose-600 text-white shadow-lg shadow-rose-600/30 animate-pulse"
                                    : "bg-slate-800 hover:bg-slate-700 text-slate-300 border border-white/10"
                            }`}
                            title={isRecording ? "Stop Recording" : "Record Meeting"}
                        >
                            <i className="fa-solid fa-record-vinyl"></i>
                        </button>
                    )}

                    {/* Host Administration & Lobby Drawer */}
                    {isHost && (
                        <button
                            onClick={() => toggleDrawer("host")}
                            className={`relative w-10 h-10 rounded-xl flex items-center justify-center text-sm transition-all cursor-pointer ${
                                isHostDrawerOpen
                                    ? "text-white"
                                    : "bg-slate-800 hover:bg-slate-700 text-slate-300 border border-white/10"
                            }`}
                            style={isHostDrawerOpen ? { backgroundColor: "var(--org-rail-accent)" } : undefined}
                            title="Host Controls &amp; Lobby"
                        >
                            <i className="fa-solid fa-shield-halved"></i>
                            {waitingParticipants.length > 0 && (
                                <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-amber-500 text-slate-950 font-black text-[10px] flex items-center justify-center shadow-md animate-pulse">
                                    {waitingParticipants.length}
                                </span>
                            )}
                        </button>
                    )}

                    {/* Leave / End Room */}
                    <button
                        onClick={() => handleLeaveRoom(isHost)}
                        className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-lg shadow-rose-600/30 transition-all flex items-center gap-1.5 cursor-pointer ml-1"
                    >
                        <i className="fa-solid fa-phone-slash"></i>
                        <span>{isHost ? "End" : "Leave"}</span>
                    </button>
                </div>
            </div>

            {/* Recording Consent Modal */}
            <RecordingConsentModal
                isOpen={isRecordingModalOpen}
                onClose={() => setIsRecordingModalOpen(false)}
                onConfirmStart={handleStartRecording}
            />
        </div>
        </>
    );
}
