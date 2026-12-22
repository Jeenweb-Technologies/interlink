import { PermissionsAndroid, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getMessaging,
  getToken,
  onTokenRefresh,
  requestPermission,
  AuthorizationStatus,
  RemoteMessage,
} from '@react-native-firebase/messaging';
import {
  registerDevicePushTokenApi,
  unregisterDevicePushTokenApi,
} from '../api/notificationApi';
import { getDeviceId } from './device';
import { useChatStore } from '../store/chatStore';
import { useNotificationStore } from '../store/notificationStore';

const FCM_TOKEN_STORAGE_KEY = '@interlink_fcm_token';

/**
 * Request OS notification permissions (Android 13+ POST_NOTIFICATIONS + iOS APNs).
 */
export const requestPushNotificationPermission = async (): Promise<boolean> => {
  try {
    if (Platform.OS === 'android') {
      if (Number(Platform.Version) >= 33) {
        const alreadyGranted = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
        );
        if (!alreadyGranted) {
          const result = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
            {
              title: 'Notification Permission',
              message:
                'Allow InterLink to notify you when colleagues send chat messages or updates.',
              buttonPositive: 'Allow',
              buttonNegative: 'Not Now',
            }
          );
          if (result !== PermissionsAndroid.RESULTS.GRANTED) {
            return false;
          }
        }
      }
      return true;
    }

    const authStatus = await requestPermission(getMessaging());
    return (
      authStatus === AuthorizationStatus.AUTHORIZED ||
      authStatus === AuthorizationStatus.PROVISIONAL
    );
  } catch {
    return false;
  }
};

/**
 * Obtain the device's FCM token and register it with the active tenant backend.
 * Retries transiently if Google Play Services / network isn't ready yet.
 */
export const registerDevicePushToken = async (maxAttempts = 3): Promise<string | null> => {
  const granted = await requestPushNotificationPermission();
  if (!granted) return null;

  const messaging = getMessaging();
  const deviceId = await getDeviceId();

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const fcmToken = await getToken(messaging);
      if (!fcmToken) {
        return null;
      }

      await AsyncStorage.setItem(FCM_TOKEN_STORAGE_KEY, fcmToken);
      const res = await registerDevicePushTokenApi({
        fcmToken,
        deviceId,
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
      });

      if (res?.success === false) {
        console.warn('[PushNotifications] Backend token sync rejected:', res?.message);
      }

      return fcmToken;
    } catch (err) {
      if (attempt < maxAttempts) {
        await new Promise<void>((resolve) => setTimeout(() => resolve(), attempt * 3000));
        continue;
      }
      console.warn('[PushNotifications] Token registration failed:', err);
      return null;
    }
  }

  return null;
};

/**
 * Unregister the stored/current FCM token from the backend on logout or workspace switch.
 */
export const unregisterDevicePushToken = async (): Promise<void> => {
  try {
    const deviceId = await getDeviceId().catch(() => null);
    let fcmToken = await AsyncStorage.getItem(FCM_TOKEN_STORAGE_KEY);
    if (!fcmToken) {
      fcmToken = await getToken(getMessaging()).catch(() => null);
    }

    if (fcmToken || deviceId) {
      await unregisterDevicePushTokenApi({
        fcmToken,
        deviceId,
      }).catch(() => {});
    }
    await AsyncStorage.removeItem(FCM_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore cleanup errors during sign-out
  }
};

/**
 * Subscribe to FCM token rotations and re-sync with the backend.
 */
export const subscribePushTokenRefresh = (): (() => void) => {
  const messaging = getMessaging();
  return onTokenRefresh(messaging, async (newToken) => {
    try {
      if (!newToken) return;
      const deviceId = await getDeviceId();
      await AsyncStorage.setItem(FCM_TOKEN_STORAGE_KEY, newToken);
      await registerDevicePushTokenApi({
        fcmToken: newToken,
        deviceId,
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
      });
    } catch {
      // Quiet fallback
    }
  });
};

/**
 * Queue navigation targets from an incoming/tapped FCM RemoteMessage.
 */
export const queuePushNotificationTarget = (
  remoteMessage?: RemoteMessage | null
): void => {
  const data = (remoteMessage?.data || {}) as Record<string, string | undefined>;
  const type = String(data.type || '').trim();
  const convId = data.conversationId ? Number(data.conversationId) : null;
  const notifId = data.notificationId ? Number(data.notificationId) : null;

  if (notifId && !Number.isNaN(notifId)) {
    useNotificationStore.getState().markRead(notifId).catch(() => {});
  }

  if (type === 'chat_message' && convId && !Number.isNaN(convId)) {
    useChatStore.getState().setPendingNotificationConvId(convId);
    return;
  }

  if (data.deepLink) {
    useChatStore.getState().setPendingDeepLink(String(data.deepLink));
  }
};

/**
 * Navigate using a backend notification deep_link string.
 */
export const navigateToNotificationDeepLink = (
  rawLink: string,
  navigation: { navigate: (screen: any, params?: any) => void }
): boolean => {
  const link = String(rawLink || '').toLowerCase();
  if (!link) return false;

  if (link.includes('/projects/')) {
    const idMatch = link.match(/\/projects\/(\d+)/);
    if (idMatch?.[1]) {
      navigation.navigate('ProjectDetailScreen', { projectId: Number(idMatch[1]) });
      return true;
    }
    navigation.navigate('ProjectsScreen');
    return true;
  }
  if (link.includes('/projects')) {
    navigation.navigate('ProjectsScreen');
    return true;
  }
  if (link.includes('/tasks')) {
    navigation.navigate('TasksScreen');
    return true;
  }
  if (link.includes('/calendar')) {
    navigation.navigate('CalendarScreen');
    return true;
  }
  if (link.includes('/reminders')) {
    navigation.navigate('ReminderCenterScreen');
    return true;
  }
  if (link.includes('/meetings')) {
    const joinMatch = rawLink.match(/\/meetings\/(?:join|room)\/([a-z0-9_-]+)/i);
    if (joinMatch?.[1]) {
      navigation.navigate('MeetingsScreen', { joinRoomCode: joinMatch[1] });
      return true;
    }
    navigation.navigate('MeetingsScreen');
    return true;
  }
  if (link.includes('/announcements')) {
    navigation.navigate('AnnouncementsScreen');
    return true;
  }
  if (link.includes('/polls')) {
    navigation.navigate('PollsSurveysScreen');
    return true;
  }
  if (link.includes('/expenses')) {
    navigation.navigate('ExpensesScreen');
    return true;
  }
  if (link.includes('/approvals')) {
    navigation.navigate('ApprovalsScreen');
    return true;
  }
  if (link.includes('/notes')) {
    navigation.navigate('NotesScratchpadScreen');
    return true;
  }
  if (link.includes('/documents')) {
    navigation.navigate('DocumentCenterScreen');
    return true;
  }
  if (link.includes('/knowledge')) {
    navigation.navigate('KnowledgeBaseScreen');
    return true;
  }
  if (link.includes('/performance')) {
    navigation.navigate('PerformanceScreen');
    return true;
  }
  if (link.includes('/chat')) {
    navigation.navigate('ChatTab');
    return true;
  }

  return false;
};
