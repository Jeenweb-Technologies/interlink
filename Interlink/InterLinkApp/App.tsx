import React, { useEffect, useState, useCallback } from 'react';
import {
  AppState,
  Linking,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Bell, CheckCircle2, MessageSquare, X } from 'lucide-react-native';
import {
  getMessaging,
  onMessage,
  onNotificationOpenedApp,
  getInitialNotification,
  RemoteMessage,
} from '@react-native-firebase/messaging';
import { RootNavigator } from './src/navigation/RootNavigator';
import { useAuthStore } from './src/store/authStore';
import { useChatStore } from './src/store/chatStore';
import { useNotificationStore } from './src/store/notificationStore';
import { RootStackParamList } from './src/navigation/types';
import { MeetingInviteManager } from './src/components/meetings/MeetingInviteManager';
import { ROOT_DOMAIN } from './src/api/apiClient';
import {
  registerDevicePushToken,
  subscribePushTokenRefresh,
  queuePushNotificationTarget,
} from './src/utils/pushNotifications';

interface ForegroundPushBanner {
  title: string;
  body: string;
  remoteMessage: RemoteMessage;
}

export const rootNavigationRef = createNavigationContainerRef<RootStackParamList>();

const extractWorkspaceSlugFromUrl = (url?: string | null): string | null => {
  if (!url) return null;
  const escapedDomain = ROOT_DOMAIN.replace(/\./g, '\\.');
  const match = url.match(new RegExp(`^https?:\\/\\/([a-z0-9-]+)\\.${escapedDomain}(?:[/:?#]|$)`, 'i'));
  const slug = match?.[1]?.toLowerCase() || '';
  if (!slug || slug === 'www' || slug === 'api') return null;
  return slug;
};

