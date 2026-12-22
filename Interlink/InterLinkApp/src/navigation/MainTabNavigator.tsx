import React, { useMemo, useEffect } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, Platform, AppState } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Socket } from 'socket.io-client';
import {
  Home,
  FolderKanban,
  MessageSquare,
  UserCheck,
  Plus,
} from 'lucide-react-native';
import { HomeScreen } from '../screens/main/HomeScreen';
import { ProjectsScreen } from '../screens/main/ProjectsScreen';
import { ChatScreen } from '../screens/chat/ChatScreen';
import { ProfileScreen } from '../screens/main/ProfileScreen';
import { MainTabParamList } from './types';
import { theme } from '../constants/theme';
import { useAuthStore } from '../store/authStore';
import { usePermissionStore } from '../store/permissionStore';
import { useChatStore } from '../store/chatStore';
import { createChatSocket } from '../utils/chatSocket';
import { navigateToNotificationDeepLink } from '../utils/pushNotifications';

const Tab = createBottomTabNavigator<MainTabParamList>();

interface CenterButtonProps {
  style?: any;
  onPress?: () => void;
}

const CenterAddButton: React.FC<CenterButtonProps> = ({ style }) => {
  const navigation = useNavigation<any>();
  return (
    <View style={[style, styles.centerButtonSlot]} pointerEvents="box-none">
      <TouchableOpacity
        style={styles.centerButtonHalo}
        onPress={() => {
          navigation.navigate('AddMenuScreen');
        }}
        activeOpacity={0.82}
        accessibilityLabel="Modules"
      >
        <View style={styles.centerButtonInner}>
          <Plus size={22} color="#FFFFFF" strokeWidth={2.8} />
        </View>
      </TouchableOpacity>
    </View>
  );
};

const renderCenterAddButton = (props: any) => <CenterAddButton {...props} />;
const renderNullLabel = () => null;

const renderHomeIcon = ({ color, size, focused }: { color: string; size: number; focused: boolean }) => (
  <View style={focused ? styles.activeIconWrap : undefined}>
    <Home size={size} color={color} />
  </View>
);

const ChatTabIcon: React.FC<{ color: string; size: number; focused: boolean }> = ({
  color,
  size,
  focused,
}) => {
  const unreadCount = useChatStore((s) => s.unreadCount);
  const badgeLabel = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <View style={[styles.chatIconContainer, focused && styles.activeIconWrap]}>
      <MessageSquare size={size} color={color} />
      {unreadCount > 0 && (
        <View style={[styles.chatBadge, unreadCount > 9 && styles.chatBadgeWide]}>
          <Text style={styles.chatBadgeText}>{badgeLabel}</Text>
        </View>
      )}
    </View>
  );
};

const renderChatIcon = ({ color, size, focused }: { color: string; size: number; focused: boolean }) => (
  <ChatTabIcon color={color} size={size} focused={focused} />
);

const renderProjectsIcon = ({ color, size, focused }: { color: string; size: number; focused: boolean }) => (
  <View style={focused ? styles.activeIconWrap : undefined}>
    <FolderKanban size={size} color={color} />
  </View>
);

const renderProfileIcon = ({ color, size, focused }: { color: string; size: number; focused: boolean }) => (
  <View style={focused ? styles.activeIconWrap : undefined}>
    <UserCheck size={size} color={color} />
  </View>
);

