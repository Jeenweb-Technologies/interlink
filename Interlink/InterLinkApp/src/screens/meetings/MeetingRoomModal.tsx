import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Modal,
  Alert,
  Clipboard,
  ActivityIndicator,
  Platform,
  StatusBar,
  PermissionsAndroid,
  NativeModules,
  Animated,
} from 'react-native';
import {
  Mic,
  MicOff,
  Video as VideoIcon,
  VideoOff,
  Hand,
  PenTool,
  MessageSquare,
  FileText,
  Users,
  PhoneOff,
  Copy,
  Send,
  X,
  Check,
  Radio,
  Share2,
  Save,
  Shield,
  Layers,
  Sparkles,
  LogIn,
  ArrowUpDown,
  Clock,
  RefreshCw,
  AlertCircle,
} from 'lucide-react-native';
import {
  MeetingItem,
  MeetingParticipant,
  getMeetingDetails,
  getMeetingToken,
  endMeeting,
  cancelMeeting,
  admitParticipant,
  denyParticipant,
  getMeetingNotes,
  saveMeetingNotes,
} from '../../api/meetingApi';
import { getMeetingSocket, closeMeetingSocket } from '../../utils/meetingSocket';
import { WhiteboardCanvas } from './WhiteboardCanvas';
import { useAuthStore } from '../../store/authStore';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '../../constants/theme';

interface MeetingRoomModalProps {
  visible: boolean;
  meeting: MeetingItem | null;
  onClose: (didEnd?: boolean) => void;
}

interface ChatMessage {
  id: string;
  sender: string;
  time: string;
  text: string;
  isMe?: boolean;
}

type RoomPhase = 'prejoin' | 'waiting_room' | 'live';