function App(): React.JSX.Element {
  const initializeAuth = useAuthStore((state) => state.initializeAuth);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const userId = useAuthStore((state) => state.user?.id);
  const activeCompanyId = useAuthStore((state) => state.activeCompanyId);
  const tenantOrigin = useAuthStore((state) => state.tenantOrigin);
  const loginSuccessMessage = useAuthStore((state) => state.loginSuccessMessage);
  const clearLoginSuccessMessage = useAuthStore((state) => state.clearLoginSuccessMessage);
  const [foregroundBanner, setForegroundBanner] = useState<ForegroundPushBanner | null>(null);

  useEffect(() => {
    if (!loginSuccessMessage) return;
    const timer = setTimeout(() => {
      clearLoginSuccessMessage();
    }, 2500);
    return () => clearTimeout(timer);
  }, [loginSuccessMessage, clearLoginSuccessMessage]);

  useEffect(() => {
    if (!foregroundBanner) return;
    const timer = setTimeout(() => {
      setForegroundBanner(null);
    }, 4500);
    return () => clearTimeout(timer);
  }, [foregroundBanner]);

  const handleOpenPushMessage = useCallback((remoteMessage: RemoteMessage) => {
    setForegroundBanner(null);
    queuePushNotificationTarget(remoteMessage);
  }, []);

  // Register device FCM token whenever user signs in, switches company/workspace, or app returns active
  useEffect(() => {
    if (!isAuthenticated || !userId) return;
    registerDevicePushToken().catch(() => {});
    const unsubscribeRefresh = subscribePushTokenRefresh();
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        registerDevicePushToken(1).catch(() => {});
      }
    });
    return () => {
      unsubscribeRefresh();
      appStateSub.remove();
    };
  }, [isAuthenticated, userId, activeCompanyId, tenantOrigin]);

  // Listen for FCM foreground messages, background tap opens, and cold-start notification launches
  useEffect(() => {
    const messaging = getMessaging();

    const unsubscribeForeground = onMessage(messaging, (remoteMessage) => {
      const data = (remoteMessage.data || {}) as Record<string, string | undefined>;
      const type = String(data.type || '');
      const convId = data.conversationId ? Number(data.conversationId) : null;

      if (type === 'chat_message') {
        useChatStore.getState().refreshUnreadCount();
        const activeConvId = useChatStore.getState().activeConversationId;
        if (convId && activeConvId != null && Number(activeConvId) === convId) {
          return;
        }
      } else {
        useNotificationStore.getState().fetchNotifications(25, { silent: true });
      }

      const title = remoteMessage.notification?.title || data.title || 'New Notification';
      const body = remoteMessage.notification?.body || data.body || '';
      if (title || body) {
        setForegroundBanner({ title, body, remoteMessage });
      }
    });

    const unsubscribeOpened = onNotificationOpenedApp(messaging, (remoteMessage) => {
      if (remoteMessage) {
        handleOpenPushMessage(remoteMessage);
      }
    });

    getInitialNotification(messaging)
      .then((initialMessage) => {
        if (initialMessage) {
          handleOpenPushMessage(initialMessage);
        }
      })
      .catch(() => {});

    return () => {
      unsubscribeForeground();
      unsubscribeOpened();
    };
  }, [handleOpenPushMessage]);

  useEffect(() => {
    let active = true;

    const handleIncomingUrl = (incomingUrl?: string | null) => {
      const slug = extractWorkspaceSlugFromUrl(incomingUrl);
      if (!slug) return;
      const { isAuthenticated, tenantSlug, selectWorkspace } = useAuthStore.getState();
      if (!isAuthenticated && tenantSlug !== slug) {
        selectWorkspace(slug)
          .then((res) => {
            if (res.success && rootNavigationRef.isReady()) {
              rootNavigationRef.navigate('Auth', { screen: 'WorkspaceLogin' });
            }
          })
          .catch(() => {});
      }
    };

    initializeAuth().then(() => {
      if (!active) return;
      Linking.getInitialURL()
        .then((initialUrl) => {
          if (active && initialUrl) handleIncomingUrl(initialUrl);
        })
        .catch(() => {});
    });

    const urlSub = Linking.addEventListener('url', ({ url }) => {
      handleIncomingUrl(url);
    });

    return () => {
      active = false;
      urlSub.remove();
    };
  }, [initializeAuth]);

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar barStyle="light-content" />
        <NavigationContainer ref={rootNavigationRef}>
          <RootNavigator />
          <MeetingInviteManager navigationRef={rootNavigationRef} />
        </NavigationContainer>
        {foregroundBanner && isAuthenticated && (
          <View style={styles.toastOverlay}>
            <TouchableOpacity
              style={styles.pushBannerCard}
              activeOpacity={0.9}
              onPress={() => handleOpenPushMessage(foregroundBanner.remoteMessage)}
            >
              <View style={styles.pushBannerIcon}>
                {foregroundBanner.remoteMessage?.data?.type === 'chat_message' ? (
                  <MessageSquare size={18} color="#2563EB" />
                ) : (
                  <Bell size={18} color="#2563EB" />
                )}
              </View>
              <View style={styles.pushBannerTextCol}>
                <Text style={styles.pushBannerTitle} numberOfLines={1}>
                  {foregroundBanner.title}
                </Text>
                {Boolean(foregroundBanner.body) && (
                  <Text style={styles.pushBannerBody} numberOfLines={2}>
                    {foregroundBanner.body}
                  </Text>
                )}
              </View>
              <TouchableOpacity
                onPress={() => setForegroundBanner(null)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <X size={16} color="#64748B" />
              </TouchableOpacity>
            </TouchableOpacity>
          </View>
        )}
        {loginSuccessMessage && (
          <View pointerEvents="none" style={styles.toastOverlay}>
            <View style={styles.successToastCard}>
              <CheckCircle2 size={18} color="#16A34A" />
              <Text style={styles.successToastText}>{loginSuccessMessage}</Text>
            </View>
          </View>
        )}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  toastOverlay: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 56 : (StatusBar.currentHeight || 28) + 14,
    left: 20,
    right: 20,
    alignItems: 'center',
    zIndex: 9999,
  },
  successToastCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#86EFAC',
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 14,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.12,
        shadowRadius: 8,
      },
      android: {
        elevation: 6,
      },
    }),
  },
  successToastText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#166534',
  },
  pushBannerCard: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 16,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.14,
        shadowRadius: 10,
      },
      android: {
        elevation: 8,
      },
    }),
  },
  pushBannerIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pushBannerTextCol: {
    flex: 1,
    minWidth: 0,
  },
  pushBannerTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  pushBannerBody: {
    fontSize: 12,
    color: '#475569',
    marginTop: 1,
  },
});

export default App;