export const MainTabNavigator: React.FC = () => {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { user, activeCompanyId, isAuthenticated } = useAuthStore();
  const { hasPermission, isAdmin: isPermAdmin } = usePermissionStore();
  const refreshUnreadCount = useChatStore((s) => s.refreshUnreadCount);
  const resetUnreadCount = useChatStore((s) => s.resetUnreadCount);
  const pendingNotificationConvId = useChatStore((s) => s.pendingNotificationConvId);
  const pendingDeepLink = useChatStore((s) => s.pendingDeepLink);
  const setPendingDeepLink = useChatStore((s) => s.setPendingDeepLink);

  useEffect(() => {
    if (!isAuthenticated) return;
    if (pendingNotificationConvId) {
      navigation.navigate('ChatTab');
      return;
    }
    if (pendingDeepLink) {
      const link = pendingDeepLink;
      setPendingDeepLink(null);
      navigateToNotificationDeepLink(link, navigation);
    }
  }, [
    isAuthenticated,
    pendingNotificationConvId,
    pendingDeepLink,
    setPendingDeepLink,
    navigation,
  ]);

  const isAdmin =
    user?.role === 'admin' ||
    user?.role === 'super admin' ||
    user?.role === 'super_admin' ||
    user?.role === 'developer' ||
    isPermAdmin;
  const canReadChat = Boolean(isAuthenticated && user?.id && hasPermission('chat', 'read'));

  useEffect(() => {
    if (!canReadChat) {
      resetUnreadCount();
      return;
    }

    refreshUnreadCount();

    let isMounted = true;
    let activeSocket: Socket | null = null;

    const connectBadgeSocket = async () => {
      try {
        const socket = await createChatSocket();
        if (!isMounted) {
          socket.disconnect();
          return;
        }
        activeSocket = socket;

        socket.on('new_message', (msg: any) => {
          if (!msg) return;
          const isFromMe = Number(msg.sender_id) === Number(user?.id);
          const openConvId = useChatStore.getState().activeConversationId;
          const isOpenThread =
            openConvId != null && Number(msg.conversation_id) === Number(openConvId);

          if (!isFromMe && !isOpenThread) {
            refreshUnreadCount();
          }
        });

        socket.on('conversation_read', ({ userId: readerId }: any) => {
          if (Number(readerId) === Number(user?.id)) {
            refreshUnreadCount();
          }
        });
      } catch {
        // quiet fallback
      }
    };

    connectBadgeSocket();

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        refreshUnreadCount();
      }
    });

    return () => {
      isMounted = false;
      appStateSub.remove();
      if (activeSocket) {
        activeSocket.disconnect();
      }
    };
  }, [canReadChat, user?.id, activeCompanyId, refreshUnreadCount, resetUnreadCount]);

  // Safe bottom inset to ensure the bottom tab bar and gesture bar/buttons never overlap
  const safeBottom = Math.max(insets.bottom, Platform.OS === 'android' ? 14 : 8);

  const dynamicTabBarStyle = useMemo(
    () => [
      styles.tabBar,
      {
        height: 60 + safeBottom,
        paddingBottom: safeBottom,
      },
    ],
    [safeBottom]
  );

  return (
    <Tab.Navigator
      initialRouteName="HomeTab"
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarStyle: dynamicTabBarStyle,
        tabBarItemStyle: styles.tabBarItem,
        tabBarActiveTintColor: theme.colors.accent,
        tabBarInactiveTintColor: theme.colors.textMuted,
        tabBarLabelStyle: styles.tabBarLabel,
      }}
    >
      <Tab.Screen
        name="HomeTab"
        component={HomeScreen}
        options={{
          tabBarLabel: 'Home',
          tabBarIcon: renderHomeIcon,
        }}
      />

      <Tab.Screen
        name="ProjectsTab"
        component={ProjectsScreen}
        options={{
          tabBarLabel: 'Project',
          tabBarIcon: renderProjectsIcon,
        }}
      />

      <Tab.Screen
        name="AddActionTab"
        component={renderNullLabel}
        options={{
          tabBarLabel: renderNullLabel,
          tabBarButton: renderCenterAddButton,
        }}
        listeners={() => ({
          tabPress: (e) => {
            e.preventDefault();
          },
        })}
      />

      <Tab.Screen
        name="ChatTab"
        component={ChatScreen}
        options={{
          tabBarLabel: 'Chat',
          tabBarIcon: renderChatIcon,
          tabBarHideOnKeyboard: true,
        }}
      />

      <Tab.Screen
        name="ProfileTab"
        component={ProfileScreen}
        options={{
          tabBarLabel: 'Profile',
          tabBarIcon: renderProfileIcon,
        }}
      />
    </Tab.Navigator>
  );
};

const styles = StyleSheet.create({
  tabBar: {
    backgroundColor: theme.colors.surface,
    borderTopColor: theme.colors.border,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: theme.colors.border,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 6,
    overflow: 'visible',
    ...theme.shadows.md,
  },
  tabBarItem: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabBarLabel: {
    fontSize: 10,
    fontWeight: theme.typography.weights.semibold,
  },
  activeIconWrap: {
    transform: [{ scale: 1.05 }],
  },
  chatIconContainer: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatBadge: {
    position: 'absolute',
    top: -5,
    right: -10,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: theme.colors.danger || '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 1.5,
    borderColor: theme.colors.surface || '#FFFFFF',
  },
  chatBadgeWide: {
    minWidth: 20,
    right: -13,
    paddingHorizontal: 4,
  },
  chatBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '700',
    lineHeight: 11,
    includeFontPadding: false,
  },
  centerButtonSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  centerButtonHalo: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'center',
    transform: [{ translateY: -16 }],
    ...Platform.select({
      ios: {
        shadowColor: theme.colors.primary,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.28,
        shadowRadius: 5,
      },
      android: {
        elevation: 6,
      },
    }),
  },
  centerButtonInner: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
