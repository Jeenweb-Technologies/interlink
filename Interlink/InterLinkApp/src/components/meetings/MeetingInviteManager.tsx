import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  Vibration,
  Animated,
  AppState,
  Platform,
} from 'react-native';
import { NavigationContainerRefWithCurrent } from '@react-navigation/native';
import { Socket } from 'socket.io-client';
import { Video, PhoneOff, Volume2, VolumeX, X } from 'lucide-react-native';
import { useAuthStore } from '../../store/authStore';
import { usePermissionStore } from '../../store/permissionStore';
import { useNotificationStore } from '../../store/notificationStore';
import { respondMeetingInvite } from '../../api/meetingApi';
import { createChatSocket } from '../../utils/chatSocket';
import { RootStackParamList } from '../../navigation/types';

export interface IncomingMeetingInvite {
  meetingId?: number;
  roomCode: string;
  title?: string;
  meetingType?: string;
  inviterId?: number;
  inviterName?: string;
  inviterEmail?: string | null;
  projectId?: number | null;
  isInstant?: boolean;
  createdAt?: string;
  receivedAt: number;
}

interface MeetingInviteManagerProps {
  navigationRef: NavigationContainerRefWithCurrent<RootStackParamList>;
}

const RING_DURATION_MS = 36000;
const VIBRATE_PATTERN = [0, 550, 350, 550, 1200];