export const MeetingRoomModal: React.FC<MeetingRoomModalProps> = ({
  visible,
  meeting,
  onClose,
}) => {
  const { user } = useAuthStore();
  const insets = useSafeAreaInsets();
  const statusBarHeight = Platform.OS === 'android' ? (StatusBar.currentHeight || 38) : 0;
  const topPadding = Platform.OS === 'android'
    ? Math.max(statusBarHeight, insets.top, 42) + 18
    : Math.max(insets.top, 44) + 12;
  const bottomPadding = Platform.OS === 'android'
    ? Math.max(insets.bottom, 16) + 48
    : Math.max(insets.bottom, 16) + 10;

  // Safe WebRTC Module accessor supporting both @livekit/react-native-webrtc and react-native-webrtc
  const getWebRTCModule = useCallback(() => {
    const g = globalThis as any;
    try {
      const mod = require('@livekit/react-native-webrtc');
      if (mod && (mod.RTCPeerConnection || mod.RTCView || mod.mediaDevices)) {
        return mod;
      }
    } catch {}
    try {
      const mod = require('react-native-webrtc');
      if (mod && (mod.RTCPeerConnection || mod.RTCView || mod.mediaDevices)) {
        return mod;
      }
    } catch {}
    return {
      RTCPeerConnection: g?.RTCPeerConnection,
      RTCSessionDescription: g?.RTCSessionDescription,
      RTCIceCandidate: g?.RTCIceCandidate,
      MediaStream: g?.MediaStream,
      mediaDevices: g?.mediaDevices || g?.navigator?.mediaDevices,
      RTCView: null,
    };
  }, []);

  const getRTCViewComponent = useCallback(() => {
    try {
      const mod = require('@livekit/react-native-webrtc');
      if (mod?.RTCView) return mod.RTCView;
    } catch {}
    try {
      const mod = require('react-native-webrtc');
      if (mod?.RTCView) return mod.RTCView;
    } catch {}
    return null;
  }, []);

  const getStreamURL = useCallback((stream: any): string | null => {
    if (!stream) return null;
    try {
      if (typeof stream.toURL === 'function') {
        return stream.toURL();
      }
      if (typeof stream === 'string') return stream;
      if (stream._reactTag) return stream._reactTag;
    } catch (e) {
      console.warn('Error extracting stream URL:', e);
    }
    return null;
  }, []);

  const isHost = Boolean(
    meeting &&
      ((user?.id && meeting.host_id === user.id) ||
        (user?.email && meeting.host_email === user.email))
  );

  // Room Phase: 'prejoin' -> 'waiting_room' -> 'live'
  const [roomPhase, setRoomPhase] = useState<RoomPhase>('prejoin');
  const [isJoining, setIsJoining] = useState(false);
  const [waitingParticipantId, setWaitingParticipantId] = useState<number | null>(null);
  const [lobbyStatusMessage, setLobbyStatusMessage] = useState<string>(
    'Please wait, the host will let you in shortly.'
  );

  // Hardware / Media toggles & Streams
  const [localStream, setLocalStream] = useState<any>(null);
  const [isCameraStarting, setIsCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isRebuildRequired, setIsRebuildRequired] = useState(false);
  const streamRef = useRef<any>(null);

  // Remote WebRTC streams: { [socketId: string]: MediaStream }
  const [remoteStreams, setRemoteStreams] = useState<{ [socketId: string]: any }>({});
  const [remoteParticipants, setRemoteParticipants] = useState<any[]>([]);
  const [selectedPeerSocketId, setSelectedPeerSocketId] = useState<string | null>(null);

  // Teams Picture-in-Picture layout toggle (swap main stage with PiP)
  const [isPiPSwapped, setIsPiPSwapped] = useState(false);

  // Host Waiting Room Queue State
  const [waitingParticipants, setWaitingParticipants] = useState<any[]>([]);

  // Mode: 'conference' (Video/Speaker grid) vs 'whiteboard' (In-Call Interactive Whiteboard)
  const [viewMode, setViewMode] = useState<'conference' | 'whiteboard'>('conference');
  const [whiteboardSplit, setWhiteboardSplit] = useState(true);

  // Meeting Timer
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Media toggles
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isCamOff, setIsCamOff] = useState(false);
  const [isHandRaised, setIsHandRaised] = useState(false);

  // In-Meeting Drawers / Sheets
  const [activeDrawer, setActiveDrawer] = useState<'none' | 'chat' | 'notes' | 'participants'>('none');

  // Participants list from backend DB
  const [participants, setParticipants] = useState<MeetingParticipant[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(false);

  // In-Meeting Chat
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [newChatText, setNewChatText] = useState('');
  const [unreadChatCount, setUnreadChatCount] = useState(0);

  // In-Meeting Notes
  const [notesContent, setNotesContent] = useState('');
  const [actionItems, setActionItems] = useState('');
  const [isSavingNotes, setIsSavingNotes] = useState(false);

  // WebRTC & Socket Refs
  const socketRef = useRef<any>(null);
  const peersRef = useRef<{ [socketId: string]: any }>({});
  const lobbyPollRef = useRef<any>(null);

  // Pulsing animation for waiting room badge
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    let animation: Animated.CompositeAnimation | null = null;
    if (roomPhase === 'waiting_room') {
      animation = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.15,
            duration: 800,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 800,
            useNativeDriver: true,
          }),
        ])
      );
      animation.start();
    }
    return () => {
      if (animation) {
        animation.stop();
      }
      pulseAnim.setValue(1);
    };
  }, [roomPhase, pulseAnim]);

  // Keep streamRef updated
  useEffect(() => {
    streamRef.current = localStream;
  }, [localStream]);

  // Request Android runtime permissions for camera & audio
  const requestCameraAndMicPermissions = async (): Promise<boolean> => {
    if (Platform.OS === 'android') {
      try {
        const granted = await PermissionsAndroid.requestMultiple([
          PermissionsAndroid.PERMISSIONS.CAMERA,
          PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
        ]);
        const camOk =
          granted[PermissionsAndroid.PERMISSIONS.CAMERA] === PermissionsAndroid.RESULTS.GRANTED;
        const micOk =
          granted[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] ===
          PermissionsAndroid.RESULTS.GRANTED;
        return camOk && micOk;
      } catch (err) {
        console.warn('Permission request error:', err);
        return false;
      }
    }
    return true;
  };

  // Start Hardware Camera Stream
  const startLocalCamera = async () => {
    const webrtc = getWebRTCModule();
    const g = globalThis as any;
    const mediaDevs =
      webrtc?.mediaDevices || g?.mediaDevices || g?.navigator?.mediaDevices;
    if (!mediaDevs || typeof mediaDevs.getUserMedia !== 'function') {
      setIsRebuildRequired(true);
      return;
    }

    try {
      setIsCameraStarting(true);
      setCameraError(null);
      setIsRebuildRequired(false);

      const ok = await requestCameraAndMicPermissions();
      if (!ok) {
        setCameraError('Camera / Microphone permission denied');
        setIsCameraStarting(false);
        return;
      }

      const stream = await mediaDevs.getUserMedia({
        audio: true,
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30 },
        },
      });

      setLocalStream(stream);
      streamRef.current = stream;
      setIsCamOff(false);
    } catch (err: any) {
      console.warn('getUserMedia error:', err);
      setCameraError(err.message || 'Could not start camera feed');
    } finally {
      setIsCameraStarting(false);
    }
  };

  // Stop Hardware Camera Stream & release hardware
  const stopLocalCamera = (streamTarget?: any) => {
    const stream = streamTarget || streamRef.current;
    if (stream) {
      try {
        if (typeof stream.getTracks === 'function') {
          stream.getTracks().forEach((track: any) => {
            if (typeof track.stop === 'function') {
              track.stop();
            }
          });
        }
      } catch (e) {
        console.warn('Error stopping tracks:', e);
      }
    }
    setLocalStream(null);
    streamRef.current = null;
  };

  // Toggle Camera Mute
  const handleToggleCam = () => {
    const nextState = !isCamOff;
    setIsCamOff(nextState);

    if (localStream) {
      try {
        const videoTracks = localStream.getVideoTracks ? localStream.getVideoTracks() : [];
        videoTracks.forEach((t: any) => {
          t.enabled = !nextState;
        });
      } catch (e) {
        console.warn('Error toggling video track:', e);
      }
    } else if (!nextState) {
      startLocalCamera();
    }
  };

  // Toggle Mic Mute
  const handleToggleMic = () => {
    const nextState = !isMicMuted;
    setIsMicMuted(nextState);

    if (localStream) {
      try {
        const audioTracks = localStream.getAudioTracks ? localStream.getAudioTracks() : [];
        audioTracks.forEach((t: any) => {
          t.enabled = !nextState;
        });
      } catch (e) {
        console.warn('Error toggling audio track:', e);
      }
    }
  };

  // Initialize Room & Timer
  useEffect(() => {
    let timer: any;
    if (visible && meeting) {
      setElapsedSeconds(0);
      timer = setInterval(() => {
        setElapsedSeconds((prev) => prev + 1);
      }, 1000);

      // Start camera preview immediately
      startLocalCamera();

      // If user is host, enter live directly; non-host starts in prejoin
      if (isHost) {
        setRoomPhase('live');
        enterLiveMeetingRoom(meeting.room_code);
      } else {
        setRoomPhase('prejoin');
      }

      loadMeetingRoomData(meeting.room_code, meeting.id);

      // Initial system chat message
      setChatMessages([
        {
          id: 'welcome-msg',
          sender: 'Meeting Bot',
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          text: `Welcome to ${meeting.title}! Room Code is ${meeting.room_code}.`,
        },
      ]);
    } else {
      cleanupAllConnections();
    }

    return () => {
      if (timer) clearInterval(timer);
      cleanupAllConnections();
    };
  }, [visible, meeting]);

  // Cleanup all WebRTC & Socket connections
  const cleanupAllConnections = () => {
    if (lobbyPollRef.current) {
      clearInterval(lobbyPollRef.current);
      lobbyPollRef.current = null;
    }
    if (socketRef.current && meeting) {
      try {
        socketRef.current.emit('leave_meeting_room', {
          roomCode: meeting.room_code,
          participantId: user?.id ? `user_${user.id}` : undefined,
        });
        socketRef.current.disconnect();
      } catch (e) {}
      socketRef.current = null;
    }
    Object.values(peersRef.current).forEach((pc: any) => {
      try {
        pc.close();
      } catch (e) {}
    });
    peersRef.current = {};
    setRemoteStreams({});
    setRemoteParticipants([]);
    setWaitingParticipants([]);
    setRoomPhase('prejoin');
    setViewMode('conference');
    setActiveDrawer('none');
    setIsHandRaised(false);
    stopLocalCamera();
  };

  const loadMeetingRoomData = async (roomCode: string, meetingId: number) => {
    try {
      setLoadingDetails(true);
      const res = await getMeetingDetails(roomCode);
      const roomParticipants = (res as any).participants || res.data?.participants || [];
      if (roomParticipants.length > 0) {
        setParticipants(roomParticipants);
      }

      // Load Notes
      const notesRes = await getMeetingNotes(meetingId);
      const notesObj = (notesRes as any).notes || notesRes.data?.notes;
      if (notesObj) {
        setNotesContent(notesObj.notes_content || '');
        setActionItems(notesObj.action_items || '');
      }
    } catch {
      // Quiet fallback
    } finally {
      setLoadingDetails(false);
    }
  };

  // ─── WEBRTC PEER CONNECTION BUILDER ──────────────────────────────────────────
  const createPeerConnection = useCallback(
    (targetSocketId: string, isInitiator: boolean, targetParticipant?: any) => {
      const webrtc = getWebRTCModule();
      const PeerConnectionClass =
        webrtc?.RTCPeerConnection || (globalThis as any)?.RTCPeerConnection;
      if (!PeerConnectionClass) return null;

      // Close existing PC if any
      if (peersRef.current[targetSocketId]) {
        try {
          peersRef.current[targetSocketId].close();
        } catch (e) {}
        delete peersRef.current[targetSocketId];
      }

      const configuration = {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
          { urls: 'stun:stun2.l.google.com:19302' },
        ],
      };

      const pc = new PeerConnectionClass(configuration);
      peersRef.current[targetSocketId] = pc;
      (pc as any)._pendingCandidates = [];

      // Add local tracks to peer connection
      const curStream = streamRef.current;
      if (curStream) {
        try {
          if (typeof curStream.getTracks === 'function') {
            curStream.getTracks().forEach((track: any) => {
              pc.addTrack(track, curStream);
            });
          }
        } catch (err) {
          console.warn('Error adding track to PC:', err);
        }
      }

      // Ensure audio and video transceivers exist so SDP always has m-lines
      try {
        pc.addTransceiver('audio', { direction: 'sendrecv' });
      } catch (e) {}
      try {
        pc.addTransceiver('video', { direction: 'sendrecv' });
      } catch (e) {}

      // Handle ICE Candidates
      pc.onicecandidate = (event: any) => {
        if (event.candidate && socketRef.current) {
          socketRef.current.emit('webrtc_signal', {
            to: targetSocketId,
            signal: {
              type: 'candidate',
              candidate: event.candidate,
            },
          });
        }
      };

      // Handle Remote Track
      pc.ontrack = (event: any) => {
        const MediaStreamClass = webrtc?.MediaStream || (globalThis as any)?.MediaStream;
        const stream =
          event.streams && event.streams[0]
            ? event.streams[0]
            : MediaStreamClass
            ? new MediaStreamClass([event.track])
            : null;

        if (stream) {
          setRemoteStreams((prev) => ({
            ...prev,
            [targetSocketId]: stream,
          }));
        }

        if (targetParticipant) {
          setRemoteParticipants((prev) => {
            const exists = prev.some((p) => p.socketId === targetSocketId);
            if (exists) return prev;
            return [...prev, { ...targetParticipant, socketId: targetSocketId }];
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (
          pc.connectionState === 'disconnected' ||
          pc.connectionState === 'failed' ||
          pc.connectionState === 'closed'
        ) {
          setRemoteStreams((prev) => {
            const next = { ...prev };
            delete next[targetSocketId];
            return next;
          });
        }
      };

      if (isInitiator) {
        (async () => {
          try {
            const offer = await pc.createOffer({
              offerToReceiveAudio: true,
              offerToReceiveVideo: true,
            });
            await pc.setLocalDescription(offer);
            if (socketRef.current) {
              socketRef.current.emit('webrtc_signal', {
                to: targetSocketId,
                signal: {
                  type: 'offer',
                  sdp: offer,
                },
              });
            }
          } catch (err) {
            console.warn('Error creating WebRTC offer:', err);
          }
        })();
      }

      return pc;
    },
    [getWebRTCModule]
  );

  // ─── CONNECT TO LIVE MEETING ROOM ────────────────────────────────────────────
  const enterLiveMeetingRoom = async (roomCode: string) => {
    if (lobbyPollRef.current) {
      clearInterval(lobbyPollRef.current);
      lobbyPollRef.current = null;
    }

    setRoomPhase('live');

    try {
      const socket = await getMeetingSocket();
      socketRef.current = socket;

      const myIdentity = user?.id ? `user_${user.id}` : `guest_${Date.now()}`;
      const myDisplayName = user?.name || user?.username || 'Guest';

      socket.emit('join_meeting_room', {
        roomCode,
        participant: {
          id: myIdentity,
          user_id: user?.id,
          name: myDisplayName,
          role: isHost ? 'host' : 'participant',
        },
      });

      // Existing peers in the room -> Initiate WebRTC connection
      socket.off('existing_meeting_peers');
      socket.on('existing_meeting_peers', ({ peers }: any) => {
        if (!peers || !Array.isArray(peers)) return;

        peers.forEach(({ socketId, participant }: any) => {
          if (socketId !== socket.id) {
            setRemoteParticipants((prev) => {
              if (prev.some((p) => p.socketId === socketId)) return prev;
              return [...prev, { ...(participant || {}), socketId }];
            });
            createPeerConnection(socketId, true, participant);
          }
        });
      });

      // New peer joined room
      socket.off('peer_joined');
      socket.on('peer_joined', ({ participant, socketId }: any) => {
        if (socketId !== socket.id) {
          setRemoteParticipants((prev) => {
            if (prev.some((p) => p.socketId === socketId)) return prev;
            return [...prev, { ...(participant || {}), socketId }];
          });
        }
      });

      // WebRTC Signal exchange (Offer, Answer, ICE Candidate)
      socket.off('webrtc_signal');
      socket.on('webrtc_signal', async ({ from, fromParticipant, signal }: any) => {
        if (!from || !signal) return;
        const webrtc = getWebRTCModule();
        const SessionDescClass =
          webrtc?.RTCSessionDescription || (globalThis as any)?.RTCSessionDescription;
        const IceCandidateClass =
          webrtc?.RTCIceCandidate || (globalThis as any)?.RTCIceCandidate;

        try {
          if (signal.type === 'offer') {
            const pc = createPeerConnection(from, false, fromParticipant);
            if (!pc) return;

            if (SessionDescClass) {
              await pc.setRemoteDescription(new SessionDescClass(signal.sdp));
            }

            if ((pc as any)._pendingCandidates?.length && IceCandidateClass) {
              for (const cand of (pc as any)._pendingCandidates) {
                await pc.addIceCandidate(new IceCandidateClass(cand)).catch(() => {});
              }
              (pc as any)._pendingCandidates = [];
            }

            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);

            socket.emit('webrtc_signal', {
              to: from,
              signal: {
                type: 'answer',
                sdp: answer,
              },
            });
          } else if (signal.type === 'answer') {
            const pc = peersRef.current[from];
            if (pc && SessionDescClass) {
              await pc.setRemoteDescription(new SessionDescClass(signal.sdp));
              if ((pc as any)._pendingCandidates?.length && IceCandidateClass) {
                for (const cand of (pc as any)._pendingCandidates) {
                  await pc.addIceCandidate(new IceCandidateClass(cand)).catch(() => {});
                }
                (pc as any)._pendingCandidates = [];
              }
            }
          } else if (signal.type === 'candidate') {
            const pc = peersRef.current[from];
            if (pc) {
              if (pc.remoteDescription?.type && IceCandidateClass) {
                await pc.addIceCandidate(new IceCandidateClass(signal.candidate)).catch(() => {});
              } else {
                if (!(pc as any)._pendingCandidates) (pc as any)._pendingCandidates = [];
                (pc as any)._pendingCandidates.push(signal.candidate);
              }
            }
          }
        } catch (err) {
          console.warn('Error processing WebRTC signal:', err);
        }
      });

      // Peer left room
      socket.off('peer_left');
      socket.on('peer_left', ({ socketId }: any) => {
        if (socketId && peersRef.current[socketId]) {
          try {
            peersRef.current[socketId].close();
          } catch (e) {}
          delete peersRef.current[socketId];
        }
        setRemoteStreams((prev) => {
          const next = { ...prev };
          if (socketId) delete next[socketId];
          return next;
        });
        setRemoteParticipants((prev) => prev.filter((p) => p.socketId !== socketId));
      });

      // Host Lobby Queue Listeners
      if (isHost) {
        socket.off('lobby_updated');
        socket.on('lobby_updated', (data: any) => {
          const partId = data.participantId || data.id;
          setWaitingParticipants((prev) => {
            if (prev.some((p) => (p.id || p.participantId) === partId)) return prev;
            return [...prev, data];
          });
        });

        socket.off('participant_admitted');
        socket.on('participant_admitted', ({ participantId }: any) => {
          setWaitingParticipants((prev) =>
            prev.filter((p) => (p.id || p.participantId) !== participantId)
          );
        });
      }

      // Chat Messages
      socket.off('meeting_chat_message');
      socket.on('meeting_chat_message', (msg: any) => {
        setChatMessages((prev) => [
          ...prev,
          {
            id: msg.id || `chat-${Date.now()}`,
            sender: msg.senderName || msg.sender || 'Participant',
            time: new Date(msg.timestamp || Date.now()).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            }),
            text: msg.text || msg.message || '',
            isMe: msg.senderId === user?.id,
          },
        ]);
        if (activeDrawer !== 'chat') {
          setUnreadChatCount((c) => c + 1);
        }
      });

      // Meeting Ended
      socket.off('meeting_ended');
      socket.on('meeting_ended', () => {
        Alert.alert('Meeting Ended', 'The host has ended this meeting.');
        cleanupAllConnections();
        onClose(true);
      });
    } catch (err) {
      console.warn('Error entering live meeting room:', err);
    }
  };

  // ─── PARTICIPANT: "JOIN MEETING NOW" BUTTON PRESSED ──────────────────────────
  const handleJoinMeetingNow = async () => {
    if (!meeting) return;
    if (isJoining) return;
    setIsJoining(true);

    try {
      const payload = {
        guest_name: user?.name || user?.username || 'Guest',
        guest_email: user?.email || null,
      };

      const res = await getMeetingToken(meeting.room_code, payload);
      const resData = (res as any).data || res;
      const status = resData?.status || (res as any).status;

      if (status === 'ended') {
        Alert.alert('Meeting Concluded', 'This meeting has already ended.');
        cleanupAllConnections();
        onClose(false);
        return;
      }

      if (status === 'waiting_room') {
        // Enqueued in waiting room lobby!
        const partId = resData?.participantId || (res as any).participantId;
        setWaitingParticipantId(partId);
        setRoomPhase('waiting_room');
        setLobbyStatusMessage(
          resData?.message ||
            (res as any).message ||
            'You are in the waiting room. The meeting host will admit you shortly.'
        );

        // Connect socket and listen for admission
        try {
          const socket = await getMeetingSocket();
          socketRef.current = socket;

          socket.emit('join_lobby', {
            roomCode: meeting.room_code,
            participant: {
              id: partId,
              name: payload.guest_name,
              email: payload.guest_email,
            },
          });

          socket.off('participant_admitted');
          socket.on('participant_admitted', async (data: any) => {
            if (!data?.participantId || data.participantId === partId) {
              if (lobbyPollRef.current) clearInterval(lobbyPollRef.current);
              enterLiveMeetingRoom(meeting.room_code);
            }
          });

          socket.off('participant_rejected');
          socket.on('participant_rejected', (data: any) => {
            if (!data?.participantId || data.participantId === partId) {
              if (lobbyPollRef.current) clearInterval(lobbyPollRef.current);
              Alert.alert('Admission Declined', 'The host has declined your request to join this meeting.');
              cleanupAllConnections();
              onClose(false);
            }
          });
        } catch (socketErr) {
          console.warn('Socket error while joining lobby:', socketErr);
        }

        // 3-second fallback polling interval calling getMeetingToken
        if (lobbyPollRef.current) clearInterval(lobbyPollRef.current);
        lobbyPollRef.current = setInterval(async () => {
          try {
            const checkRes = await getMeetingToken(meeting.room_code, payload);
            const checkStatus = (checkRes as any).status || (checkRes as any).data?.status;
            if (checkStatus === 'admitted') {
              if (lobbyPollRef.current) clearInterval(lobbyPollRef.current);
              enterLiveMeetingRoom(meeting.room_code);
            }
          } catch {}
        }, 3000);
      } else if (status === 'admitted' || isHost) {
        enterLiveMeetingRoom(meeting.room_code);
      } else {
        enterLiveMeetingRoom(meeting.room_code);
      }
    } catch (err: any) {
      console.warn('Error joining meeting:', err);
      enterLiveMeetingRoom(meeting.room_code);
    } finally {
      setIsJoining(false);
    }
  };

  const formatTimer = (totalSec: number) => {
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
  };

  const handleCopyRoomCode = () => {
    if (!meeting) return;
    Clipboard.setString(meeting.room_code);
    Alert.alert('Copied', `Room Code ${meeting.room_code} copied to clipboard!`);
  };

  // Leave / End Meeting
  const handleLeaveOrEnd = () => {
    if (!meeting) return;

    if (isHost && roomPhase === 'live') {
      Alert.alert(
        'Host Actions',
        'Do you want to end this meeting for everyone or just leave?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Leave Meeting',
            onPress: () => {
              cleanupAllConnections();
              onClose(false);
            },
          },
          {
            text: 'End for All',
            style: 'destructive',
            onPress: async () => {
              try {
                await endMeeting(meeting.room_code);
              } catch {}
              cleanupAllConnections();
              onClose(true);
            },
          },
        ]
      );
    } else {
      Alert.alert('Exit Room', 'Are you sure you want to leave?', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Leave',
          style: 'destructive',
          onPress: () => {
            cleanupAllConnections();
            onClose(false);
          },
        },
      ]);
    }
  };

  // Toggle Hand
  const handleToggleHand = () => {
    const next = !isHandRaised;
    setIsHandRaised(next);
    if (next) {
      Alert.alert('Hand Raised', 'Your hand has been raised. The host has been notified.');
    }
  };

  // Send Chat Message
  const handleSendChat = () => {
    if (!newChatText.trim() || !meeting) return;
    const msg: ChatMessage = {
      id: `chat-${Date.now()}`,
      sender: user?.name || user?.username || 'You',
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      text: newChatText.trim(),
      isMe: true,
    };
    setChatMessages((prev) => [...prev, msg]);

    if (socketRef.current) {
      socketRef.current.emit('meeting_chat_message', {
        roomCode: meeting.room_code,
        message: {
          id: msg.id,
          text: msg.text,
          senderName: user?.name || user?.username || 'Participant',
        },
      });
    }

    setNewChatText('');
  };

  // Save Notes
  const handleSaveNotes = async () => {
    if (!meeting) return;
    try {
      setIsSavingNotes(true);
      const res = await saveMeetingNotes(meeting.id, {
        notes_content: notesContent,
        action_items: actionItems,
      });
      if (res.success) {
        Alert.alert('Notes Saved', 'Collaborative meeting notes updated successfully.');
      }
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Could not save notes');
    } finally {
      setIsSavingNotes(false);
    }
  };

  // Host: Admit participant from lobby
  const handleAdmitParticipant = async (p: any) => {
    if (!meeting) return;
    const pId = p.id || p.participantId;
    try {
      const res = await admitParticipant(meeting.room_code, pId);
      if (res.success) {
        setWaitingParticipants((prev) =>
          prev.filter((item) => (item.id || item.participantId) !== pId)
        );
        Alert.alert('Admitted', `${p.name || p.display_name || 'Participant'} admitted to call.`);
      }
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Could not admit participant');
    }
  };

  // Host: Deny participant from lobby
  const handleDenyParticipant = async (p: any) => {
    if (!meeting) return;
    const pId = p.id || p.participantId;
    try {
      const res = await denyParticipant(meeting.room_code, pId);
      if (res.success) {
        setWaitingParticipants((prev) =>
          prev.filter((item) => (item.id || item.participantId) !== pId)
        );
      }
    } catch {}
  };

  if (!visible || !meeting) return null;

  const RTCViewComponent = getRTCViewComponent();
  const localStreamUrl = getStreamURL(localStream);
  const remoteSocketIds = Object.keys(remoteStreams);
  const hasRemotePeers = remoteSocketIds.length > 0;
  const activeRemoteSocketId = selectedPeerSocketId || remoteSocketIds[0];
  const activeRemoteStream = hasRemotePeers ? remoteStreams[activeRemoteSocketId] : null;
  const activeRemoteStreamUrl = getStreamURL(activeRemoteStream);
  const activeRemotePeer = remoteParticipants.find((p) => p.socketId === activeRemoteSocketId) || {
    name: meeting.host_name || 'Meeting Host',
    role: meeting.host_id ? 'host' : 'participant',
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      statusBarTranslucent={true}
      onRequestClose={handleLeaveOrEnd}
    >
      <View style={styles.roomContainer}>
        <StatusBar barStyle="light-content" />

        {/* ═══════════════════════════════════════════════════════════════════ */}
        {/* 1. PRE-JOIN GREEN ROOM SCREEN ("Ready to Join" & Preview)           */}
        {/* ═══════════════════════════════════════════════════════════════════ */}
        {roomPhase === 'prejoin' && (
          <View style={styles.phaseFullView}>
            {/* Top Bar */}
            <View style={[styles.prejoinHeader, { paddingTop: topPadding }]}>
              <View style={styles.prejoinHeaderLeft}>
                <View style={styles.liveIndicatorRow}>
                  <View style={styles.liveDot} />
                  <Text style={styles.liveText}>READY TO JOIN</Text>
                </View>
                <TouchableOpacity
                  style={styles.roomCodeChip}
                  onPress={handleCopyRoomCode}
                  activeOpacity={0.7}
                >
                  <Text style={styles.roomCodeChipText}>{meeting.room_code}</Text>
                  <Copy size={11} color="#94A3B8" />
                </TouchableOpacity>
              </View>

              <TouchableOpacity style={styles.closeBtnCircle} onPress={handleLeaveOrEnd}>
                <X size={18} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            {/* Center Stage Camera Preview Card */}
            <View style={styles.prejoinStageWrapper}>
              <View style={styles.prejoinCard}>
                <View style={styles.prejoinVideoContainer}>
                  {!isCamOff && localStreamUrl && RTCViewComponent ? (
                    <View style={styles.rtcVideoWrapper}>
                      {React.createElement(RTCViewComponent, {
                        streamURL: localStreamUrl,
                        style: styles.rtcLiveVideo,
                        objectFit: 'cover',
                        mirror: true,
                        zOrder: 0,
                      })}
                    </View>
                  ) : (
                    <View style={styles.prejoinAvatarCenter}>
                      <View style={styles.stageAvatarLarge}>
                        <Text style={styles.stageAvatarLargeText}>
                          {(user?.name || user?.username || 'U').charAt(0).toUpperCase()}
                        </Text>
                      </View>
                      <Text style={styles.prejoinAvatarLabel}>
                        {isCamOff ? 'Camera Turned Off' : isCameraStarting ? 'Starting Camera...' : 'Camera Standby'}
                      </Text>
                    </View>
                  )}

                  {/* Camera test status badge */}
                  <View style={styles.prejoinCamBadge}>
                    <View
                      style={[
                        styles.statusDot,
                        !isCamOff && localStreamUrl ? styles.statusDotGreen : styles.statusDotRed,
                      ]}
                    />
                    <Text style={styles.prejoinCamBadgeText}>
                      {!isCamOff && localStreamUrl ? 'Camera Preview Live' : 'Camera Off'}
                    </Text>
                  </View>
                </View>

                {/* Media Controls Toolbar */}
                <View style={styles.prejoinMediaToolbar}>
                  <TouchableOpacity
                    style={[styles.prejoinMediaBtn, isMicMuted && styles.prejoinMediaBtnMuted]}
                    onPress={handleToggleMic}
                    activeOpacity={0.8}
                  >
                    {isMicMuted ? <MicOff size={20} color="#EF4444" /> : <Mic size={20} color="#FFFFFF" />}
                    <Text style={styles.prejoinMediaBtnText}>{isMicMuted ? 'Muted' : 'Mic On'}</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.prejoinMediaBtn, isCamOff && styles.prejoinMediaBtnMuted]}
                    onPress={handleToggleCam}
                    activeOpacity={0.8}
                  >
                    {isCamOff ? <VideoOff size={20} color="#EF4444" /> : <VideoIcon size={20} color="#FFFFFF" />}
                    <Text style={styles.prejoinMediaBtnText}>{isCamOff ? 'Cam Off' : 'Cam On'}</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Meeting Info Card */}
              <View style={styles.prejoinInfoCard}>
                <Text style={styles.prejoinMeetingTitle} numberOfLines={2}>
                  {meeting.title}
                </Text>
                <View style={styles.prejoinHostRow}>
                  <Users size={14} color="#94A3B8" />
                  <Text style={styles.prejoinHostText}>
                    Host: <Text style={styles.textWhite}>{meeting.host_name || 'Admin'}</Text>
                  </Text>
                </View>
              </View>

              {/* "JOIN MEETING NOW" BIG BUTTON */}
              <TouchableOpacity
                style={styles.joinMeetingNowBtn}
                onPress={handleJoinMeetingNow}
                disabled={isJoining}
                activeOpacity={0.85}
              >
                {isJoining ? (
                  <View style={styles.rowCentered}>
                    <ActivityIndicator size="small" color="#FFFFFF" style={{ marginRight: 8 }} />
                    <Text style={styles.joinMeetingNowBtnText}>Connecting to Room...</Text>
                  </View>
                ) : (
                  <View style={styles.rowCentered}>
                    <LogIn size={18} color="#FFFFFF" style={{ marginRight: 8 }} />
                    <Text style={styles.joinMeetingNowBtnText}>Join Meeting Now</Text>
                  </View>
                )}
              </TouchableOpacity>

              <TouchableOpacity style={styles.prejoinCancelBtn} onPress={handleLeaveOrEnd}>
                <Text style={styles.prejoinCancelBtnText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* ═══════════════════════════════════════════════════════════════════ */}
        {/* 2. WAITING ROOM SCREEN (Lobby Queue View)                           */}
        {/* ═══════════════════════════════════════════════════════════════════ */}
        {roomPhase === 'waiting_room' && (
          <View style={styles.phaseFullView}>
            {/* Top Bar */}
            <View style={[styles.prejoinHeader, { paddingTop: topPadding }]}>
              <View style={styles.prejoinHeaderLeft}>
                <View style={styles.waitingIndicatorRow}>
                  <Clock size={12} color="#F59E0B" />
                  <Text style={styles.waitingIndicatorText}>LOBBY QUEUE</Text>
                </View>
                <TouchableOpacity
                  style={styles.roomCodeChip}
                  onPress={handleCopyRoomCode}
                  activeOpacity={0.7}
                >
                  <Text style={styles.roomCodeChipText}>{meeting.room_code}</Text>
                  <Copy size={11} color="#94A3B8" />
                </TouchableOpacity>
              </View>

              <TouchableOpacity style={styles.leaveBtn} onPress={handleLeaveOrEnd}>
                <PhoneOff size={13} color="#FFFFFF" />
                <Text style={styles.leaveBtnText}>Exit</Text>
              </TouchableOpacity>
            </View>

            {/* Waiting Room Body */}
            <View style={styles.waitingRoomContainer}>
              <View style={styles.waitingRoomCard}>
                <Animated.View
                  style={[
                    styles.waitingShieldIconWrap,
                    { transform: [{ scale: pulseAnim }] },
                  ]}
                >
                  <Shield size={38} color="#F59E0B" />
                </Animated.View>

                <Text style={styles.waitingRoomTitle}>Waiting Room</Text>
                <Text style={styles.waitingRoomMessage}>{lobbyStatusMessage}</Text>

                {/* Selfie Camera Check Window while waiting */}
                <View style={styles.waitingSelfieCard}>
                  {!isCamOff && localStreamUrl && RTCViewComponent ? (
                    <View style={styles.rtcVideoWrapper}>
                      {React.createElement(RTCViewComponent, {
                        streamURL: localStreamUrl,
                        style: styles.rtcLiveVideo,
                        objectFit: 'cover',
                        mirror: true,
                        zOrder: 0,
                      })}
                    </View>
                  ) : (
                    <View style={styles.waitingSelfiePlaceholder}>
                      <Text style={styles.waitingSelfieInitials}>
                        {(user?.name || user?.username || 'U').charAt(0).toUpperCase()}
                      </Text>
                    </View>
                  )}

                  <View style={styles.waitingSelfieBadge}>
                    <Text style={styles.waitingSelfieBadgeText}>Your Video Preview</Text>
                  </View>
                </View>

                {/* Toggles while waiting */}
                <View style={styles.waitingTogglesRow}>
                  <TouchableOpacity
                    style={[styles.waitingToggleBtn, isMicMuted && styles.waitingToggleBtnActive]}
                    onPress={handleToggleMic}
                  >
                    {isMicMuted ? <MicOff size={16} color="#EF4444" /> : <Mic size={16} color="#10B981" />}
                    <Text style={styles.waitingToggleText}>{isMicMuted ? 'Muted' : 'Mic Active'}</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.waitingToggleBtn, isCamOff && styles.waitingToggleBtnActive]}
                    onPress={handleToggleCam}
                  >
                    {isCamOff ? <VideoOff size={16} color="#EF4444" /> : <VideoIcon size={16} color="#38BDF8" />}
                    <Text style={styles.waitingToggleText}>{isCamOff ? 'Cam Muted' : 'Cam Active'}</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.waitingPulseBanner}>
                  <ActivityIndicator size="small" color="#F59E0B" style={{ marginRight: 8 }} />
                  <Text style={styles.waitingPulseBannerText}>Host notified • Waiting for host admission...</Text>
                </View>
              </View>

              <TouchableOpacity style={styles.leaveLobbyBtn} onPress={handleLeaveOrEnd}>
                <Text style={styles.leaveLobbyBtnText}>Leave Waiting Room</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* ═══════════════════════════════════════════════════════════════════ */}
        {/* 3. LIVE MEETING ROOM (Teams-Style Video Call with PiP)              */}
        {/* ═══════════════════════════════════════════════════════════════════ */}
        {roomPhase === 'live' && (
          <View style={styles.phaseFullView}>
            {/* Top Header */}
            <View style={[styles.topHeader, { paddingTop: topPadding }]}>
              {/* Row 1: Status, Timer, Room Code & Leave Button */}
              <View style={styles.headerTopRow}>
                <View style={styles.headerTopLeft}>
                  <View style={styles.liveIndicatorRow}>
                    <View style={styles.liveDot} />
                    <Text style={styles.liveText}>LIVE</Text>
                    <Text style={styles.timerText}>{formatTimer(elapsedSeconds)}</Text>
                  </View>

                  <TouchableOpacity
                    style={styles.roomCodeChip}
                    onPress={handleCopyRoomCode}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.roomCodeChipText}>{meeting.room_code}</Text>
                    <Copy size={11} color="#94A3B8" />
                  </TouchableOpacity>
                </View>

                <TouchableOpacity style={styles.leaveBtn} onPress={handleLeaveOrEnd}>
                  <PhoneOff size={13} color="#FFFFFF" />
                  <Text style={styles.leaveBtnText}>{isHost ? 'End' : 'Leave'}</Text>
                </TouchableOpacity>
              </View>

              {/* Row 2: Mode Switcher Tabs (Conference vs Whiteboard) */}
              <View style={styles.headerBottomRow}>
                <View style={styles.viewModeSwitcher}>
                  <TouchableOpacity
                    style={[styles.modeTab, viewMode === 'conference' && styles.modeTabActive]}
                    onPress={() => setViewMode('conference')}
                  >
                    <VideoIcon size={13} color={viewMode === 'conference' ? '#FFFFFF' : '#94A3B8'} />
                    <Text
                      style={[
                        styles.modeTabText,
                        viewMode === 'conference' && styles.modeTabTextActive,
                      ]}
                    >
                      Conference
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.modeTab, viewMode === 'whiteboard' && styles.modeTabActive]}
                    onPress={() => setViewMode('whiteboard')}
                  >
                    <PenTool size={13} color={viewMode === 'whiteboard' ? '#FFFFFF' : '#94A3B8'} />
                    <Text
                      style={[
                        styles.modeTabText,
                        viewMode === 'whiteboard' && styles.modeTabTextActive,
                      ]}
                    >
                      Whiteboard
                    </Text>
                  </TouchableOpacity>
                </View>

                {viewMode === 'whiteboard' && (
                  <TouchableOpacity
                    style={styles.whiteboardSplitToggle}
                    onPress={() => setWhiteboardSplit(!whiteboardSplit)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.whiteboardSplitToggleText}>
                      {whiteboardSplit ? 'Full Canvas' : 'Show Video'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* Host Floating Lobby Banner */}
            {isHost && waitingParticipants.length > 0 && (
              <View style={styles.hostLobbyBanner}>
                <View style={styles.hostLobbyBannerLeft}>
                  <View style={styles.lobbyAlertIconWrap}>
                    <Shield size={16} color="#F59E0B" />
                  </View>
                  <View>
                    <Text style={styles.hostLobbyBannerTitle} numberOfLines={1}>
                      {waitingParticipants[0].name || waitingParticipants[0].display_name || 'Participant'}
                    </Text>
                    <Text style={styles.hostLobbyBannerSub}>is waiting in the lobby</Text>
                  </View>
                </View>
                <View style={styles.hostLobbyBannerActions}>
                  <TouchableOpacity
                    style={styles.hostLobbyAdmitBtn}
                    onPress={() => handleAdmitParticipant(waitingParticipants[0])}
                  >
                    <Check size={14} color="#FFFFFF" />
                    <Text style={styles.hostLobbyAdmitText}>Admit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.hostLobbyDenyBtn}
                    onPress={() => handleDenyParticipant(waitingParticipants[0])}
                  >
                    <X size={14} color="#EF4444" />
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Main Stage Area */}
            <View style={styles.stageArea}>
              {viewMode === 'conference' ? (
                <View style={styles.conferenceContainer}>
                  {/* MAIN STAGE CARD */}
                  <View style={styles.mainStageCard}>
                    {hasRemotePeers ? (
                      /* TEAMS DUAL CALL: Remote Peer on Main Stage, Local User in PiP */
                      <View style={styles.stageVideoPlaceholder}>
                        {!isPiPSwapped ? (
                          activeRemoteStreamUrl && RTCViewComponent ? (
                            <View style={styles.rtcVideoWrapper}>
                              {React.createElement(RTCViewComponent, {
                                streamURL: activeRemoteStreamUrl,
                                style: styles.rtcLiveVideo,
                                objectFit: 'cover',
                                mirror: false,
                                zOrder: 0,
                              })}
                            </View>
                          ) : (
                            <View style={styles.stageCenterPresence}>
                              <View style={styles.stageAvatarLarge}>
                                <Text style={styles.stageAvatarLargeText}>
                                  {(activeRemotePeer.name || 'P').charAt(0).toUpperCase()}
                                </Text>
                              </View>
                              <Text style={styles.stageCenterLabel}>
                                {activeRemotePeer.name || 'Remote Peer'} (Camera Off)
                              </Text>
                            </View>
                          )
                        ) : (
                          /* Swapped: Local User on Main Stage */
                          !isCamOff && localStreamUrl && RTCViewComponent ? (
                            <View style={styles.rtcVideoWrapper}>
                              {React.createElement(RTCViewComponent, {
                                streamURL: localStreamUrl,
                                style: styles.rtcLiveVideo,
                                objectFit: 'cover',
                                mirror: true,
                                zOrder: 0,
                              })}
                            </View>
                          ) : (
                            <View style={styles.stageCenterPresence}>
                              <View style={styles.stageAvatarLarge}>
                                <Text style={styles.stageAvatarLargeText}>
                                  {(user?.name || user?.username || 'U').charAt(0).toUpperCase()}
                                </Text>
                              </View>
                              <Text style={styles.stageCenterLabel}>Your camera is off</Text>
                            </View>
                          )
                        )}

                        {/* Main Stage Name Badge */}
                        <View style={styles.stageNameBadge}>
                          <Text style={styles.stageNameText}>
                            {!isPiPSwapped
                              ? `${activeRemotePeer.name || 'Remote Peer'} ${
                                  activeRemotePeer.role === 'host' ? '(Host)' : ''
                                }`
                              : `${user?.name || 'You'} (You)`}
                          </Text>
                          <Mic size={12} color="#10B981" />
                        </View>

                        {/* Floating Picture-in-Picture (PiP) Window */}
                        <TouchableOpacity
                          style={styles.floatingPiPContainer}
                          activeOpacity={0.9}
                          onPress={() => setIsPiPSwapped(!isPiPSwapped)}
                        >
                          {!isPiPSwapped ? (
                            !isCamOff && localStreamUrl && RTCViewComponent ? (
                              <View style={styles.pipRtcWrapper}>
                                {React.createElement(RTCViewComponent, {
                                  streamURL: localStreamUrl,
                                  style: styles.pipRtcVideo,
                                  objectFit: 'cover',
                                  mirror: true,
                                  zOrder: 2,
                                })}
                              </View>
                            ) : (
                              <View style={styles.pipAvatarFallback}>
                                <Text style={styles.pipAvatarText}>
                                  {(user?.name || user?.username || 'U').charAt(0).toUpperCase()}
                                </Text>
                              </View>
                            )
                          ) : (
                            activeRemoteStreamUrl && RTCViewComponent ? (
                              <View style={styles.pipRtcWrapper}>
                                {React.createElement(RTCViewComponent, {
                                  streamURL: activeRemoteStreamUrl,
                                  style: styles.pipRtcVideo,
                                  objectFit: 'cover',
                                  mirror: false,
                                  zOrder: 2,
                                })}
                              </View>
                            ) : (
                              <View style={styles.pipAvatarFallback}>
                                <Text style={styles.pipAvatarText}>
                                  {(activeRemotePeer.name || 'P').charAt(0).toUpperCase()}
                                </Text>
                              </View>
                            )
                          )}

                          {/* PiP Name Badge & Swap Icon */}
                          <View style={styles.pipOverlayBadge}>
                            <Text style={styles.pipOverlayText} numberOfLines={1}>
                              {!isPiPSwapped ? 'You' : activeRemotePeer.name || 'Peer'}
                            </Text>
                            <ArrowUpDown size={10} color="#FFFFFF" />
                          </View>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      /* Alone in room: Local User full stage */
                      <View style={styles.stageVideoPlaceholder}>
                        {!isCamOff && localStreamUrl && RTCViewComponent ? (
                          <View style={styles.rtcVideoWrapper}>
                            {React.createElement(RTCViewComponent, {
                              streamURL: localStreamUrl,
                              style: styles.rtcLiveVideo,
                              objectFit: 'cover',
                              mirror: true,
                              zOrder: 0,
                            })}
                          </View>
                        ) : (
                          <View style={styles.stageCenterPresence}>
                            <View style={styles.stageAvatarLarge}>
                              <Text style={styles.stageAvatarLargeText}>
                                {(user?.name || user?.username || 'U').charAt(0).toUpperCase()}
                              </Text>
                            </View>
                            <Text style={styles.stageCenterLabel}>
                              {isCamOff ? 'Camera Turned Off' : 'Connecting Camera...'}
                            </Text>
                          </View>
                        )}

                        {/* Top status */}
                        <View style={styles.stageTopBar}>
                          <View style={styles.camStatusPill}>
                            <View
                              style={[
                                styles.statusDot,
                                !isCamOff && localStreamUrl ? styles.statusDotGreen : styles.statusDotRed,
                              ]}
                            />
                            <Text style={styles.camStatusText}>
                              {!isCamOff && localStreamUrl ? 'Front Camera Active' : 'Camera Off'}
                            </Text>
                          </View>
                        </View>

                        {/* Local Name Badge */}
                        <View style={styles.stageNameBadge}>
                          <Text style={styles.stageNameText}>
                            {user?.name || user?.username || 'You'} (You)
                          </Text>
                          {isMicMuted ? <MicOff size={12} color="#EF4444" /> : <Mic size={12} color="#10B981" />}
                          {isHandRaised && (
                            <View style={styles.handBadge}>
                              <Hand size={11} color="#F59E0B" />
                            </View>
                          )}
                        </View>

                        {/* Waiting for Others Floating Banner */}
                        <View style={styles.aloneWaitingBanner}>
                          <Text style={styles.aloneWaitingTitle}>You are the only person here</Text>
                          <Text style={styles.aloneWaitingSub}>
                            Share the room code with colleagues to start video calling
                          </Text>
                          <TouchableOpacity style={styles.aloneShareBtn} onPress={handleCopyRoomCode}>
                            <Share2 size={12} color="#38BDF8" />
                            <Text style={styles.aloneShareBtnText}>Copy Room Code</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}
                  </View>

                  {/* PARTICIPANTS STRIP */}
                  {hasRemotePeers && (
                    <View style={styles.participantGrid}>
                      {remoteParticipants.map((p, index) => {
                        const isSelected = p.socketId === activeRemoteSocketId;
                        return (
                          <TouchableOpacity
                            key={p.socketId || index}
                            style={[styles.participantTile, isSelected && styles.participantTileSelected]}
                            onPress={() => setSelectedPeerSocketId(p.socketId)}
                          >
                            <View style={styles.tileAvatarWrap}>
                              <Text style={styles.tileAvatarText}>
                                {(p.name || 'P').charAt(0).toUpperCase()}
                              </Text>
                            </View>
                            <View style={styles.tileFooter}>
                              <Text style={styles.tileName} numberOfLines={1}>
                                {p.name || `Peer ${index + 1}`}
                              </Text>
                              <Mic size={11} color="#10B981" />
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                </View>
              ) : (
                /* Whiteboard Studio with In-Meeting Video Split Bar */
                <View style={styles.whiteboardEmbed}>
                  {whiteboardSplit && (
                    <View style={styles.whiteboardVideoStrip}>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.whiteboardVideoScroll}
                      >
                        {/* Self Mini Tile */}
                        <View style={styles.miniVideoTile}>
                          {!isCamOff && localStreamUrl && RTCViewComponent ? (
                            <View style={styles.miniRtcVideoWrap}>
                              {React.createElement(RTCViewComponent, {
                                streamURL: localStreamUrl,
                                style: styles.miniRtcVideo,
                                objectFit: 'cover',
                                mirror: true,
                              })}
                            </View>
                          ) : (
                            <View style={styles.miniAvatar}>
                              <Text style={styles.miniAvatarText}>
                                {(user?.name || user?.username || 'Y').charAt(0).toUpperCase()}
                              </Text>
                            </View>
                          )}
                          <View style={styles.miniVideoBadge}>
                            <Text style={styles.miniVideoName} numberOfLines={1}>
                              You
                            </Text>
                          </View>
                        </View>

                        {/* Remote Mini Tiles */}
                        {remoteParticipants.map((p, idx) => (
                          <View key={p.socketId || idx} style={styles.miniVideoTile}>
                            <View style={styles.miniAvatar}>
                              <Text style={styles.miniAvatarText}>
                                {(p.name || 'P').charAt(0).toUpperCase()}
                              </Text>
                            </View>
                            <View style={styles.miniVideoBadge}>
                              <Text style={styles.miniVideoName} numberOfLines={1}>
                                {p.name || `Peer ${idx + 1}`}
                              </Text>
                            </View>
                          </View>
                        ))}
                      </ScrollView>
                    </View>
                  )}

                  <WhiteboardCanvas
                    meetingId={meeting.id}
                    meetingTitle={meeting.title}
                    showHeader={true}
                    style={styles.whiteboardCanvasFull}
                  />
                </View>
              )}
            </View>

            {/* Bottom Controls Dock */}
            <View style={[styles.bottomDock, { paddingBottom: bottomPadding }]}>
              {/* Mic Button */}
              <TouchableOpacity
                style={[styles.dockBtn, isMicMuted && styles.dockBtnMuted]}
                onPress={handleToggleMic}
              >
                {isMicMuted ? <MicOff size={19} color="#EF4444" /> : <Mic size={19} color="#FFFFFF" />}
                <Text style={styles.dockBtnLabel}>{isMicMuted ? 'Unmute' : 'Mute'}</Text>
              </TouchableOpacity>

              {/* Cam Button */}
              <TouchableOpacity
                style={[styles.dockBtn, isCamOff && styles.dockBtnMuted]}
                onPress={handleToggleCam}
              >
                {isCamOff ? <VideoOff size={19} color="#EF4444" /> : <VideoIcon size={19} color="#FFFFFF" />}
                <Text style={styles.dockBtnLabel}>{isCamOff ? 'Start Cam' : 'Stop Cam'}</Text>
              </TouchableOpacity>

              {/* Hand Raise Button */}
              <TouchableOpacity
                style={[styles.dockBtn, isHandRaised && styles.dockBtnActive]}
                onPress={handleToggleHand}
              >
                <Hand size={19} color={isHandRaised ? '#F59E0B' : '#FFFFFF'} />
                <Text style={styles.dockBtnLabel}>{isHandRaised ? 'Hand Up' : 'Raise'}</Text>
              </TouchableOpacity>

              {/* Whiteboard Toggle Button */}
              <TouchableOpacity
                style={[styles.dockBtn, viewMode === 'whiteboard' && styles.dockBtnWhiteboardActive]}
                onPress={() => setViewMode(viewMode === 'whiteboard' ? 'conference' : 'whiteboard')}
              >
                <PenTool size={19} color={viewMode === 'whiteboard' ? '#FFFFFF' : '#F59E0B'} />
                <Text
                  style={[
                    styles.dockBtnLabel,
                    viewMode === 'whiteboard' && styles.dockBtnLabelAmber,
                  ]}
                >
                  Board
                </Text>
              </TouchableOpacity>

              {/* Chat Button */}
              <TouchableOpacity
                style={[styles.dockBtn, activeDrawer === 'chat' && styles.dockBtnActive]}
                onPress={() => {
                  setActiveDrawer(activeDrawer === 'chat' ? 'none' : 'chat');
                  setUnreadChatCount(0);
                }}
              >
                <MessageSquare size={19} color="#FFFFFF" />
                {unreadChatCount > 0 && (
                  <View style={styles.badgeCount}>
                    <Text style={styles.badgeCountText}>{unreadChatCount}</Text>
                  </View>
                )}
                <Text style={styles.dockBtnLabel}>Chat</Text>
              </TouchableOpacity>

              {/* Notes Button */}
              <TouchableOpacity
                style={[styles.dockBtn, activeDrawer === 'notes' && styles.dockBtnActive]}
                onPress={() => setActiveDrawer(activeDrawer === 'notes' ? 'none' : 'notes')}
              >
                <FileText size={19} color="#FFFFFF" />
                <Text style={styles.dockBtnLabel}>Notes</Text>
              </TouchableOpacity>

              {/* Participants & Lobby Button */}
              <TouchableOpacity
                style={[styles.dockBtn, activeDrawer === 'participants' && styles.dockBtnActive]}
                onPress={() =>
                  setActiveDrawer(activeDrawer === 'participants' ? 'none' : 'participants')
                }
              >
                <Users size={19} color="#FFFFFF" />
                {waitingParticipants.length > 0 && (
                  <View style={[styles.badgeCount, styles.badgeCountAmber]}>
                    <Text style={styles.badgeCountText}>{waitingParticipants.length}</Text>
                  </View>
                )}
                <Text style={styles.dockBtnLabel}>People</Text>
              </TouchableOpacity>
            </View>

            {/* In-Meeting Drawers / Sheets */}
            {activeDrawer !== 'none' && (
              <View style={styles.drawerOverlay}>
                <View style={styles.drawerSheet}>
                  {/* Drawer Header */}
                  <View style={styles.drawerHeader}>
                    <Text style={styles.drawerHeaderTitle}>
                      {activeDrawer === 'chat'
                        ? 'In-Meeting Chat'
                        : activeDrawer === 'notes'
                        ? 'Collaborative Notes'
                        : 'Meeting Participants & Lobby'}
                    </Text>
                    <TouchableOpacity onPress={() => setActiveDrawer('none')} style={styles.drawerCloseBtn}>
                      <X size={18} color="#94A3B8" />
                    </TouchableOpacity>
                  </View>

                  {/* DRAWER 1: CHAT */}
                  {activeDrawer === 'chat' && (
                    <View style={styles.chatDrawerBody}>
                      <ScrollView style={styles.chatScroll} contentContainerStyle={styles.chatContent}>
                        {chatMessages.map((msg) => (
                          <View
                            key={msg.id}
                            style={[
                              styles.chatBubble,
                              msg.isMe ? styles.chatBubbleMe : styles.chatBubbleOther,
                            ]}
                          >
                            <View style={styles.chatBubbleMeta}>
                              <Text style={styles.chatSenderName}>{msg.sender}</Text>
                              <Text style={styles.chatTimestamp}>{msg.time}</Text>
                            </View>
                            <Text style={styles.chatMessageText}>{msg.text}</Text>
                          </View>
                        ))}
                      </ScrollView>

                      <View style={styles.chatInputBar}>
                        <TextInput
                          style={styles.chatInput}
                          placeholder="Send message to room..."
                          placeholderTextColor="#94A3B8"
                          value={newChatText}
                          onChangeText={setNewChatText}
                          onSubmitEditing={handleSendChat}
                        />
                        <TouchableOpacity style={styles.chatSendBtn} onPress={handleSendChat}>
                          <Send size={15} color="#FFFFFF" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}

                  {/* DRAWER 2: NOTES */}
                  {activeDrawer === 'notes' && (
                    <View style={styles.notesDrawerBody}>
                      <ScrollView style={styles.notesScroll}>
                        <Text style={styles.notesInputLabel}>Meeting Minutes & Discussion</Text>
                        <TextInput
                          style={styles.notesTextArea}
                          placeholder="Document decisions, key talking points, and discussion..."
                          placeholderTextColor="#94A3B8"
                          multiline
                          numberOfLines={6}
                          value={notesContent}
                          onChangeText={setNotesContent}
                        />

                        <Text style={[styles.notesInputLabel, { marginTop: 14 }]}>
                          Action Items & Next Steps
                        </Text>
                        <TextInput
                          style={[styles.notesTextArea, { height: 90 }]}
                          placeholder="1. @Design - finalize mockup\n2. @Backend - deploy endpoint"
                          placeholderTextColor="#94A3B8"
                          multiline
                          numberOfLines={3}
                          value={actionItems}
                          onChangeText={setActionItems}
                        />
                      </ScrollView>

                      <View style={styles.notesFooter}>
                        <TouchableOpacity
                          style={[styles.saveNotesBtn, isSavingNotes && styles.btnDisabled]}
                          onPress={handleSaveNotes}
                          disabled={isSavingNotes}
                        >
                          {isSavingNotes ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : (
                            <>
                              <Save size={15} color="#FFFFFF" />
                              <Text style={styles.saveNotesBtnText}>Save Notes</Text>
                            </>
                          )}
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}

                  {/* DRAWER 3: PARTICIPANTS & LOBBY */}
                  {activeDrawer === 'participants' && (
                    <ScrollView style={styles.participantsScroll}>
                      {/* Waiting Lobby section */}
                      {waitingParticipants.length > 0 && (
                        <View style={styles.lobbySection}>
                          <Text style={styles.lobbySectionTitle}>
                            Waiting Room Queue ({waitingParticipants.length})
                          </Text>
                          {waitingParticipants.map((p, idx) => (
                            <View key={p.id || p.participantId || idx} style={styles.lobbyRow}>
                              <View style={styles.lobbyAvatar}>
                                <Text style={styles.lobbyAvatarText}>
                                  {(p.name || p.display_name || 'G').charAt(0).toUpperCase()}
                                </Text>
                              </View>
                              <View style={styles.lobbyTextCol}>
                                <Text style={styles.lobbyName}>
                                  {p.name || p.display_name || 'Guest'}
                                </Text>
                                <Text style={styles.lobbyWaitingSub}>Waiting to enter call...</Text>
                              </View>
                              {isHost && (
                                <View style={styles.lobbyActionsRow}>
                                  <TouchableOpacity
                                    style={styles.admitBtn}
                                    onPress={() => handleAdmitParticipant(p)}
                                  >
                                    <Check size={13} color="#FFFFFF" />
                                    <Text style={styles.admitBtnText}>Admit</Text>
                                  </TouchableOpacity>
                                  <TouchableOpacity
                                    style={styles.denyBtn}
                                    onPress={() => handleDenyParticipant(p)}
                                  >
                                    <X size={13} color="#EF4444" />
                                  </TouchableOpacity>
                                </View>
                              )}
                            </View>
                          ))}
                        </View>
                      )}

                      {/* Active In-Room Attendees */}
                      <Text style={styles.activeSectionTitle}>
                        Connected Attendees ({remoteParticipants.length + 1})
                      </Text>

                      {/* You */}
                      <View style={styles.attendeeRow}>
                        <View style={[styles.attendeeAvatar, styles.avatarSelf]}>
                          <Text style={styles.attendeeAvatarText}>
                            {(user?.name || user?.username || 'Y').charAt(0).toUpperCase()}
                          </Text>
                        </View>
                        <View style={styles.attendeeTextCol}>
                          <Text style={styles.attendeeName}>
                            {user?.name || user?.username || 'You'} (You)
                          </Text>
                          <Text style={styles.attendeeRole}>{isHost ? 'Host' : 'Participant'}</Text>
                        </View>
                        {isMicMuted ? <MicOff size={15} color="#EF4444" /> : <Mic size={15} color="#10B981" />}
                      </View>

                      {/* Remote Attendees */}
                      {remoteParticipants.map((p, idx) => (
                        <View key={p.socketId || idx} style={styles.attendeeRow}>
                          <View style={styles.attendeeAvatar}>
                            <Text style={styles.attendeeAvatarText}>
                              {(p.name || 'P').charAt(0).toUpperCase()}
                            </Text>
                          </View>
                          <View style={styles.attendeeTextCol}>
                            <Text style={styles.attendeeName}>{p.name || `Peer ${idx + 1}`}</Text>
                            <Text style={styles.attendeeRole}>{p.role || 'Participant'}</Text>
                          </View>
                          <Mic size={15} color="#10B981" />
                        </View>
                      ))}
                    </ScrollView>
                  )}
                </View>
              </View>
            )}
          </View>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  roomContainer: {
    flex: 1,
    backgroundColor: '#090D16',
  },
  phaseFullView: {
    flex: 1,
  },

  /* ─── PRE-JOIN SCREEN STYLES ───────────────────────────────────────────── */
  prejoinHeader: {
    backgroundColor: '#0F172A',
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
    paddingHorizontal: 16,
    paddingBottom: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  prejoinHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  closeBtnCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  prejoinStageWrapper: {
    flex: 1,
    padding: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  prejoinCard: {
    width: '100%',
    aspectRatio: 4 / 3,
    backgroundColor: '#0F172A',
    borderRadius: 24,
    borderWidth: 2,
    borderColor: '#3B82F6',
    overflow: 'hidden',
    position: 'relative',
    shadowColor: '#3B82F6',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 8,
  },
  prejoinVideoContainer: {
    flex: 1,
    backgroundColor: '#050B14',
    justifyContent: 'center',
    alignItems: 'center',
  },
  prejoinAvatarCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  prejoinAvatarLabel: {
    fontSize: 12,
    color: '#94A3B8',
    fontWeight: theme.typography.weights.medium,
  },
  prejoinCamBadge: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    gap: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  prejoinCamBadgeText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.semibold,
    color: '#F8FAFC',
  },
  prejoinMediaToolbar: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 16,
    paddingVertical: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.95)',
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
  },
  prejoinMediaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E293B',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 6,
    borderWidth: 1,
    borderColor: '#334155',
  },
  prejoinMediaBtnMuted: {
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    borderColor: '#EF4444',
  },
  prejoinMediaBtnText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.semibold,
    color: '#FFFFFF',
  },
  prejoinInfoCard: {
    width: '100%',
    backgroundColor: '#0F172A',
    borderRadius: 16,
    padding: 16,
    marginTop: 18,
    borderWidth: 1,
    borderColor: '#1E293B',
    alignItems: 'center',
  },
  prejoinMeetingTitle: {
    fontSize: 16,
    fontWeight: theme.typography.weights.heavy,
    color: '#FFFFFF',
    textAlign: 'center',
    marginBottom: 6,
  },
  prejoinHostRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  prejoinHostText: {
    fontSize: 12,
    color: '#94A3B8',
  },
  textWhite: {
    color: '#FFFFFF',
    fontWeight: theme.typography.weights.bold,
  },
  joinMeetingNowBtn: {
    width: '100%',
    backgroundColor: '#2563EB',
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 6,
  },
  joinMeetingNowBtnText: {
    fontSize: 15,
    fontWeight: theme.typography.weights.heavy,
    color: '#FFFFFF',
  },
  rowCentered: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  prejoinCancelBtn: {
    marginTop: 12,
    paddingVertical: 6,
  },
  prejoinCancelBtnText: {
    fontSize: 13,
    color: '#94A3B8',
    fontWeight: theme.typography.weights.semibold,
  },

  /* ─── WAITING ROOM (LOBBY) STYLES ───────────────────────────────────────── */
  waitingIndicatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    gap: 5,
  },
  waitingIndicatorText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.heavy,
    color: '#F59E0B',
  },
  waitingRoomContainer: {
    flex: 1,
    padding: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  waitingRoomCard: {
    width: '100%',
    backgroundColor: '#0F172A',
    borderRadius: 24,
    padding: 20,
    borderWidth: 2,
    borderColor: 'rgba(245, 158, 11, 0.4)',
    alignItems: 'center',
  },
  waitingShieldIconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  waitingRoomTitle: {
    fontSize: 20,
    fontWeight: theme.typography.weights.heavy,
    color: '#FFFFFF',
    marginBottom: 6,
  },
  waitingRoomMessage: {
    fontSize: 13,
    color: '#CBD5E1',
    textAlign: 'center',
    marginBottom: 16,
    lineHeight: 18,
  },
  waitingSelfieCard: {
    width: 140,
    height: 105,
    borderRadius: 14,
    backgroundColor: '#050B14',
    overflow: 'hidden',
    position: 'relative',
    borderWidth: 1.5,
    borderColor: '#334155',
    marginBottom: 14,
  },
  waitingSelfiePlaceholder: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  waitingSelfieInitials: {
    fontSize: 28,
    fontWeight: theme.typography.weights.heavy,
    color: '#64748B',
  },
  waitingSelfieBadge: {
    position: 'absolute',
    bottom: 4,
    alignSelf: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  waitingSelfieBadgeText: {
    fontSize: 8.5,
    fontWeight: theme.typography.weights.bold,
    color: '#94A3B8',
  },
  waitingTogglesRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  waitingToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E293B',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    gap: 6,
    borderWidth: 1,
    borderColor: '#334155',
  },
  waitingToggleBtnActive: {
    borderColor: '#EF4444',
  },
  waitingToggleText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.medium,
    color: '#E2E8F0',
  },
  waitingPulseBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(245, 158, 11, 0.1)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.25)',
  },
  waitingPulseBannerText: {
    fontSize: 11,
    color: '#F59E0B',
    fontWeight: theme.typography.weights.semibold,
  },
  leaveLobbyBtn: {
    marginTop: 20,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    borderWidth: 1,
    borderColor: '#EF4444',
  },
  leaveLobbyBtnText: {
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
    color: '#EF4444',
  },

  /* ─── HOST FLOATING LOBBY BANNER ────────────────────────────────────────── */
  hostLobbyBanner: {
    marginHorizontal: 14,
    marginTop: 8,
    backgroundColor: '#0F172A',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#F59E0B',
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    shadowColor: '#F59E0B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 6,
    zIndex: 20,
  },
  hostLobbyBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  lobbyAlertIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(245, 158, 11, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  hostLobbyBannerTitle: {
    fontSize: 12,
    fontWeight: theme.typography.weights.heavy,
    color: '#FFFFFF',
  },
  hostLobbyBannerSub: {
    fontSize: 10,
    color: '#F59E0B',
    fontWeight: theme.typography.weights.semibold,
  },
  hostLobbyBannerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  hostLobbyAdmitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#10B981',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    gap: 4,
  },
  hostLobbyAdmitText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },
  hostLobbyDenyBtn: {
    padding: 6,
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    borderRadius: 8,
  },

  /* ─── LIVE ROOM TOP HEADER ──────────────────────────────────────────────── */
  topHeader: {
    backgroundColor: '#0F172A',
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 10,
  },
  headerTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerTopLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  liveIndicatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    gap: 5,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#EF4444',
  },
  liveText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.heavy,
    color: '#EF4444',
  },
  timerText: {
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    color: '#E2E8F0',
    fontWeight: theme.typography.weights.semibold,
  },
  roomCodeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  roomCodeChipText: {
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    color: '#CBD5E1',
  },
  viewModeSwitcher: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 3,
  },
  modeTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    borderRadius: 9,
    gap: 6,
  },
  modeTabActive: {
    backgroundColor: '#2563EB',
  },
  modeTabText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.semibold,
    color: '#94A3B8',
  },
  modeTabTextActive: {
    color: '#FFFFFF',
    fontWeight: theme.typography.weights.bold,
  },
  leaveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DC2626',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    gap: 4,
  },
  leaveBtnText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },

  /* ─── STAGE AREA & TEAMS DUAL CALL ──────────────────────────────────────── */
  stageArea: {
    flex: 1,
  },
  conferenceContainer: {
    flex: 1,
    padding: 14,
    gap: 12,
  },
  mainStageCard: {
    flex: 1,
    backgroundColor: '#1E293B',
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: '#3B82F6',
    position: 'relative',
  },
  stageVideoPlaceholder: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#0A1128',
    position: 'relative',
    overflow: 'hidden',
  },
  rtcVideoWrapper: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#000000',
    overflow: 'hidden',
    zIndex: 1,
  },
  rtcLiveVideo: {
    width: '100%',
    height: '100%',
  },

  /* ─── TEAMS FLOATING PICTURE-IN-PICTURE (PiP) ───────────────────────────── */
  floatingPiPContainer: {
    position: 'absolute',
    bottom: 14,
    right: 14,
    width: 105,
    height: 145,
    backgroundColor: '#0F172A',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: '#38BDF8',
    zIndex: 25,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.5,
    shadowRadius: 8,
    elevation: 8,
  },
  pipRtcWrapper: {
    width: '100%',
    height: '100%',
  },
  pipRtcVideo: {
    width: '100%',
    height: '100%',
  },
  pipAvatarFallback: {
    width: '100%',
    height: '100%',
    backgroundColor: '#1E293B',
    justifyContent: 'center',
    alignItems: 'center',
  },
  pipAvatarText: {
    fontSize: 24,
    fontWeight: theme.typography.weights.heavy,
    color: '#FFFFFF',
  },
  pipOverlayBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    right: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderRadius: 6,
    paddingHorizontal: 4,
    paddingVertical: 2,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  pipOverlayText: {
    fontSize: 9,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
    maxWidth: 70,
  },

  /* ─── ALONE IN ROOM BANNER ──────────────────────────────────────────────── */
  aloneWaitingBanner: {
    position: 'absolute',
    bottom: 24,
    left: 16,
    right: 16,
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    borderRadius: 16,
    padding: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.3)',
    zIndex: 10,
  },
  aloneWaitingTitle: {
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
    marginBottom: 4,
  },
  aloneWaitingSub: {
    fontSize: 11,
    color: '#94A3B8',
    textAlign: 'center',
    marginBottom: 10,
  },
  aloneShareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(56, 189, 248, 0.15)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    gap: 6,
    borderWidth: 1,
    borderColor: '#38BDF8',
  },
  aloneShareBtnText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.bold,
    color: '#38BDF8',
  },

  /* ─── PARTICIPANT TILES / STRIP ─────────────────────────────────────────── */
  participantGrid: {
    flexDirection: 'row',
    gap: 10,
    height: 96,
  },
  participantTile: {
    flex: 1,
    backgroundColor: '#1E293B',
    borderRadius: 14,
    padding: 8,
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#334155',
  },
  participantTileSelected: {
    borderColor: '#38BDF8',
    backgroundColor: 'rgba(56, 189, 248, 0.1)',
  },
  tileAvatarWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#475569',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 2,
  },
  tileAvatarText: {
    fontSize: 15,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },
  tileFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    paddingHorizontal: 4,
  },
  tileName: {
    fontSize: 9.5,
    color: '#CBD5E1',
    fontWeight: theme.typography.weights.semibold,
    maxWidth: 60,
  },

  /* ─── STAGE OVERLAYS ────────────────────────────────────────────────────── */
  stageTopBar: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    zIndex: 5,
  },
  camStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    gap: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  statusDotGreen: {
    backgroundColor: '#10B981',
  },
  statusDotRed: {
    backgroundColor: '#EF4444',
  },
  camStatusText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.semibold,
    color: '#F8FAFC',
  },
  stageCenterPresence: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  stageAvatarLarge: {
    width: 86,
    height: 86,
    borderRadius: 43,
    backgroundColor: '#1E293B',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#3B82F6',
  },
  stageAvatarLargeText: {
    fontSize: 34,
    fontWeight: theme.typography.weights.heavy,
    color: '#FFFFFF',
  },
  stageCenterLabel: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: theme.typography.weights.medium,
  },
  stageNameBadge: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    gap: 6,
    zIndex: 10,
  },
  stageNameText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },
  handBadge: {
    backgroundColor: '#FEF08A',
    borderRadius: 4,
    padding: 2,
  },

  /* ─── WHITEBOARD TAB STYLES ─────────────────────────────────────────────── */
  whiteboardSplitToggle: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    marginLeft: 4,
    borderWidth: 1,
    borderColor: '#334155',
  },
  whiteboardSplitToggleText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#38BDF8',
  },
  whiteboardEmbed: {
    flex: 1,
  },
  whiteboardCanvasFull: {
    flex: 1,
  },
  whiteboardVideoStrip: {
    height: 82,
    backgroundColor: '#0B132B',
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
    paddingVertical: 6,
  },
  whiteboardVideoScroll: {
    paddingHorizontal: 12,
  },
  miniVideoTile: {
    width: 86,
    height: 68,
    backgroundColor: '#1E293B',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#334155',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
    marginRight: 8,
    overflow: 'hidden',
    position: 'relative',
  },
  miniRtcVideoWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#000000',
    borderRadius: 10,
    overflow: 'hidden',
  },
  miniRtcVideo: {
    width: '100%',
    height: '100%',
  },
  miniAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#3B82F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniAvatarText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },
  miniVideoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  miniVideoName: {
    fontSize: 9,
    color: '#E2E8F0',
    fontWeight: theme.typography.weights.semibold,
    maxWidth: 48,
  },

  /* ─── BOTTOM CONTROLS DOCK ──────────────────────────────────────────────── */
  bottomDock: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    backgroundColor: '#0F172A',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
  },
  dockBtn: {
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
  },
  dockBtnMuted: {
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
  },
  dockBtnActive: {
    backgroundColor: 'rgba(37, 99, 235, 0.25)',
  },
  dockBtnWhiteboardActive: {
    backgroundColor: '#D97706',
  },
  dockBtnLabel: {
    fontSize: 10,
    fontWeight: theme.typography.weights.medium,
    color: '#94A3B8',
  },
  dockBtnLabelAmber: {
    color: '#FFFFFF',
    fontWeight: theme.typography.weights.bold,
  },
  badgeCount: {
    position: 'absolute',
    top: 0,
    right: 4,
    backgroundColor: '#EF4444',
    borderRadius: 8,
    width: 16,
    height: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  badgeCountAmber: {
    backgroundColor: '#F59E0B',
  },
  badgeCountText: {
    fontSize: 9,
    fontWeight: theme.typography.weights.heavy,
    color: '#FFFFFF',
  },

  /* ─── DRAWERS / BOTTOM SHEETS ───────────────────────────────────────────── */
  drawerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 64,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
    zIndex: 30,
  },
  drawerSheet: {
    backgroundColor: '#0F172A',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '75%',
    height: '65%',
    borderWidth: 1,
    borderColor: '#1E293B',
  },
  drawerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
  },
  drawerHeaderTitle: {
    fontSize: 15,
    fontWeight: theme.typography.weights.bold,
    color: '#F8FAFC',
  },
  drawerCloseBtn: {
    padding: 4,
  },
  chatDrawerBody: {
    flex: 1,
  },
  chatScroll: {
    flex: 1,
  },
  chatContent: {
    padding: 14,
    gap: 10,
  },
  chatBubble: {
    maxWidth: '85%',
    padding: 10,
    borderRadius: 14,
  },
  chatBubbleMe: {
    alignSelf: 'flex-end',
    backgroundColor: '#2563EB',
  },
  chatBubbleOther: {
    alignSelf: 'flex-start',
    backgroundColor: '#1E293B',
  },
  chatBubbleMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 4,
  },
  chatSenderName: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#E2E8F0',
  },
  chatTimestamp: {
    fontSize: 9,
    color: '#CBD5E1',
  },
  chatMessageText: {
    fontSize: 13,
    color: '#FFFFFF',
    lineHeight: 18,
  },
  chatInputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
    gap: 8,
    backgroundColor: '#0B1120',
  },
  chatInput: {
    flex: 1,
    backgroundColor: '#1E293B',
    color: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
  },
  chatSendBtn: {
    backgroundColor: '#2563EB',
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  notesDrawerBody: {
    flex: 1,
  },
  notesScroll: {
    flex: 1,
    padding: 16,
  },
  notesInputLabel: {
    fontSize: 11,
    fontWeight: theme.typography.weights.bold,
    color: '#94A3B8',
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  notesTextArea: {
    backgroundColor: '#1E293B',
    color: '#FFFFFF',
    borderRadius: 12,
    padding: 12,
    fontSize: 13,
    height: 120,
    textAlignVertical: 'top',
    borderWidth: 1,
    borderColor: '#334155',
  },
  notesFooter: {
    padding: 14,
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
  },
  saveNotesBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2563EB',
    paddingVertical: 11,
    borderRadius: 12,
    gap: 6,
  },
  saveNotesBtnText: {
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },
  btnDisabled: {
    opacity: 0.6,
  },
  participantsScroll: {
    flex: 1,
    padding: 16,
  },
  lobbySection: {
    backgroundColor: 'rgba(245, 158, 11, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.3)',
    borderRadius: 14,
    padding: 12,
    marginBottom: 16,
  },
  lobbySectionTitle: {
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
    color: '#F59E0B',
    marginBottom: 8,
  },
  lobbyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    gap: 10,
  },
  lobbyAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F59E0B',
    justifyContent: 'center',
    alignItems: 'center',
  },
  lobbyAvatarText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },
  lobbyTextCol: {
    flex: 1,
  },
  lobbyName: {
    fontSize: 13,
    fontWeight: theme.typography.weights.semibold,
    color: '#FFFFFF',
  },
  lobbyWaitingSub: {
    fontSize: 10,
    color: '#94A3B8',
  },
  lobbyActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  admitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#10B981',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    gap: 2,
  },
  admitBtnText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },
  denyBtn: {
    padding: 4,
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    borderRadius: 8,
  },
  activeSectionTitle: {
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
    color: '#94A3B8',
    marginBottom: 10,
  },
  attendeeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
  },
  attendeeAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#334155',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarSelf: {
    backgroundColor: '#2563EB',
  },
  attendeeAvatarText: {
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },
  attendeeTextCol: {
    flex: 1,
  },
  attendeeName: {
    fontSize: 13,
    fontWeight: theme.typography.weights.semibold,
    color: '#F8FAFC',
  },
  attendeeRole: {
    fontSize: 10,
    color: '#94A3B8',
  },
});