export const MeetingInviteManager: React.FC<MeetingInviteManagerProps> = ({ navigationRef }) => {
  const { isAuthenticated, user, activeCompanyId, tenantOrigin } = useAuthStore();
  const { hasPermission, isAdmin: isPermAdmin } = usePermissionStore();
  const canMeetings =
    isAuthenticated &&
    Boolean(user?.id) &&
    (isPermAdmin ||
      user?.role === 'admin' ||
      user?.role === 'super admin' ||
      user?.role === 'super_admin' ||
      hasPermission('meetings', 'read'));

  const [invites, setInvites] = useState<IncomingMeetingInvite[]>([]);
  const [ringMuted, setRingMuted] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const ringTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const iosVibrateIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pulseAnim = useRef(new Animated.Value(0.6)).current;

  const stopRinging = useCallback(() => {
    try {
      Vibration.cancel();
    } catch {}
    if (ringTimeoutRef.current) {
      clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
    if (iosVibrateIntervalRef.current) {
      clearInterval(iosVibrateIntervalRef.current);
      iosVibrateIntervalRef.current = null;
    }
  }, []);

  const startRinging = useCallback(() => {
    stopRinging();
    if (ringMuted) return;

    try {
      if (Platform.OS === 'android') {
        Vibration.vibrate(VIBRATE_PATTERN, true);
      } else {
        Vibration.vibrate();
        iosVibrateIntervalRef.current = setInterval(() => {
          Vibration.vibrate();
        }, 2500);
      }
    } catch {}

    ringTimeoutRef.current = setTimeout(() => {
      stopRinging();
    }, RING_DURATION_MS);
  }, [ringMuted, stopRinging]);

  useEffect(() => {
    if (invites.length === 0 || ringMuted) {
      stopRinging();
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 0.45, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [invites.length, ringMuted, stopRinging, pulseAnim]);

  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      setInvites([]);
      stopRinging();
      useNotificationStore.getState().reset();
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      return;
    }

    let isMounted = true;
    let activeSocket: Socket | null = null;

    // Load initial notifications right after auth
    useNotificationStore.getState().fetchNotifications(25, { silent: true });

    const connectRealtime = async () => {
      try {
        const socket = await createChatSocket();
        if (!isMounted) {
          socket.disconnect();
          return;
        }
        activeSocket = socket;
        socketRef.current = socket;

        socket.on('notification_created', (notif: any) => {
          if (!notif) return;
          useNotificationStore.getState().prependNotification(notif);
          useNotificationStore.getState().fetchNotifications(25, { silent: true });
        });

        socket.on('meeting_invite_ring', (data: any) => {
          if (!data || !data.roomCode || !canMeetings) return;

          setRingMuted(false);
          setInvites((prev) => {
            const filtered = prev.filter((item) => item.roomCode !== data.roomCode);
            return [
              {
                ...data,
                receivedAt: Date.now(),
              },
              ...filtered,
            ];
          });

          startRinging();
          useNotificationStore.getState().fetchNotifications(25, { silent: true });
        });

        socket.on('meeting_invite_cancelled', ({ roomCode }: any) => {
          if (!roomCode) return;
          setInvites((prev) => prev.filter((inv) => inv.roomCode !== roomCode));
        });

        socket.on('meeting_ended', ({ roomCode }: any) => {
          if (!roomCode) return;
          setInvites((prev) => prev.filter((inv) => inv.roomCode !== roomCode));
        });
      } catch (err) {
        console.warn('Realtime notification/ring socket error:', err);
      }
    };

    connectRealtime();

    const appSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        useNotificationStore.getState().fetchNotifications(25, { silent: true });
        if (socketRef.current && !socketRef.current.connected) {
          socketRef.current.connect();
        }
      }
    });

    return () => {
      isMounted = false;
      appSub.remove();
      stopRinging();
      if (activeSocket) {
        activeSocket.disconnect();
      }
      if (socketRef.current === activeSocket) {
        socketRef.current = null;
      }
    };
  }, [isAuthenticated, user?.id, activeCompanyId, tenantOrigin, canMeetings, startRinging, stopRinging]);

  const handleAcceptJoin = async (invite: IncomingMeetingInvite) => {
    stopRinging();
    setInvites((prev) => prev.filter((i) => i.roomCode !== invite.roomCode));
    try {
      await respondMeetingInvite(invite.roomCode, 'accepted');
    } catch {}

    if (navigationRef.isReady()) {
      navigationRef.navigate('MeetingsScreen', { joinRoomCode: invite.roomCode });
    }
  };

  const handleDecline = async (invite: IncomingMeetingInvite) => {
    stopRinging();
    setInvites((prev) => prev.filter((i) => i.roomCode !== invite.roomCode));
    try {
      await respondMeetingInvite(invite.roomCode, 'declined');
    } catch {}
  };

  const handleDismiss = (roomCode: string) => {
    stopRinging();
    setInvites((prev) => prev.filter((i) => i.roomCode !== roomCode));
  };

  const activeInvite = invites[0];
  if (!activeInvite) return null;

  const inviterInitial = (activeInvite.inviterName || 'U').charAt(0).toUpperCase();

  return (
    <Modal
      visible={Boolean(activeInvite)}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={() => handleDismiss(activeInvite.roomCode)}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Animated.View style={[styles.topAccentBar, { opacity: pulseAnim }]} />

          <View style={styles.cardBody}>
            <View style={styles.headerRow}>
              <View style={styles.badgeRow}>
                <Animated.View style={[styles.liveDot, { opacity: pulseAnim }]} />
                <Text style={styles.eyebrow}>INCOMING MEETING INVITE</Text>
              </View>

              <View style={styles.headerControls}>
                <TouchableOpacity
                  style={styles.iconBtn}
                  onPress={() => {
                    const nextMuted = !ringMuted;
                    setRingMuted(nextMuted);
                    if (nextMuted) stopRinging();
                  }}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  {ringMuted ? (
                    <VolumeX size={15} color="#94A3B8" />
                  ) : (
                    <Volume2 size={15} color="#34D399" />
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.iconBtn}
                  onPress={() => handleDismiss(activeInvite.roomCode)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <X size={16} color="#94A3B8" />
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.callerRow}>
              <View style={styles.avatarWrap}>
                <View style={styles.avatarCircle}>
                  <Text style={styles.avatarText}>{inviterInitial}</Text>
                </View>
                <View style={styles.videoBadge}>
                  <Video size={10} color="#FFFFFF" />
                </View>
              </View>

              <View style={styles.callerInfo}>
                <Text style={styles.meetingTitle} numberOfLines={2}>
                  {activeInvite.title || 'Instant Meeting'}
                </Text>
                <Text style={styles.inviterText} numberOfLines={1}>
                  <Text style={styles.inviterName}>{activeInvite.inviterName || 'Colleague'}</Text>{' '}
                  is calling you to join
                </Text>
                <View style={styles.roomPill}>
                  <Text style={styles.roomPillText}>{activeInvite.roomCode}</Text>
                </View>
              </View>
            </View>

            <View style={styles.actionsRow}>
              <TouchableOpacity
                style={styles.declineBtn}
                onPress={() => handleDecline(activeInvite)}
                activeOpacity={0.85}
              >
                <PhoneOff size={15} color="#FCA5A5" />
                <Text style={styles.declineBtnText}>Decline</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.acceptBtn}
                onPress={() => handleAcceptJoin(activeInvite)}
                activeOpacity={0.85}
              >
                <Video size={15} color="#FFFFFF" />
                <Text style={styles.acceptBtnText}>Accept & Join</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.62)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#0F172A',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(99, 102, 241, 0.45)',
    overflow: 'hidden',
    elevation: 16,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.45,
    shadowRadius: 18,
  },
  topAccentBar: {
    height: 4,
    width: '100%',
    backgroundColor: '#10B981',
  },
  cardBody: {
    padding: 18,
    gap: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  liveDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: '#10B981',
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    color: '#A5B4FC',
  },
  headerControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  callerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarWrap: {
    position: 'relative',
  },
  avatarCircle: {
    width: 52,
    height: 52,
    borderRadius: 18,
    backgroundColor: '#2563EB',
    borderWidth: 2,
    borderColor: '#34D399',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 20,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  videoBadge: {
    position: 'absolute',
    bottom: -3,
    right: -3,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#10B981',
    borderWidth: 2,
    borderColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  callerInfo: {
    flex: 1,
    gap: 3,
  },
  meetingTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  inviterText: {
    fontSize: 12,
    color: '#CBD5E1',
  },
  inviterName: {
    fontWeight: '700',
    color: '#A5B4FC',
  },
  roomPill: {
    alignSelf: 'flex-start',
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  roomPillText: {
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    color: '#E2E8F0',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 4,
  },
  declineBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(225, 29, 72, 0.22)',
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.45)',
  },
  declineBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FCA5A5',
  },
  acceptBtn: {
    flex: 1.3,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#10B981',
  },
  acceptBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
