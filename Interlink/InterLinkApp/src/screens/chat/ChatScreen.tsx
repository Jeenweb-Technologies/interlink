import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Modal,
  Alert,
  Platform,
  RefreshControl,
  KeyboardAvoidingView,
  Switch,
  Image,
  Linking,
  Keyboard,
  StatusBar,
  AppState,
  BackHandler,
  PermissionsAndroid,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { Socket } from 'socket.io-client';
import {
  Sound,
  AudioEncoderAndroidType,
  AudioSourceAndroidType,
  OutputFormatAndroidType,
  PlayBackType,
  PlaybackEndType,
  RecordBackType,
} from 'react-native-nitro-sound';
import { RichEditor, RichToolbar, actions } from 'react-native-pell-rich-editor';
import {
  MessageSquare,
  Search,
  Send,
  ArrowLeft,
  Users,
  Megaphone,
  User,
  CheckCheck,
  Check,
  X,
  FileText,
  ChevronRight,
  Paperclip,
  Smile,
  AtSign,
  UserPlus,
  Share2,
  Plus,
  Image as ImageIcon,
  Eye,
  Download,
  Pin,
  Bookmark,
  ListChecks,
  Reply,
  Pencil,
  Trash2,
  Flag,
  Code,
  Link2,
  Info,
  BookOpen,
  Mic,
  Square,
  Bold,
  Italic,
  Play,
  Pause,
  Volume2,
} from 'lucide-react-native';
import { pick, types, isErrorWithCode, errorCodes, keepLocalCopy } from '@react-native-documents/picker';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { AppHeader } from '../../components/common/AppHeader';
import { NoPermissionView } from '../../components/common/NoPermissionView';
import { DiagonalWatermarkOverlay } from '../../components/chat/DiagonalWatermarkOverlay';
import { theme } from '../../constants/theme';
import { useAuthStore } from '../../store/authStore';
import { usePermissionStore } from '../../store/permissionStore';
import { useChatStore } from '../../store/chatStore';
import {
  apiRequest,
  getApiBaseUrl,
  getCurrentOriginSync,
  resolveTenantMediaUrl,
} from '../../api/apiClient';
import { getDeviceId } from '../../utils/device';
import {
  getConversations,
  getMessages,
  postChatMessage,
  startDirectChat,
  createChannel,
  markConversationRead,
  toggleReaction,
  editChatMessage,
  deleteChatMessage,
  togglePinChatMessage,
  toggleBookmarkChatMessage,
  forwardChatMessageApi,
  reportChatMessage,
  getMyChatPermissions,
  getAvailableUsersForChat,
  getChannelParticipantsApi,
  updateConversationPreferencesApi,
  ChatConversation,
  ChatMessage,
  ChatDirectoryUser,
  ChatParticipant,
  ChatSettings,
} from '../../api/chatApi';
import { searchKbArticlesApi, KbArticle } from '../../api/knowledgeBaseApi';
import { fetchProjects, ProjectItem } from '../../api/projectApi';
import { createTaskApi } from '../../api/taskApi';
import { fetchDepartments, fetchAdminUsers, AdminUserItem, DepartmentItem } from '../../api/masterApi';
import { createChatSocket } from '../../utils/chatSocket';

type FilterCategory = 'ALL' | 'DIRECT' | 'GROUP' | 'BROADCAST' | 'UNREAD';

interface SelectedAttachment {
  uri: string;
  name: string;
  type: string;
  size?: number;
}

const EMOJI_TRAY = [
  '👍', '❤️', '😂', '😮', '😢', '🙏', '🔥',
  '🎉', '👏', '🙌', '✅', '🚀', '💡', '😊',
];

const decodeHtmlEntities = (str: string): string =>
  str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");

const htmlToChatMarkdown = (rawHtml: string): string => {
  if (!rawHtml) return '';
  let out = rawHtml
    .replace(/\r/g, '')
    .replace(/<\/(div|p|li|h[1-6])>\s*<(div|p|li|h[1-6])[^>]*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(div|p)[^>]*>/gi, '\n');

  // Preserve bold/italic/code/link inside inline tags cleanly
  out = out
    .replace(/<(b|strong)[^>]*>([\s\S]*?)<\/\1>/gi, (_, _tag, inner) => {
      const clean = inner.trim();
      return clean ? `**${clean}**` : inner;
    })
    .replace(/<(i|em)[^>]*>([\s\S]*?)<\/\1>/gi, (_, _tag, inner) => {
      const clean = inner.trim();
      return clean ? `*${clean}*` : inner;
    })
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, inner) => {
      const clean = inner.replace(/`/g, '').trim();
      return clean ? `\`${clean}\`` : '';
    })
    .replace(/<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, inner) => {
      const label = inner.replace(/<[^>]+>/g, '').trim() || href;
      return href ? `[${label}](${href})` : label;
    })
    .replace(/<[^>]+>/g, '');

  return decodeHtmlEntities(out).replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
};

const escapeHtml = (str: string): string =>
  str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const markdownToEditorHtml = (md: string): string => {
  if (!md) return '';
  let html = escapeHtml(md);
  html = html
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\*([^*\n]+)\*/g, '<i>$1</i>')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br/>');
  return html;
};

interface ChatImageThumbProps {
  uri: string;
  headers?: Record<string, string>;
  style: any;
}

const ChatImageThumb: React.FC<ChatImageThumbProps> = ({ uri, headers, style }) => {
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setLoading(true);
    setFailed(false);
  }, [uri]);

  if (!uri || failed) {
    return (
      <View style={[style, styles.imagePlaceholderBox]}>
        <ImageIcon size={24} color="#64748B" />
        <Text style={styles.imagePlaceholderText}>Image unavailable</Text>
      </View>
    );
  }

  return (
    <View style={[style, styles.imageThumbWrap]}>
      <Image
        source={headers ? { uri, headers } : { uri }}
        style={style}
        resizeMode="cover"
        onLoadStart={() => setLoading(true)}
        onLoadEnd={() => setLoading(false)}
        onError={() => {
          setLoading(false);
          setFailed(true);
        }}
      />
      {loading && (
        <View style={[StyleSheet.absoluteFill, styles.imageLoadingOverlay]}>
          <ActivityIndicator size="small" color="#2563EB" />
        </View>
      )}
    </View>
  );
};

const normalizeReactions = (
  raw: any
): Array<{ emoji: string; count: number; users: number[] }> => {
  if (!raw) return [];
  let parsed = raw;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return [];
    }
  }
  if (Array.isArray(parsed)) {
    return parsed
      .filter((r) => r && r.emoji)
      .map((r) => ({
        emoji: String(r.emoji),
        count: Number(r.count || (Array.isArray(r.users) ? r.users.length : 1)) || 1,
        users: Array.isArray(r.users) ? r.users.map(Number) : [],
      }));
  }
  if (typeof parsed === 'object') {
    return Object.entries(parsed)
      .filter(([, users]) => !Array.isArray(users) || users.length > 0)
      .map(([emoji, users]) => ({
        emoji,
        count: Array.isArray(users) ? users.length : Number(users) || 1,
        users: Array.isArray(users) ? users.map(Number) : [],
      }));
  }
  return [];
};

const parseMessageMetadata = (raw: any): Record<string, any> | null => {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return null;
};

export const ChatScreen: React.FC = () => {
  const { user, token, activeCompanyId, activeCompany } = useAuthStore();
  const { hasPermission, isAdmin: isPermAdmin } = usePermissionStore();
  const isAdmin = user?.role === 'admin' || user?.role === 'super admin' || isPermAdmin;
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  const canReadChat = hasPermission('chat', 'read');
  const canUseKnowledgeBase = hasPermission('knowledge_base', 'read');

  // Status bar aware safe top padding to prevent header from being cut off by status bar, notches or punch-hole cameras
  const statusBarHeight = Platform.OS === 'android' ? (StatusBar.currentHeight || 28) : 0;
  const safeThreadTop = Math.max(insets.top, statusBarHeight, Platform.OS === 'ios' ? 44 : 28) + 10;

  // Conversations & Active Thread State
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState<FilterCategory>('ALL');
  const [socketConnected, setSocketConnected] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const selectedConvIdRef = useRef<number | null>(null);
  const conversationsRef = useRef<ChatConversation[]>([]);
  const hasLoadedConversationsRef = useRef(false);

  useEffect(() => {
    selectedConvIdRef.current = selectedConvId;
    useChatStore.getState().setActiveConversationId(selectedConvId);
    return () => {
      useChatStore.getState().setActiveConversationId(null);
    };
  }, [selectedConvId]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  const openConversation = useCallback((convId: number) => {
    const normalizedId = Number(convId);
    if (Number(selectedConvIdRef.current) !== normalizedId) {
      setMessages([]);
    }
    setSelectedConvId(normalizedId);
  }, []);

  // Hide bottom tab bar when inside a conversation thread
  useEffect(() => {
    navigation.setOptions({
      tabBarStyle: selectedConvId ? { display: 'none' } : undefined,
    });
    return () => {
      navigation.setOptions({ tabBarStyle: undefined });
    };
  }, [selectedConvId, navigation]);

  // Always show Conversations List when tapping the Chat tab or returning from another tab
  useEffect(() => {
    const resetToChatList = () => {
      if (useChatStore.getState().pendingNotificationConvId) return;
      setSelectedPreviewImage(null);
      setSelectedPreviewDoc(null);
      setSelectedConvId(null);
    };
    const unsubTabPress = navigation.addListener('tabPress', resetToChatList);
    const unsubBlur = navigation.addListener('blur', resetToChatList);
    return () => {
      unsubTabPress();
      unsubBlur();
    };
  }, [navigation]);

  // On Android hardware Back inside a thread, return to Conversations List instead of leaving Chat tab
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (selectedConvIdRef.current !== null) {
          setSelectedPreviewImage(null);
          setSelectedPreviewDoc(null);
          setSelectedConvId(null);
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [])
  );

  // Track keyboard show/hide to elevate composer cleanly
  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => {
        setIsKeyboardVisible(true);
        setTimeout(() => {
          flatListRef.current?.scrollToEnd({ animated: true });
        }, 80);
      }
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => {
        setIsKeyboardVisible(false);
      }
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  // Composer State
  const [messageText, setMessageText] = useState('');
  const [sending, setSending] = useState(false);
  const [selectedFile, setSelectedFile] = useState<SelectedAttachment | null>(null);
  const [showComposerTools, setShowComposerTools] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showMentionDropdown, setShowMentionDropdown] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');
  const [inputSelection, setInputSelection] = useState<{ start: number; end: number }>({
    start: 0,
    end: 0,
  });
  const richEditorRef = useRef<RichEditor | null>(null);
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [playingAudioMsgId, setPlayingAudioMsgId] = useState<number | null>(null);
  const [isAudioPaused, setIsAudioPaused] = useState(false);
  const [audioPlayPositionMs, setAudioPlayPositionMs] = useState(0);
  const [audioPlayDurationMs, setAudioPlayDurationMs] = useState(0);

  const syncComposerText = useCallback((nextText: string, focusAfter = false) => {
    setMessageText(nextText);
    const caret = nextText.length;
    setInputSelection({ start: caret, end: caret });
    richEditorRef.current?.setContentHTML(markdownToEditorHtml(nextText));
    if (focusAfter) {
      richEditorRef.current?.focusContentEditor();
    }
  }, []);

  const formatAudioTime = useCallback((totalSecondsOrMs: number, isMs = false) => {
    const secs = Math.max(0, Math.floor(isMs ? totalSecondsOrMs / 1000 : totalSecondsOrMs));
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
  }, []);

  const stopAnyActiveAudio = useCallback(() => {
    try {
      Sound.removeRecordBackListener();
      Sound.removePlayBackListener();
      Sound.removePlaybackEndListener();
      Sound.stopRecorder().catch(() => {});
      Sound.stopPlayer().catch(() => {});
    } catch {
      // Ignore if native Nitro module is unavailable
    }
    setIsRecordingAudio(false);
    setRecordingSeconds(0);
    setPlayingAudioMsgId(null);
    setIsAudioPaused(false);
    setAudioPlayPositionMs(0);
    setAudioPlayDurationMs(0);
  }, []);

  useEffect(() => {
    return () => {
      stopAnyActiveAudio();
    };
  }, [stopAnyActiveAudio]);

  useEffect(() => {
    if (!selectedConvId) {
      setShowComposerTools(false);
      richEditorRef.current?.setContentHTML('');
      if (isRecordingAudio || playingAudioMsgId !== null) {
        stopAnyActiveAudio();
      }
    }
  }, [selectedConvId, isRecordingAudio, playingAudioMsgId, stopAnyActiveAudio]);

  const handleToggleVoiceRecording = useCallback(async () => {
    if (isRecordingAudio) {
      try {
        const uri = await Sound.stopRecorder();
        Sound.removeRecordBackListener();
        setIsRecordingAudio(false);
        setRecordingSeconds(0);
        if (uri) {
          const normalizedUri =
            Platform.OS === 'android' && !uri.startsWith('file://') && !uri.startsWith('content://')
              ? `file://${uri}`
              : uri;
          setSelectedFile({
            uri: normalizedUri,
            name: `voice-note-${Date.now()}.m4a`,
            type: 'audio/mp4',
          });
          setShowComposerTools(false);
        }
      } catch (err: any) {
        Sound.removeRecordBackListener();
        setIsRecordingAudio(false);
        setRecordingSeconds(0);
        Alert.alert('Recording Error', err?.message || 'Could not save voice note.');
      }
      return;
    }

    try {
      if (Platform.OS === 'android') {
        const alreadyGranted = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.RECORD_AUDIO
        );
        if (!alreadyGranted) {
          const granted = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
            {
              title: 'Microphone Permission',
              message: 'Allow InterLink to record voice notes for chat messages.',
              buttonPositive: 'Allow',
              buttonNegative: 'Cancel',
            }
          );
          if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
            Alert.alert('Permission Required', 'Microphone access is needed to record voice notes.');
            return;
          }
        }
      }

      if (playingAudioMsgId !== null) {
        try {
          await Sound.stopPlayer();
        } catch {}
        Sound.removePlayBackListener();
        Sound.removePlaybackEndListener();
        setPlayingAudioMsgId(null);
        setIsAudioPaused(false);
      }

      Sound.setSubscriptionDuration(0.25);
      Sound.removeRecordBackListener();
      Sound.addRecordBackListener((e: RecordBackType) => {
        const secs =
          typeof e.recordSecs === 'number'
            ? Math.floor(e.recordSecs)
            : Math.floor((e.currentPosition || 0) / 1000);
        setRecordingSeconds(Math.max(0, secs));
      });

      setRecordingSeconds(0);
      await Sound.startRecorder(undefined, {
        AudioSourceAndroid: AudioSourceAndroidType.MIC,
        OutputFormatAndroid: OutputFormatAndroidType.MPEG_4,
        AudioEncoderAndroid: AudioEncoderAndroidType.AAC,
        AudioSamplingRate: 44100,
        AudioEncodingBitRate: 128000,
        AudioChannels: 1,
      });
      setIsRecordingAudio(true);
    } catch (err: any) {
      try {
        Sound.removeRecordBackListener();
      } catch {}
      setIsRecordingAudio(false);
      setRecordingSeconds(0);
      Alert.alert(
        'Voice Recording Error',
        err?.message || 'Could not start voice recording. Ensure the Android app has been rebuilt.'
      );
    }
  }, [isRecordingAudio, playingAudioMsgId]);

  // Rich Link Insert Modal State
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkLabel, setLinkLabel] = useState('');
  const [linkUrl, setLinkUrl] = useState('https://');

  // Thread Search & Chat Details Sheet State
  const [showThreadSearch, setShowThreadSearch] = useState(false);
  const [threadSearchQuery, setThreadSearchQuery] = useState('');
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [detailsTab, setDetailsTab] = useState<'INFO' | 'MEMBERS' | 'FILES'>('INFO');
  const [channelParticipants, setChannelParticipants] = useState<ChatParticipant[]>([]);
  const [loadingParticipants, setLoadingParticipants] = useState(false);
  const [togglingPref, setTogglingPref] = useState(false);

  // Knowledge Base Search Modal State
  const [showKbModal, setShowKbModal] = useState(false);
  const [kbSearchQuery, setKbSearchQuery] = useState('');
  const [kbArticles, setKbArticles] = useState<KbArticle[]>([]);
  const [loadingKb, setLoadingKb] = useState(false);

  // Announcement Mode State
  const [isAnnouncementMode, setIsAnnouncementMode] = useState(false);
  const [announcementTitle, setAnnouncementTitle] = useState('');
  const [announcementExpiry, setAnnouncementExpiry] = useState('');

  // Modals
  const [isNewMenuOpen, setIsNewMenuOpen] = useState(false);
  const [isDirectModalOpen, setIsDirectModalOpen] = useState(false);
  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);
  const [isBroadcastModalOpen, setIsBroadcastModalOpen] = useState(false);
  const [isAttachmentModalOpen, setIsAttachmentModalOpen] = useState(false);
  const [selectedPreviewImage, setSelectedPreviewImage] = useState<{
    url: string;
    name?: string;
    headers?: Record<string, string>;
  } | null>(null);
  const [selectedPreviewDoc, setSelectedPreviewDoc] = useState<ChatMessage | null>(null);
  const [chatPerms, setChatPerms] = useState<Partial<ChatSettings>>({});
  const [replyingToMsg, setReplyingToMsg] = useState<ChatMessage | null>(null);
  const [showPinnedStrip, setShowPinnedStrip] = useState(false);

  // Message Action Sheet & Emoji Picker Modal
  const [actionTargetMsg, setActionTargetMsg] = useState<ChatMessage | null>(null);
  const [reactionPickerMsg, setReactionPickerMsg] = useState<ChatMessage | null>(null);

  // Forward / Share Message Modal State
  const [forwardingMsg, setForwardingMsg] = useState<ChatMessage | null>(null);
  const [forwardSearch, setForwardSearch] = useState('');
  const [forwardSelectedConvIds, setForwardSelectedConvIds] = useState<number[]>([]);
  const [forwardSelectedUserIds, setForwardSelectedUserIds] = useState<number[]>([]);
  const [forwardingSubmitting, setForwardingSubmitting] = useState(false);

  // Convert Message to Task Modal State
  const [taskTargetMsg, setTaskTargetMsg] = useState<ChatMessage | null>(null);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskPriority, setTaskPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
  const [taskProjectId, setTaskProjectId] = useState<number | null>(null);
  const [taskAssigneeId, setTaskAssigneeId] = useState<number | null>(null);
  const [taskProjects, setTaskProjects] = useState<ProjectItem[]>([]);
  const [creatingTaskFromMsg, setCreatingTaskFromMsg] = useState(false);

  // Edit & Report Modals State
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [editMessageDraft, setEditMessageDraft] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [reportingMsg, setReportingMsg] = useState<ChatMessage | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  useEffect(() => {
    getMyChatPermissions()
      .then((res) => {
        const p = (res as any).permissions || res.data || res;
        if (p && typeof p === 'object') setChatPerms(p);
      })
      .catch(() => {});
  }, [activeCompanyId]);

  // API base url and auth headers for protected chat attachments
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(() => `${getCurrentOriginSync()}/api`);
  const [deviceId, setDeviceId] = useState<string>('');

  useEffect(() => {
    getApiBaseUrl().then((url) => {
      if (url) setApiBaseUrl(url);
    });
    getDeviceId().then((id) => {
      if (id) setDeviceId(id);
    });
  }, []);

  const attachmentHeaders = useMemo(() => {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (deviceId) {
      headers['x-device-id'] = deviceId;
      headers['device-id'] = deviceId;
    }
    if (activeCompanyId) {
      headers['x-company-id'] = String(activeCompanyId);
      headers['company-id'] = String(activeCompanyId);
    }
    return headers;
  }, [token, deviceId, activeCompanyId]);

  const watermarkEnabled = chatPerms?.chat_watermark_enabled !== false;

  // Directory users & depts
  const [directoryUsers, setDirectoryUsers] = useState<ChatDirectoryUser[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [userSearchQuery, setUserSearchQuery] = useState('');

  // Group Form State
  const [groupTitle, setGroupTitle] = useState('');
  const [groupDescription, setGroupDescription] = useState('');
  const [groupSelectedMembers, setGroupSelectedMembers] = useState<number[]>([]);
  const [groupIsAdminOnly, setGroupIsAdminOnly] = useState(false);
  const [creatingGroup, setCreatingGroup] = useState(false);

  // Broadcast Form State
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastDescription, setBroadcastDescription] = useState('');
  const [broadcastPriority, setBroadcastPriority] = useState('COMPANY_UPDATE');
  const [broadcastTargetDept, setBroadcastTargetDept] = useState<string>('');
  const [creatingBroadcast, setCreatingBroadcast] = useState(false);

  const flatListRef = useRef<FlatList>(null);

  // Helper function to extract array from varying response shapes
  const extractList = <T,>(res: any, key: string): T[] => {
    if (!res) return [];
    if (Array.isArray(res[key])) return res[key];
    if (res.data && Array.isArray(res.data[key])) return res.data[key];
    if (Array.isArray(res.data)) return res.data;
    if (Array.isArray(res)) return res;
    return [];
  };

  // 1. Load Conversations
  const loadConversations = useCallback(async (options?: { silent?: boolean }) => {
    try {
      if (!options?.silent) {
        setLoadingConversations(true);
      }
      const res = await getConversations();
      if (res.success) {
        const list = extractList<ChatConversation>(res, 'conversations');
        hasLoadedConversationsRef.current = true;
        setConversations(list);
      }
    } catch (err) {
      console.error('Error loading conversations:', err);
    } finally {
      if (!options?.silent) {
        setLoadingConversations(false);
      }
      setRefreshing(false);
    }
  }, []);

  // Open target conversation when user taps a push notification or in-app banner
  const pendingNotificationConvId = useChatStore((s) => s.pendingNotificationConvId);
  useEffect(() => {
    if (!pendingNotificationConvId) return;
    const targetId = Number(pendingNotificationConvId);
    useChatStore.getState().setPendingNotificationConvId(null);
    openConversation(targetId);
    loadConversations({ silent: true });
  }, [pendingNotificationConvId, openConversation, loadConversations]);

  // 2. Load Directory Users & Departments
  const loadDirectory = useCallback(async () => {
    try {
      setLoadingDirectory(true);
      // Attempt 1: Fetch users with current active company headers
      let uRes = await getAvailableUsersForChat().catch(() => null);
      let uList = uRes?.success ? extractList<ChatDirectoryUser>(uRes, 'users') : [];

      // Attempt 2: If no users found (e.g. active company has no colleagues), fallback to Default Company 1
      if (uList.length === 0) {
        const uResCompany1 = await getAvailableUsersForChat(1).catch(() => null);
        if (uResCompany1?.success) {
          const list1 = extractList<ChatDirectoryUser>(uResCompany1, 'users');
          if (list1.length > 0) {
            uList = list1;
          }
        }
      }

      // Attempt 3: If still empty, fetch from Admin User Master (/admin/users)
      if (uList.length === 0) {
        let adminUsers: AdminUserItem[] = [];
        const adminRes = await fetchAdminUsers(false).catch(() => null);
        if (adminRes?.success && Array.isArray(adminRes.data)) {
          adminUsers = adminRes.data;
        }

        // Try direct call with company 1 header if still empty
        if (adminUsers.length === 0) {
          const adminDirectRes = await apiRequest<AdminUserItem[]>('/admin/users?includeInactive=false', {
            method: 'GET',
            headers: { 'x-company-id': '1', 'company-id': '1' },
          }).catch(() => null);
          if (adminDirectRes?.success && Array.isArray(adminDirectRes.data)) {
            adminUsers = adminDirectRes.data;
          }
        }

        if (adminUsers.length > 0) {
          uList = adminUsers
            .filter((u) => u.id !== user?.id && (u.active === 1 || u.active === true))
            .map((u) => ({
              id: u.id,
              name: u.name,
              username: u.username,
              email: u.email,
              role: u.role,
              department_name: u.type_name || u.role || 'Colleague',
              department_id: undefined,
              user_type: u.type_name || u.role,
              company_id: u.company_id,
              active: true,
            }));
        }
      }

      setDirectoryUsers(uList);

      const dRes = await fetchDepartments(false).catch(() => null);
      if (dRes?.success && Array.isArray(dRes.data)) {
        setDepartments(dRes.data);
      }
    } catch (err) {
      console.error('Error loading chat directory:', err);
    } finally {
      setLoadingDirectory(false);
    }
  }, [user?.id]);

  useEffect(() => {
    setSelectedConvId(null);
    setMessages([]);
    loadConversations();
    loadDirectory();
  }, [loadConversations, loadDirectory, activeCompanyId]);

  // 3. Load Messages when active conversation changes
  const loadMessages = useCallback(async (convId: number, options?: { silent?: boolean }) => {
    try {
      if (!options?.silent) {
        setLoadingMessages(true);
      }
      const res = await getMessages(convId, 100);
      if (res.success && Number(selectedConvIdRef.current) === Number(convId)) {
        const msgList = extractList<ChatMessage>(res, 'messages');
        setMessages(msgList);
        if (!options?.silent) {
          setTimeout(() => {
            flatListRef.current?.scrollToEnd({ animated: false });
          }, 60);
        }
      }
      // Mark as read
      await markConversationRead(convId).catch(() => {});
      setConversations((prev) =>
        prev.map((c) => (Number(c.id) === Number(convId) ? { ...c, unread_count: 0 } : c))
      );
    } catch (err) {
      console.error('Error loading messages:', err);
    } finally {
      if (!options?.silent && Number(selectedConvIdRef.current) === Number(convId)) {
        setLoadingMessages(false);
      }
      setRefreshing(false);
    }
  }, []);

  // Connect Socket.IO for live messages, reactions, edits & read receipts
  useEffect(() => {
    if (!user?.id || !canReadChat) return;
    let isMounted = true;
    let activeSocket: Socket | null = null;

    const connectSocket = async () => {
      try {
        const socket = await createChatSocket();
        if (!isMounted) {
          socket.disconnect();
          return;
        }
        activeSocket = socket;
        socketRef.current = socket;

        socket.on('connect', () => {
          setSocketConnected(true);
          if (selectedConvIdRef.current) {
            socket.emit('join_conversation', selectedConvIdRef.current);
          }
        });

        socket.on('disconnect', () => {
          setSocketConnected(false);
        });

        socket.on('new_message', (newMsg: ChatMessage) => {
          if (!newMsg || !newMsg.conversation_id) return;
          const activeId = selectedConvIdRef.current;
          const isCurrentActive =
            activeId != null && Number(newMsg.conversation_id) === Number(activeId);
          const isFromMe = Number(newMsg.sender_id) === Number(user?.id);

          if (isCurrentActive) {
            setMessages((prev) => {
              if (prev.some((m) => String(m.id) === String(newMsg.id))) return prev;
              return [...prev, newMsg];
            });
            setTimeout(() => {
              flatListRef.current?.scrollToEnd({ animated: true });
            }, 80);
            if (!isFromMe) {
              markConversationRead(Number(newMsg.conversation_id)).catch(() => {});
            }
          }

          const exists = conversationsRef.current.some(
            (c) => Number(c.id) === Number(newMsg.conversation_id)
          );
          if (!exists) {
            loadConversations({ silent: true });
            return;
          }

          setConversations((prev) => {
            const updated = prev.map((c) => {
              if (Number(c.id) === Number(newMsg.conversation_id)) {
                return {
                  ...c,
                  last_message_id: newMsg.id,
                  last_message_text:
                    newMsg.message_text ||
                    (newMsg.file_name ? `📎 ${newMsg.file_name}` : 'Attachment'),
                  last_message_type: newMsg.message_type,
                  last_message_time: newMsg.created_at || new Date().toISOString(),
                  last_message_sender_name: newMsg.sender_name,
                  unread_count:
                    isCurrentActive || isFromMe ? 0 : (Number(c.unread_count) || 0) + 1,
                };
              }
              return c;
            });

            return [...updated].sort((a, b) => {
              if (Boolean(a.is_pinned) !== Boolean(b.is_pinned)) {
                return b.is_pinned ? 1 : -1;
              }
              if (Number(a.id) === Number(newMsg.conversation_id)) return -1;
              if (Number(b.id) === Number(newMsg.conversation_id)) return 1;
              const timeA = a.last_message_time ? new Date(a.last_message_time).getTime() : 0;
              const timeB = b.last_message_time ? new Date(b.last_message_time).getTime() : 0;
              return timeB - timeA;
            });
          });
        });

        socket.on('reaction_updated', ({ messageId, reactions }: any) => {
          setMessages((prev) =>
            prev.map((m) => (String(m.id) === String(messageId) ? { ...m, reactions } : m))
          );
        });

        socket.on('message_edited', ({ messageId, messageText, isEdited }: any) => {
          setMessages((prev) =>
            prev.map((m) =>
              String(m.id) === String(messageId)
                ? { ...m, message_text: messageText, is_edited: Boolean(isEdited ?? true) }
                : m
            )
          );
        });

        socket.on('message_deleted', ({ messageId }: any) => {
          setMessages((prev) =>
            prev.map((m) =>
              String(m.id) === String(messageId)
                ? {
                    ...m,
                    is_deleted: true,
                    message_text: 'This message was deleted',
                    file_url: undefined,
                    file_name: undefined,
                  }
                : m
            )
          );
        });

        socket.on('message_pin_toggled', ({ messageId, isPinned }: any) => {
          setMessages((prev) =>
            prev.map((m) =>
              String(m.id) === String(messageId) ? { ...m, is_pinned: Boolean(isPinned) } : m
            )
          );
        });

        socket.on('conversation_read', ({ conversationId, userId: readerId }: any) => {
          if (Number(readerId) === Number(user?.id)) {
            setConversations((prev) =>
              prev.map((c) =>
                Number(c.id) === Number(conversationId) ? { ...c, unread_count: 0 } : c
              )
            );
          }
        });
      } catch (err) {
        console.warn('Chat Socket.IO connection error:', err);
      }
    };

    connectSocket();

    return () => {
      isMounted = false;
      setSocketConnected(false);
      if (activeSocket) {
        activeSocket.disconnect();
      }
      if (socketRef.current === activeSocket) {
        socketRef.current = null;
      }
    };
  }, [user?.id, activeCompanyId, canReadChat, loadConversations]);

  useEffect(() => {
    if (!selectedConvId) {
      setMessages([]);
      setLoadingMessages(false);
      return;
    }

    if (socketRef.current?.connected) {
      socketRef.current.emit('join_conversation', selectedConvId);
    }

    loadMessages(selectedConvId);

    return () => {
      if (socketRef.current) {
        socketRef.current.emit('leave_conversation', selectedConvId);
      }
    };
  }, [selectedConvId, loadMessages]);

  // Fallback silent sync if socket is disconnected while user is inside a thread
  useEffect(() => {
    if (!selectedConvId || socketConnected) return;
    const interval = setInterval(() => {
      if (selectedConvIdRef.current) {
        loadMessages(selectedConvIdRef.current, { silent: true });
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [selectedConvId, socketConnected, loadMessages]);

  // Refresh conversations and active thread messages whenever tab regains focus
  useFocusEffect(
    useCallback(() => {
      if (!canReadChat) return;
      loadConversations({ silent: conversationsRef.current.length > 0 });
      if (selectedConvIdRef.current) {
        if (socketRef.current?.connected) {
          socketRef.current.emit('join_conversation', selectedConvIdRef.current);
        }
        loadMessages(selectedConvIdRef.current, { silent: true });
      }
    }, [canReadChat, loadConversations, loadMessages])
  );

  // Refresh active thread when app returns to foreground
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        if (socketRef.current && !socketRef.current.connected) {
          socketRef.current.connect();
        }
        loadConversations({ silent: conversationsRef.current.length > 0 });
        if (selectedConvIdRef.current) {
          loadMessages(selectedConvIdRef.current, { silent: true });
        }
      }
    });
    return () => sub.remove();
  }, [loadConversations, loadMessages]);

  const onRefresh = () => {
    setRefreshing(true);
    if (selectedConvId) {
      loadMessages(selectedConvId);
    } else {
      loadConversations();
      loadDirectory();
    }
  };

  // Active conversation details
  const activeConversation = useMemo(() => {
    if (!selectedConvId) return null;
    return conversations.find((c) => Number(c.id) === Number(selectedConvId)) || null;
  }, [conversations, selectedConvId]);

  // Meta info for conversation item
  const getConvMeta = (conv: ChatConversation) => {
    const type = (conv.type || '').toUpperCase().trim();
    if (type === 'DIRECT') {
      return {
        name: conv.other_user_name || 'Direct Message',
        subtitle: conv.other_user_department || conv.other_user_role || 'Colleague',
        initial: (conv.other_user_name || 'U')[0].toUpperCase(),
        badgeBg: '#EFF6FF',
        badgeText: '#2563EB',
        icon: User,
      };
    }
    if (type === 'BROADCAST') {
      return {
        name: conv.title || 'Broadcast Channel',
        subtitle: conv.target_department_name
          ? `${conv.target_department_name} Announcement`
          : 'Company Announcement',
        initial: '📢',
        badgeBg: '#FEF3C7',
        badgeText: '#D97706',
        icon: Megaphone,
      };
    }
    return {
      name: conv.title || 'Group Channel',
      subtitle: `${conv.member_count || 1} members`,
      initial: '#',
      badgeBg: '#F3E8FF',
      badgeText: '#7C3AED',
      icon: Users,
    };
  };

  // Filtered conversations
  const filteredConversations = useMemo(() => {
    return conversations.filter((c) => {
      const meta = getConvMeta(c);
      const matchesSearch =
        meta.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (c.last_message_text && c.last_message_text.toLowerCase().includes(searchQuery.toLowerCase()));

      if (!matchesSearch) return false;

      const type = (c.type || '').toUpperCase().trim();
      if (filterCategory === 'DIRECT') return type === 'DIRECT';
      if (filterCategory === 'GROUP') return type === 'GROUP' || type === 'CHANNEL';
      if (filterCategory === 'BROADCAST') return type === 'BROADCAST';
      if (filterCategory === 'UNREAD') return (c.unread_count || 0) > 0;
      return true;
    });
  }, [conversations, searchQuery, filterCategory]);

  // Total unread count
  const totalUnreadCount = useMemo(() => {
    return conversations.reduce((acc, c) => acc + (Number(c.unread_count) || 0), 0);
  }, [conversations]);

  useEffect(() => {
    if (hasLoadedConversationsRef.current) {
      useChatStore.getState().setUnreadCount(totalUnreadCount);
    }
  }, [totalUnreadCount]);

  // Mention candidates
  const mentionCandidates = useMemo(() => {
    if (!mentionQuery) return directoryUsers.slice(0, 6);
    const q = mentionQuery.toLowerCase();
    return directoryUsers
      .filter(
        (u) =>
          (u.name && u.name.toLowerCase().includes(q)) ||
          (u.username && u.username.toLowerCase().includes(q)) ||
          (u.department_name && u.department_name.toLowerCase().includes(q))
      )
      .slice(0, 6);
  }, [directoryUsers, mentionQuery]);

  // Helper to resolve full URL for uploaded and protected chat files
  const getFullFileUrl = useCallback(
    (
      url?: string | null,
      messageId?: number | string | null,
      mode: 'preview' | 'download' = 'preview'
    ): string => {
      if (!url) {
        return messageId ? `${apiBaseUrl}/chat/attachments/${messageId}?mode=${mode}` : '';
      }
      if (
        url.startsWith('http://') ||
        url.startsWith('https://') ||
        url.startsWith('file://') ||
        url.startsWith('content://') ||
        url.startsWith('data:')
      ) {
        return url;
      }
      if (url.startsWith('private://')) {
        return messageId ? `${apiBaseUrl}/chat/attachments/${messageId}?mode=${mode}` : '';
      }
      const host = apiBaseUrl.replace(/\/api\/?$/, '');
      return resolveTenantMediaUrl(url, host);
    },
    [apiBaseUrl]
  );

  const isProtectedAttachmentUrl = useCallback((url?: string | null): boolean => {
    if (!url) return false;
    return url.startsWith('private://') || url.includes('/chat/attachments/');
  }, []);

  // Helper to check if file is an image
  const isImageFile = (fileName?: string, mime?: string): boolean => {
    if (mime && mime.toLowerCase().startsWith('image/')) return true;
    if (!fileName) return false;
    return /\.(jpg|jpeg|png|gif|webp|svg|bmp|heic|heif)$/i.test(fileName);
  };

  // Helper to check if file is an audio voice note
  const isAudioFile = (fileName?: string, mime?: string): boolean => {
    if (mime && mime.toLowerCase().startsWith('audio/')) return true;
    if (!fileName) return false;
    return /\.(webm|ogg|mp3|wav|m4a|aac)$/i.test(fileName);
  };

  const handleTogglePlayAudio = useCallback(
    async (msg: ChatMessage) => {
      const msgId = Number(msg.id);
      if (playingAudioMsgId === msgId) {
        try {
          if (isAudioPaused) {
            await Sound.resumePlayer();
            setIsAudioPaused(false);
          } else {
            await Sound.pausePlayer();
            setIsAudioPaused(true);
          }
        } catch {
          setPlayingAudioMsgId(null);
          setIsAudioPaused(false);
        }
        return;
      }

      const resolvedAudioUrl = getFullFileUrl(msg.file_url, msg.id, 'preview');
      if (!resolvedAudioUrl) {
        Alert.alert('Unavailable', 'Audio attachment URL is missing.');
        return;
      }
      const needsAuthHeaders =
        isProtectedAttachmentUrl(msg.file_url) || isProtectedAttachmentUrl(resolvedAudioUrl);
      const audioHeaders = needsAuthHeaders ? attachmentHeaders : undefined;

      try {
        try {
          await Sound.stopPlayer();
        } catch {}
        Sound.removePlayBackListener();
        Sound.removePlaybackEndListener();

        setPlayingAudioMsgId(msgId);
        setIsAudioPaused(false);
        setAudioPlayPositionMs(0);
        setAudioPlayDurationMs(0);

        Sound.setSubscriptionDuration(0.2);
        Sound.addPlayBackListener((e: PlayBackType) => {
          setAudioPlayPositionMs(e.currentPosition || 0);
          setAudioPlayDurationMs(e.duration || 0);
        });
        Sound.addPlaybackEndListener((_e: PlaybackEndType) => {
          setPlayingAudioMsgId(null);
          setIsAudioPaused(false);
          setAudioPlayPositionMs(0);
          Sound.removePlayBackListener();
          Sound.removePlaybackEndListener();
        });

        await Sound.startPlayer(resolvedAudioUrl, audioHeaders);
      } catch (err: any) {
        setPlayingAudioMsgId(null);
        setIsAudioPaused(false);
        Alert.alert('Audio Playback Error', err?.message || 'Could not play voice note.');
      }
    },
    [playingAudioMsgId, isAudioPaused, getFullFileUrl, isProtectedAttachmentUrl, attachmentHeaders]
  );

  // 1. Pick single image from gallery
  const handlePickGallery = async () => {
    setIsAttachmentModalOpen(false);
    try {
      const [res] = await pick({
        mode: 'open',
        type: [types.images],
        allowMultiSelection: false,
      });
      if (res && res.uri) {
        let finalUri = res.uri;
        let fileName = res.name || `image_${Date.now()}.jpg`;
        if (!fileName.includes('.')) fileName += '.jpg';

        // On Android, copy content:// to app's cache directory so OkHttp/fetch doesn't hit permission denial
        if (Platform.OS === 'android') {
          try {
            const copyRes = await keepLocalCopy({
              files: [{ uri: res.uri, fileName }],
              destination: 'cachesDirectory',
            });
            if (copyRes && copyRes[0]?.status === 'success' && copyRes[0]?.localUri) {
              finalUri = copyRes[0].localUri;
            }
          } catch (copyErr) {
            console.warn('Could not copy image to cache on Android:', copyErr);
          }
        }

        setSelectedFile({
          uri: finalUri,
          name: fileName,
          type: res.type || 'image/jpeg',
          size: res.size ?? undefined,
        });
      }
    } catch (err: unknown) {
      if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) {
        return;
      }
      Alert.alert('Notice', 'Could not select image from gallery');
    }
  };

  // 2. Pick single file (PDF / Word / Excel / Docs)
  const handlePickFile = async () => {
    setIsAttachmentModalOpen(false);
    try {
      const [res] = await pick({
        mode: 'open',
        type: [
          types.pdf,
          types.doc,
          types.docx,
          types.xls,
          types.xlsx,
          types.csv,
          types.plainText,
        ],
        allowMultiSelection: false,
      });
      if (res && res.uri) {
        let finalUri = res.uri;
        let fileName = res.name || `document_${Date.now()}`;

        // On Android, copy content:// to app's cache directory
        if (Platform.OS === 'android') {
          try {
            const copyRes = await keepLocalCopy({
              files: [{ uri: res.uri, fileName }],
              destination: 'cachesDirectory',
            });
            if (copyRes && copyRes[0]?.status === 'success' && copyRes[0]?.localUri) {
              finalUri = copyRes[0].localUri;
            }
          } catch (copyErr) {
            console.warn('Could not copy document to cache on Android:', copyErr);
          }
        }

        setSelectedFile({
          uri: finalUri,
          name: fileName,
          type: res.type || 'application/octet-stream',
          size: res.size ?? undefined,
        });
      }
    } catch (err: unknown) {
      if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) {
        return;
      }
      Alert.alert('Notice', 'Could not select document');
    }
  };

  // 3. Document Action Handlers (View & Download)
  const handleViewDocument = async (url: string) => {
    if (!url) {
      Alert.alert('Notice', 'Document link is not available');
      return;
    }
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Notice', 'Could not open document viewer for this file.');
    }
  };

  const handleDownloadDocument = async (url: string, fileName?: string) => {
    if (!url) {
      Alert.alert('Notice', 'Document link is not available');
      return;
    }
    try {
      await Linking.openURL(url);
      Alert.alert('Download Started', `Downloading ${fileName || 'file'} in your browser.`);
    } catch {
      Alert.alert('Notice', 'Could not initiate download.');
    }
  };

  // Handle Send Message
  const handleSendMessage = async () => {
    const text = messageText.trim();
    if ((!text && !selectedFile) || !selectedConvId) return;

    if (isAnnouncementMode && !announcementTitle.trim()) {
      Alert.alert('Required', 'Please enter an announcement headline/title.');
      return;
    }

    try {
      setSending(true);
      const res = await postChatMessage(selectedConvId, {
        messageText: text,
        parentMessageId: replyingToMsg?.id || null,
        isAnnouncement: isAnnouncementMode || activeConversation?.type === 'BROADCAST',
        announcementTitle: isAnnouncementMode ? announcementTitle.trim() : null,
        announcementExpiry: isAnnouncementMode ? announcementExpiry : null,
        file: selectedFile,
      });

      if (res.success) {
        const returnedMsg: ChatMessage =
          (res as any).message ||
          (res.data as any)?.message || {
            id: Date.now(),
            conversation_id: selectedConvId,
            sender_id: user?.id || 0,
            sender_name: user?.name || user?.username || 'Me',
            message_text: text,
            created_at: new Date().toISOString(),
            file_name: selectedFile?.name,
            file_url: selectedFile?.uri,
            file_mime: selectedFile?.type,
          };

        setMessages((prev) =>
          prev.some((m) => String(m.id) === String(returnedMsg.id))
            ? prev
            : [...prev, returnedMsg]
        );
        if (isRecordingAudio) {
          try {
            Sound.removeRecordBackListener();
            Sound.stopRecorder().catch(() => {});
          } catch {}
          setIsRecordingAudio(false);
          setRecordingSeconds(0);
        }
        setMessageText('');
        richEditorRef.current?.setContentHTML('');
        setSelectedFile(null);
        setReplyingToMsg(null);
        setIsAnnouncementMode(false);
        setAnnouncementTitle('');
        setAnnouncementExpiry('');
        setShowEmojiPicker(false);
        setShowMentionDropdown(false);
        setShowComposerTools(false);

        // Update last message preview in conversations list
        setConversations((prev) =>
          prev.map((c) =>
            Number(c.id) === Number(selectedConvId)
              ? {
                  ...c,
                  last_message_text: text || selectedFile?.name || 'Attachment',
                  last_message_time: new Date().toISOString(),
                  last_message_sender_name: user?.name || user?.username || 'You',
                }
              : c
          )
        );

        setTimeout(() => {
          flatListRef.current?.scrollToEnd({ animated: true });
        }, 120);
      } else {
        Alert.alert('Notice', res.message || 'Failed to send message');
      }
    } catch {
      Alert.alert('Error', 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  // Start 1-on-1 Chat
  const handleStartDirect = async (targetUser: ChatDirectoryUser) => {
    try {
      setIsDirectModalOpen(false);
      let res = await startDirectChat(targetUser.id, targetUser.company_id);
      if (!res.success && targetUser.company_id) {
        // Fallback without companyId override
        res = await startDirectChat(targetUser.id);
      }
      if (res.success) {
        const convId = (res as any).conversationId || (res.data as any)?.conversationId;
        await loadConversations();
        if (convId) {
          openConversation(Number(convId));
        }
      } else {
        Alert.alert('Notice', res.message || 'Could not start chat');
      }
    } catch {
      Alert.alert('Error', 'Could not start conversation with user.');
    }
  };

  // Create Channel / Group
  const handleCreateGroup = async () => {
    if (!groupTitle.trim()) {
      Alert.alert('Validation Error', 'Channel Name is required.');
      return;
    }
    try {
      setCreatingGroup(true);
      const res = await createChannel({
        title: groupTitle.trim(),
        description: groupDescription.trim(),
        type: 'GROUP',
        memberIds: groupSelectedMembers,
        isAdminOnly: groupIsAdminOnly,
      });

      if (res.success) {
        const convId = (res as any).conversationId || (res.data as any)?.channel?.id;
        setIsGroupModalOpen(false);
        setGroupTitle('');
        setGroupDescription('');
        setGroupSelectedMembers([]);
        await loadConversations();
        if (convId) openConversation(Number(convId));
      } else {
        Alert.alert('Notice', res.message || 'Group created.');
        setIsGroupModalOpen(false);
        await loadConversations();
      }
    } catch {
      Alert.alert('Error', 'Failed to create channel.');
    } finally {
      setCreatingGroup(false);
    }
  };

  // Create Broadcast Channel
  const handleCreateBroadcast = async () => {
    if (!broadcastTitle.trim()) {
      Alert.alert('Validation Error', 'Broadcast title is required.');
      return;
    }
    try {
      setCreatingBroadcast(true);
      const res = await createChannel({
        title: broadcastTitle.trim(),
        description: broadcastDescription.trim(),
        type: 'BROADCAST',
        broadcastPriority,
        targetDepartmentId: broadcastTargetDept || null,
      });

      if (res.success) {
        const convId = (res as any).conversationId || (res.data as any)?.channel?.id;
        setIsBroadcastModalOpen(false);
        setBroadcastTitle('');
        setBroadcastDescription('');
        await loadConversations();
        if (convId) openConversation(Number(convId));
      } else {
        Alert.alert('Notice', res.message || 'Broadcast channel created.');
        setIsBroadcastModalOpen(false);
        await loadConversations();
      }
    } catch {
      Alert.alert('Error', 'Failed to create broadcast.');
    } finally {
      setCreatingBroadcast(false);
    }
  };

  // Toggle emoji reaction
  const handleReaction = async (msgId: number, emoji: string) => {
    if (!selectedConvId) return;
    try {
      const res = await toggleReaction(msgId, emoji, selectedConvId);
      if (res.success) {
        const newReactions = (res as any).reactions || (res.data as any)?.reactions;
        if (newReactions) {
          setMessages((prev) =>
            prev.map((m) => (m.id === msgId ? { ...m, reactions: newReactions } : m))
          );
        }
      }
    } catch {
      // quiet
    }
  };

  // Toggle pin message
  const handleTogglePinMessage = async (msg: ChatMessage) => {
    try {
      const res = await togglePinChatMessage(msg.id);
      if (res.success) {
        const nextPinned =
          (res as any).result?.isPinned ?? (res.data as any)?.result?.isPinned ?? !msg.is_pinned;
        setMessages((prev) =>
          prev.map((m) =>
            String(m.id) === String(msg.id) ? { ...m, is_pinned: Boolean(nextPinned) } : m
          )
        );
        Alert.alert('Success', nextPinned ? 'Message pinned' : 'Message unpinned');
      } else {
        Alert.alert('Notice', res.message || 'Unable to pin message');
      }
    } catch {
      Alert.alert('Notice', 'Failed to pin message');
    }
  };

  // Toggle personal bookmark
  const handleToggleBookmark = async (msg: ChatMessage) => {
    try {
      const res = await toggleBookmarkChatMessage(msg.id);
      if (res.success) {
        const nextBookmarked = Boolean(
          (res as any).bookmarked ?? (res.data as any)?.bookmarked ?? !msg.bookmarked_by_me
        );
        setMessages((prev) =>
          prev.map((m) =>
            String(m.id) === String(msg.id) ? { ...m, bookmarked_by_me: nextBookmarked } : m
          )
        );
        Alert.alert(
          'Success',
          nextBookmarked ? 'Message saved to bookmarks' : 'Bookmark removed'
        );
      } else {
        Alert.alert('Notice', res.message || 'Unable to bookmark message');
      }
    } catch {
      Alert.alert('Notice', 'Unable to bookmark message');
    }
  };

  // Open Forward / Share Modal
  const handleOpenForward = (msg: ChatMessage) => {
    setForwardingMsg(msg);
    setForwardSearch('');
    setForwardSelectedConvIds([]);
    setForwardSelectedUserIds([]);
    if (directoryUsers.length === 0) {
      loadDirectory();
    }
  };

  const handleSubmitForward = async () => {
    if (!forwardingMsg) return;
    const totalSelected = forwardSelectedConvIds.length + forwardSelectedUserIds.length;
    if (totalSelected === 0) {
      Alert.alert('Required', 'Select at least one chat or colleague');
      return;
    }

    setForwardingSubmitting(true);
    try {
      const targetConvIds = [...forwardSelectedConvIds];
      for (const uid of forwardSelectedUserIds) {
        try {
          const dmRes = await startDirectChat(uid);
          const cid = (dmRes as any).conversationId || (dmRes.data as any)?.conversationId;
          if (dmRes.success && cid) {
            targetConvIds.push(Number(cid));
          }
        } catch {
          // ignore single colleague failure
        }
      }

      if (targetConvIds.length === 0) {
        Alert.alert('Notice', 'Could not open selected colleague conversation.');
        return;
      }

      const res = await forwardChatMessageApi(forwardingMsg.id, targetConvIds);
      if (res.success) {
        const count =
          (res as any).forwardedMessages?.length ||
          (res.data as any)?.forwardedMessages?.length ||
          targetConvIds.length;
        setForwardingMsg(null);
        loadConversations({ silent: true });
        if (selectedConvId && targetConvIds.includes(Number(selectedConvId))) {
          loadMessages(selectedConvId, { silent: true });
        }
        Alert.alert(
          'Forwarded',
          `Forwarded to ${count} ${count === 1 ? 'conversation' : 'conversations'}.`
        );
      } else {
        Alert.alert('Notice', res.message || 'Failed to forward message');
      }
    } catch {
      Alert.alert('Error', 'Failed to forward message');
    } finally {
      setForwardingSubmitting(false);
    }
  };

  // Open Convert Message to Task Modal
  const handleOpenConvertToTask = (msg: ChatMessage) => {
    const rawText = (msg.announcement_title || msg.message_text || msg.file_name || '').trim();
    const defaultTitle =
      rawText.length > 80 ? `${rawText.slice(0, 77)}...` : rawText || 'Follow up from Chat';
    const convLabel = activeConversation
      ? getConvMeta(activeConversation).name
      : 'Chat';

    setTaskTargetMsg(msg);
    setTaskTitle(defaultTitle);
    setTaskDesc(
      `Created from ${convLabel} (${msg.sender_name || 'Colleague'}):\n\n${
        msg.message_text || msg.file_name || ''
      }`
    );
    setTaskPriority('medium');
    setTaskProjectId(
      activeConversation?.project_id ? Number(activeConversation.project_id) : null
    );
    setTaskAssigneeId(msg.sender_id ? Number(msg.sender_id) : null);

    if (directoryUsers.length === 0) {
      loadDirectory();
    }
    if (taskProjects.length === 0) {
      fetchProjects(undefined, activeCompanyId || undefined)
        .then((res) => {
          const list = (res as any).projects || res.data || [];
          if (res.success && Array.isArray(list)) {
            setTaskProjects(list);
          }
        })
        .catch(() => {});
    }
  };

  const handleSubmitConvertToTask = async () => {
    if (!taskTargetMsg) return;
    if (!taskTitle.trim()) {
      Alert.alert('Required', 'Task title is required');
      return;
    }

    setCreatingTaskFromMsg(true);
    try {
      const res = await createTaskApi(
        {
          title: taskTitle.trim(),
          description: taskDesc.trim(),
          priority: taskPriority || 'medium',
          status: 'todo',
          project_id: taskProjectId || null,
          assignees: taskAssigneeId ? [taskAssigneeId] : [],
        },
        activeCompanyId || undefined
      );
      if (res.success) {
        setTaskTargetMsg(null);
        Alert.alert('Success', 'Task created from chat message!');
      } else {
        Alert.alert('Notice', res.message || 'Could not create task');
      }
    } catch {
      Alert.alert('Error', 'Failed to create task');
    } finally {
      setCreatingTaskFromMsg(false);
    }
  };

  // Edit / Delete / Report Message
  const handleOpenEditMessage = (msg: ChatMessage) => {
    setEditingMsg(msg);
    setEditMessageDraft(msg.message_text || '');
  };

  const handleSaveEditMessage = async () => {
    if (!editingMsg) return;
    const trimmed = editMessageDraft.trim();
    if (!trimmed || trimmed === editingMsg.message_text) {
      setEditingMsg(null);
      return;
    }
    setSavingEdit(true);
    try {
      const res = await editChatMessage(editingMsg.id, trimmed);
      if (res.success) {
        setMessages((prev) =>
          prev.map((m) =>
            String(m.id) === String(editingMsg.id)
              ? { ...m, message_text: trimmed, is_edited: true }
              : m
          )
        );
        setEditingMsg(null);
      } else {
        Alert.alert('Notice', res.message || 'Failed to edit message');
      }
    } catch {
      Alert.alert('Error', 'Failed to edit message');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteMessage = (msg: ChatMessage) => {
    Alert.alert('Delete Message', 'Are you sure you want to delete this message?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            const res = await deleteChatMessage(msg.id);
            if (res.success) {
              setMessages((prev) =>
                prev.map((m) =>
                  String(m.id) === String(msg.id)
                    ? {
                        ...m,
                        is_deleted: true,
                        is_pinned: false,
                        message_text: 'This message was deleted',
                        file_url: undefined,
                        file_name: undefined,
                      }
                    : m
                )
              );
            } else {
              Alert.alert('Notice', res.message || 'Failed to delete message');
            }
          } catch {
            Alert.alert('Error', 'Failed to delete message');
          }
        },
      },
    ]);
  };

  const handleOpenReport = (msg: ChatMessage) => {
    setReportingMsg(msg);
    setReportReason('');
  };

  const handleSubmitReport = async () => {
    if (!reportingMsg) return;
    const reason = reportReason.trim();
    if (!reason) {
      Alert.alert('Required', 'Please enter a reason for reporting this message.');
      return;
    }
    setSubmittingReport(true);
    try {
      const res = await reportChatMessage(reportingMsg.id, reason);
      if (res.success) {
        setReportingMsg(null);
        Alert.alert('Reported', 'Report submitted to administrators for moderation review.');
      } else {
        Alert.alert('Notice', res.message || 'Failed to submit report');
      }
    } catch {
      Alert.alert('Error', 'Failed to submit report');
    } finally {
      setSubmittingReport(false);
    }
  };

  const pinnedMessages = useMemo(
    () => messages.filter((m) => Boolean(m.is_pinned) && !m.is_deleted),
    [messages]
  );

  const filteredThreadMessages = useMemo(() => {
    const q = threadSearchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        (m.message_text && m.message_text.toLowerCase().includes(q)) ||
        (m.sender_name && m.sender_name.toLowerCase().includes(q)) ||
        (m.file_name && m.file_name.toLowerCase().includes(q))
    );
  }, [messages, threadSearchQuery]);

  const sharedFilesInThread = useMemo(
    () => messages.filter((m) => !m.is_deleted && Boolean(m.file_url || m.file_name)),
    [messages]
  );

  const insertAtCursor = useCallback(
    (snippet: string) => {
      const next = messageText ? `${messageText}${snippet}` : snippet;
      syncComposerText(next);
    },
    [messageText, syncComposerText]
  );

  const applyRichFormat = useCallback(
    (type: 'code' | 'link') => {
      if (type === 'link') {
        setLinkLabel('');
        setLinkUrl('https://');
        setLinkModalOpen(true);
        return;
      }

      const next = messageText ? `${messageText} \`code\`` : '`code`';
      syncComposerText(next, true);
    },
    [messageText, syncComposerText]
  );

  const handleInsertRichLink = useCallback(() => {
    const cleanUrl = linkUrl.trim();
    const cleanLabel = linkLabel.trim() || cleanUrl;
    if (!cleanUrl || !/^https?:\/\/\S+/i.test(cleanUrl)) {
      Alert.alert('Invalid URL', 'Please enter a valid http:// or https:// link.');
      return;
    }
    const markdownLink = cleanLabel === cleanUrl ? cleanUrl : `[${cleanLabel}](${cleanUrl})`;
    const needsSpaceBefore = messageText.length > 0 && !/\s$/.test(messageText);
    const next = `${messageText}${needsSpaceBefore ? ' ' : ''}${markdownLink} `;
    syncComposerText(next, true);
    setLinkModalOpen(false);
    setLinkLabel('');
    setLinkUrl('https://');
  }, [linkUrl, linkLabel, messageText, syncComposerText]);

  const loadChannelParticipants = useCallback(async (convId: number) => {
    setLoadingParticipants(true);
    try {
      const res = await getChannelParticipantsApi(convId);
      const list = (res as any).participants || res.data?.participants || [];
      setChannelParticipants(Array.isArray(list) ? list : []);
    } catch {
      setChannelParticipants([]);
    } finally {
      setLoadingParticipants(false);
    }
  }, []);

  const openDetailsModal = useCallback(() => {
    if (!selectedConvId) return;
    setDetailsTab('INFO');
    setShowDetailsModal(true);
    if (activeConversation?.type !== 'DIRECT') {
      loadChannelParticipants(selectedConvId);
    }
  }, [selectedConvId, activeConversation?.type, loadChannelParticipants]);

  const handleToggleConvPreference = useCallback(
    async (field: 'is_pinned' | 'is_muted') => {
      if (!activeConversation || togglingPref) return;
      const nextVal = !Boolean(activeConversation[field]);
      setTogglingPref(true);
      try {
        const res = await updateConversationPreferencesApi(activeConversation.id, {
          [field]: nextVal,
        });
        if (res.success !== false) {
          setConversations((prev) =>
            prev.map((c) =>
              Number(c.id) === Number(activeConversation.id) ? { ...c, [field]: nextVal } : c
            )
          );
        }
      } catch {
        Alert.alert('Error', 'Could not update conversation preference.');
      } finally {
        setTogglingPref(false);
      }
    },
    [activeConversation, togglingPref]
  );

  const loadKbArticles = useCallback(async (queryText: string) => {
    setLoadingKb(true);
    try {
      const res = await searchKbArticlesApi({
        q: queryText.trim() || undefined,
        status: 'published',
        limit: 15,
      });
      const list = (res as any).articles || res.data?.articles || [];
      setKbArticles(Array.isArray(list) ? list : []);
    } catch {
      setKbArticles([]);
    } finally {
      setLoadingKb(false);
    }
  }, []);

  const openKbModal = useCallback(() => {
    setShowKbModal(true);
    loadKbArticles(kbSearchQuery);
  }, [kbSearchQuery, loadKbArticles]);

  const handleInsertKbArticle = useCallback(
    (article: KbArticle) => {
      const origin = getCurrentOriginSync();
      const articleUrl = `${origin}/knowledge-base/${article.id}`;
      const snippet = `📘 **${article.title}** — ${articleUrl}`;
      insertAtCursor(messageText.trim() ? `\n${snippet}` : snippet);
      setShowKbModal(false);
    },
    [insertAtCursor, messageText]
  );

  const renderFormattedMessageText = (rawText: string, isMe: boolean) => {
    const tokenRegex = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\[[^\]]+\]\(https?:\/\/[^)]+\)|https?:\/\/[^\s]+)/g;
    const parts = rawText.split(tokenRegex);
    return parts.map((part, idx) => {
      if (!part) return null;
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        return (
          <Text key={idx} style={{ fontWeight: '700' }}>
            {part.slice(2, -2)}
          </Text>
        );
      }
      if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
        return (
          <Text key={idx} style={{ fontStyle: 'italic' }}>
            {part.slice(1, -1)}
          </Text>
        );
      }
      if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
        return (
          <Text
            key={idx}
            style={[
              styles.inlineCodeText,
              isMe ? styles.inlineCodeTextMe : styles.inlineCodeTextOther,
            ]}
          >
            {` ${part.slice(1, -1)} `}
          </Text>
        );
      }
      const mdLink = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
      if (mdLink) {
        return (
          <Text
            key={idx}
            style={[styles.inlineLinkText, isMe ? styles.inlineLinkMe : styles.inlineLinkOther]}
            onPress={() => Linking.openURL(mdLink[2]).catch(() => {})}
          >
            {mdLink[1]}
          </Text>
        );
      }
      if (/^https?:\/\/\S+$/i.test(part)) {
        return (
          <Text
            key={idx}
            style={[styles.inlineLinkText, isMe ? styles.inlineLinkMe : styles.inlineLinkOther]}
            onPress={() => Linking.openURL(part).catch(() => {})}
          >
            {part}
          </Text>
        );
      }
      return <Text key={idx}>{part}</Text>;
    });
  };

  const scrollToMessage = (messageId: number) => {
    const idx = messages.findIndex((m) => Number(m.id) === Number(messageId));
    if (idx >= 0 && flatListRef.current) {
      try {
        flatListRef.current.scrollToIndex({ index: idx, animated: true, viewPosition: 0.4 });
      } catch {
        // fallback quiet
      }
    }
  };

  // Format time
  const formatTime = (iso?: string) => {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  // Handle Mention Select
  const handleSelectMention = (colleague: ChatDirectoryUser) => {
    const mentionTag = `@${colleague.name} `;
    const lastAt = messageText.lastIndexOf('@');
    const next =
      lastAt !== -1 ? messageText.slice(0, lastAt) + mentionTag : messageText + mentionTag;
    syncComposerText(next, true);
    setShowMentionDropdown(false);
  };

  // Filtered directory users
  const filteredUsers = useMemo(() => {
    if (!userSearchQuery.trim()) return directoryUsers;
    const q = userSearchQuery.toLowerCase().trim();
    return directoryUsers.filter(
      (u) =>
        (u.name && u.name.toLowerCase().includes(q)) ||
        (u.email && u.email.toLowerCase().includes(q)) ||
        (u.department_name && u.department_name.toLowerCase().includes(q))
    );
  }, [directoryUsers, userSearchQuery]);

  if (!canReadChat) {
    return (
      <NoPermissionView
        moduleName="Chat & Communication"
        headerTitle="Chat"
        onBackPress={() => {
          if (navigation.canGoBack()) {
            navigation.goBack();
          } else {
            navigation.navigate('HomeTab');
          }
        }}
      />
    );
  }

  return (
    <ScreenWrapper
      dark={false}
      edges={['left', 'right']}
      statusBarStyle="light-content"
      disableKeyboardAvoiding={true}
    >
      {/* ────────────────────────────────────────────────────────
          VIEW 1: ACTIVE THREAD VIEW (MESSAGES & COMPOSER)
      ──────────────────────────────────────────────────────── */}
      {selectedConvId && activeConversation ? (
        <KeyboardAvoidingView
          style={styles.threadContainer}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={0}
        >
          {/* Thread Header */}
          <View style={[styles.threadHeader, { paddingTop: safeThreadTop }]}>
            <TouchableOpacity
              style={styles.backButton}
              onPress={() => {
                setSelectedConvId(null);
                setShowPinnedStrip(false);
                setShowThreadSearch(false);
                setThreadSearchQuery('');
                setReplyingToMsg(null);
              }}
              activeOpacity={0.7}
            >
              <ArrowLeft size={20} color="#FFFFFF" />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.threadHeaderTitleTouch}
              onPress={openDetailsModal}
              activeOpacity={0.8}
            >
              <View style={styles.threadAvatarCircle}>
                {activeConversation.type === 'BROADCAST' ? (
                  <Megaphone size={16} color="#FFFFFF" />
                ) : activeConversation.type === 'GROUP' ? (
                  <Users size={16} color="#FFFFFF" />
                ) : (
                  <Text style={styles.threadAvatarText}>
                    {getConvMeta(activeConversation).initial}
                  </Text>
                )}
              </View>

              <View style={styles.threadHeaderInfo}>
                <Text style={styles.threadHeaderName} numberOfLines={1}>
                  {getConvMeta(activeConversation).name}
                </Text>
                <Text style={styles.threadHeaderSubtitle} numberOfLines={1}>
                  {getConvMeta(activeConversation).subtitle}
                </Text>
              </View>
            </TouchableOpacity>

            <View style={styles.threadHeaderActions}>
              {pinnedMessages.length > 0 && (
                <TouchableOpacity
                  style={[
                    styles.threadPinnedBtn,
                    showPinnedStrip && styles.threadPinnedBtnActive,
                  ]}
                  onPress={() => setShowPinnedStrip((prev) => !prev)}
                  activeOpacity={0.8}
                >
                  <Pin size={12} color={showPinnedStrip ? '#17365D' : '#FDE68A'} />
                  <Text
                    style={[
                      styles.threadPinnedBtnText,
                      showPinnedStrip && styles.threadPinnedBtnTextActive,
                    ]}
                  >
                    {pinnedMessages.length}
                  </Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={[
                  styles.threadHeaderIconBtn,
                  showThreadSearch && styles.threadHeaderIconBtnActive,
                ]}
                onPress={() => {
                  setShowThreadSearch((prev) => {
                    if (prev) setThreadSearchQuery('');
                    return !prev;
                  });
                }}
                activeOpacity={0.8}
                accessibilityLabel="Search Messages"
              >
                <Search size={16} color={showThreadSearch ? '#17365D' : '#FFFFFF'} />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.threadHeaderIconBtn}
                onPress={openDetailsModal}
                activeOpacity={0.8}
                accessibilityLabel="Chat Details"
              >
                <Info size={17} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </View>

          {/* Inline Search in Thread Bar */}
          {showThreadSearch && (
            <View style={styles.threadSearchBar}>
              <Search size={14} color="#64748B" />
              <TextInput
                style={styles.threadSearchInput}
                placeholder="Search messages, people, or files..."
                placeholderTextColor="#94A3B8"
                value={threadSearchQuery}
                onChangeText={setThreadSearchQuery}
                autoFocus
              />
              {threadSearchQuery.length > 0 && (
                <Text style={styles.threadSearchCount}>
                  {filteredThreadMessages.length}
                </Text>
              )}
              <TouchableOpacity
                onPress={() => {
                  setThreadSearchQuery('');
                  setShowThreadSearch(false);
                }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <X size={15} color="#64748B" />
              </TouchableOpacity>
            </View>
          )}

          {/* Pinned Messages Strip */}
          {showPinnedStrip && pinnedMessages.length > 0 && (
            <View style={styles.pinnedStripBox}>
              <View style={styles.pinnedStripHeader}>
                <Text style={styles.pinnedStripTitle}>
                  Pinned Messages ({pinnedMessages.length})
                </Text>
                <TouchableOpacity onPress={() => setShowPinnedStrip(false)}>
                  <Text style={styles.pinnedStripHideText}>Hide</Text>
                </TouchableOpacity>
              </View>
              <ScrollView style={styles.pinnedStripScroll} nestedScrollEnabled>
                {pinnedMessages.map((pm) => (
                  <TouchableOpacity
                    key={pm.id}
                    style={styles.pinnedStripRow}
                    onPress={() => scrollToMessage(pm.id)}
                    activeOpacity={0.75}
                  >
                    <Text style={styles.pinnedStripItemText} numberOfLines={1}>
                      <Text style={styles.pinnedStripSender}>
                        {pm.sender_name || 'Colleague'}:{' '}
                      </Text>
                      {pm.message_text || pm.file_name || 'Attachment'}
                    </Text>
                    <Text style={styles.pinnedStripJump}>Jump</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          {/* Messages FlatList */}
          <View style={styles.threadMessagesArea}>
            <DiagonalWatermarkOverlay
              enabled={watermarkEnabled}
              userName={user?.name || 'Authorized User'}
              userHandle={user?.username || ''}
              userId={user?.id || ''}
              userEmail={user?.email || ''}
              deviceId={deviceId}
              companyName={activeCompany?.name || 'Interlink'}
              contextRef={
                activeConversation
                  ? `Conv #${activeConversation.id} • ${getConvMeta(activeConversation).name}`
                  : 'Interlink Chat'
              }
            />
            {loadingMessages ? (
              <View style={[styles.centerLoading, styles.threadCenterLoading]}>
                <ActivityIndicator size="small" color="#17365D" />
                <Text style={styles.loadingText}>Loading messages...</Text>
              </View>
            ) : (
              <FlatList
                ref={flatListRef}
                style={styles.messagesFlatList}
                data={filteredThreadMessages}
                keyExtractor={(item) => String(item.id)}
                contentContainerStyle={[
                  styles.messagesListContent,
                  filteredThreadMessages.length === 0 && styles.messagesListEmptyContent,
                ]}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                onContentSizeChange={() => {
                  if (!threadSearchQuery.trim()) {
                    flatListRef.current?.scrollToEnd({ animated: false });
                  }
                }}
              renderItem={({ item }) => {
                const isMe = Number(item.sender_id) === Number(user?.id);
                const isBroadcast = item.is_announcement || activeConversation.type === 'BROADCAST';
                const isImg =
                  !item.is_deleted &&
                  Boolean(item.file_name || item.file_url) &&
                  isImageFile(item.file_name, item.file_mime);
                const isAudio =
                  !item.is_deleted &&
                  Boolean(item.file_name || item.file_url) &&
                  !isImg &&
                  isAudioFile(item.file_name, item.file_mime);
                const isDoc =
                  !item.is_deleted &&
                  Boolean(item.file_name || item.file_url) &&
                  !isImg &&
                  !isAudio;
                const msgMeta = parseMessageMetadata(item.metadata);
                const isRemovedParticipant =
                  activeConversation?.participant_status === 'REMOVED';

                return (
                  <View
                    style={[
                      styles.messageRow,
                      isMe ? styles.messageRowMe : styles.messageRowOther,
                    ]}
                  >
                    {!isMe && (
                      <View style={styles.msgAvatarBox}>
                        <Text style={styles.msgAvatarInitial}>
                          {(item.sender_name || 'U')[0].toUpperCase()}
                        </Text>
                      </View>
                    )}

                    <View
                      style={[
                        styles.messageColWrap,
                        isMe ? styles.messageColMe : styles.messageColOther,
                      ]}
                    >
                      <TouchableOpacity
                        activeOpacity={0.85}
                        onPress={() => {
                          if (!item.is_deleted && !isRemovedParticipant) {
                            setActionTargetMsg(item);
                          }
                        }}
                        delayLongPress={320}
                        onLongPress={() => {
                          if (!item.is_deleted && !isRemovedParticipant) {
                            setActionTargetMsg(item);
                          }
                        }}
                        style={[
                          styles.messageBubble,
                          isMe ? styles.bubbleMe : styles.bubbleOther,
                          isBroadcast && styles.bubbleBroadcast,
                          isDoc && styles.bubbleWithDoc,
                          isImg && styles.bubbleWithImage,
                        ]}
                      >
                        {!isMe && (
                          <Text style={styles.senderName}>{item.sender_name || 'Colleague'}</Text>
                        )}

                        {/* Forwarded Label matching frontend ChatPage.jsx */}
                        {msgMeta?.forwarded && (
                          <View style={styles.forwardedLabelRow}>
                            <Share2
                              size={10}
                              color={isMe ? '#E0F2FE' : '#94A3B8'}
                            />
                            <Text
                              style={[
                                styles.forwardedLabelText,
                                isMe ? styles.forwardedLabelMe : styles.forwardedLabelOther,
                              ]}
                            >
                              Forwarded
                              {msgMeta.forwarded_from_sender_name
                                ? ` from ${msgMeta.forwarded_from_sender_name}`
                                : ''}
                            </Text>
                          </View>
                        )}

                        {/* Quoted Reply Preview */}
                        {item.parent_message_id && (
                          <TouchableOpacity
                            activeOpacity={0.8}
                            onPress={() => scrollToMessage(Number(item.parent_message_id))}
                            style={[
                              styles.replyQuoteBox,
                              isMe ? styles.replyQuoteBoxMe : styles.replyQuoteBoxOther,
                            ]}
                          >
                            <View style={styles.replyQuoteSenderRow}>
                              <Reply
                                size={10}
                                color={isMe ? '#E0F2FE' : '#2878C7'}
                              />
                              <Text
                                style={[
                                  styles.replyQuoteSender,
                                  isMe ? styles.replyQuoteSenderMe : styles.replyQuoteSenderOther,
                                ]}
                              >
                                {item.parent_sender_name || 'Colleague'}
                              </Text>
                            </View>
                            <Text
                              numberOfLines={1}
                              style={[
                                styles.replyQuoteText,
                                isMe ? styles.replyQuoteTextMe : styles.replyQuoteTextOther,
                              ]}
                            >
                              {item.parent_is_deleted
                                ? 'Original message was deleted'
                                : item.parent_message_text ||
                                  (item.parent_file_name ? `📎 ${item.parent_file_name}` : 'Message')}
                            </Text>
                          </TouchableOpacity>
                        )}

                      {/* 1. If Image Attachment */}
                      {Boolean(item.file_name || item.file_url) && isImageFile(item.file_name, item.file_mime) && (() => {
                        const resolvedImageUrl = getFullFileUrl(item.file_url, item.id, 'preview');
                        const needsAuthHeaders =
                          isProtectedAttachmentUrl(item.file_url) ||
                          isProtectedAttachmentUrl(resolvedImageUrl);
                        const imageHeaders = needsAuthHeaders ? attachmentHeaders : undefined;
                        return (
                          <TouchableOpacity
                            activeOpacity={0.9}
                            style={styles.messageImageCard}
                            onPress={() =>
                              setSelectedPreviewImage({
                                url: resolvedImageUrl,
                                name: item.file_name || 'Image Preview',
                                headers: imageHeaders,
                              })
                            }
                          >
                            <ChatImageThumb
                              uri={resolvedImageUrl}
                              headers={imageHeaders}
                              style={styles.messageImageThumb}
                            />
                          </TouchableOpacity>
                        );
                      })()}

                      {/* 2. If Voice Note / Audio Attachment */}
                      {isAudio && (() => {
                        const isPlayingThis = playingAudioMsgId === Number(item.id);
                        const isActivelyPlaying = isPlayingThis && !isAudioPaused;
                        const progressRatio =
                          isPlayingThis && audioPlayDurationMs > 0
                            ? Math.min(1, audioPlayPositionMs / audioPlayDurationMs)
                            : 0;
                        return (
                          <View
                            style={[
                              styles.audioAttachmentCard,
                              isMe ? styles.audioAttachmentCardMe : styles.audioAttachmentCardOther,
                            ]}
                          >
                            <TouchableOpacity
                              style={[
                                styles.audioPlayBtn,
                                isMe ? styles.audioPlayBtnMe : styles.audioPlayBtnOther,
                              ]}
                              onPress={() => handleTogglePlayAudio(item)}
                              activeOpacity={0.8}
                              accessibilityLabel={isActivelyPlaying ? 'Pause voice note' : 'Play voice note'}
                            >
                              {isActivelyPlaying ? (
                                <Pause size={15} color={isMe ? '#2563EB' : '#FFFFFF'} />
                              ) : (
                                <Play size={15} color={isMe ? '#2563EB' : '#FFFFFF'} />
                              )}
                            </TouchableOpacity>
                            <View style={styles.audioMetaCol}>
                              <View style={styles.audioTitleRow}>
                                <Volume2 size={12} color={isMe ? '#E0F2FE' : '#2563EB'} />
                                <Text
                                  style={[
                                    styles.audioTitleText,
                                    isMe ? styles.audioTitleTextMe : styles.audioTitleTextOther,
                                  ]}
                                  numberOfLines={1}
                                >
                                  {item.file_name || 'Voice Note'}
                                </Text>
                              </View>
                              <View
                                style={[
                                  styles.audioProgressTrack,
                                  isMe ? styles.audioProgressTrackMe : styles.audioProgressTrackOther,
                                ]}
                              >
                                <View
                                  style={[
                                    styles.audioProgressFill,
                                    isMe ? styles.audioProgressFillMe : styles.audioProgressFillOther,
                                    { width: `${Math.round(progressRatio * 100)}%` },
                                  ]}
                                />
                              </View>
                              <Text
                                style={[
                                  styles.audioDurationText,
                                  isMe ? styles.audioDurationTextMe : styles.audioDurationTextOther,
                                ]}
                              >
                                {isPlayingThis && audioPlayDurationMs > 0
                                  ? `${formatAudioTime(audioPlayPositionMs, true)} / ${formatAudioTime(audioPlayDurationMs, true)}`
                                  : 'Tap play to listen'}
                              </Text>
                            </View>
                          </View>
                        );
                      })()}

                      {/* 3. If Document Attachment */}
                      {isDoc && (
                        <TouchableOpacity
                          activeOpacity={0.85}
                          style={[
                            styles.docAttachmentCard,
                            isMe ? styles.docAttachmentCardMe : styles.docAttachmentCardOther,
                          ]}
                          onPress={() => setSelectedPreviewDoc(item)}
                        >
                          <View
                            style={[
                              styles.docIconCircle,
                              isMe ? styles.docIconCircleMe : styles.docIconCircleOther,
                            ]}
                          >
                            <FileText size={20} color={isMe ? '#FFFFFF' : '#2563EB'} />
                          </View>
                          <View style={styles.docInfoContainer}>
                            <Text
                              style={[
                                styles.docTitleText,
                                isMe ? styles.docTitleTextMe : styles.docTitleTextOther,
                              ]}
                              numberOfLines={1}
                              ellipsizeMode="middle"
                            >
                              {(() => {
                                try {
                                  return decodeURIComponent(item.file_name || item.file_url?.split('/').pop() || 'Document');
                                } catch {
                                  return item.file_name || 'Document';
                                }
                              })()}
                            </Text>
                            <Text
                              style={[
                                styles.docSubtitleText,
                                isMe ? styles.docSubtitleTextMe : styles.docSubtitleTextOther,
                              ]}
                              numberOfLines={1}
                            >
                              {item.file_size
                                ? item.file_size > 1024 * 1024
                                  ? `${(item.file_size / (1024 * 1024)).toFixed(1)} MB`
                                  : `${(item.file_size / 1024).toFixed(1)} KB`
                                : 'Document'}
                            </Text>
                          </View>
                          <View
                            style={[
                              styles.docActionIconBox,
                              isMe ? styles.docActionIconBoxMe : styles.docActionIconBoxOther,
                            ]}
                          >
                            <Eye size={15} color={isMe ? '#FFFFFF' : '#2563EB'} />
                          </View>
                        </TouchableOpacity>
                      )}

                      {item.is_deleted ? (
                        <Text
                          style={[
                            styles.deletedMessageText,
                            isMe ? styles.msgTimeTextMe : styles.msgTimeTextOther,
                          ]}
                        >
                          This message was deleted
                        </Text>
                      ) : item.message_text ? (
                        <Text
                          style={[
                            styles.messageText,
                            (isDoc || isImg) && styles.messageTextWithAttachment,
                            isMe ? styles.messageTextMe : styles.messageTextOther,
                          ]}
                        >
                          {renderFormattedMessageText(item.message_text, isMe)}
                        </Text>
                      ) : null}

                      {/* Message Footer: Pin, Edited, Timestamp & Read checkmark */}
                      <View style={styles.msgFooterRow}>
                        {item.is_pinned && !item.is_deleted && (
                          <Pin
                            size={10}
                            color={isMe ? '#FDE68A' : '#D97706'}
                            style={styles.msgPinIndicator}
                          />
                        )}
                        {item.is_edited && !item.is_deleted && (
                          <Text
                            style={[
                              styles.msgEditedTag,
                              isMe ? styles.msgTimeTextMe : styles.msgTimeTextOther,
                            ]}
                          >
                            (edited)
                          </Text>
                        )}
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.msgTimeText,
                            isMe ? styles.msgTimeTextMe : styles.msgTimeTextOther,
                          ]}
                        >
                          {formatTime(item.created_at)}
                        </Text>
                        {isMe && (
                          <CheckCheck size={13} color="#93C5FD" style={styles.msgCheckIcon} />
                        )}
                      </View>

                      {/* Reactions Pill Row */}
                      {(() => {
                        const reactionList = normalizeReactions(item.reactions);
                        if (reactionList.length === 0 || item.is_deleted) return null;
                        return (
                          <View style={styles.reactionsRow}>
                            {reactionList.map((r, rIdx) => {
                              const reactedByMe = r.users.includes(Number(user?.id));
                              return (
                                <TouchableOpacity
                                  key={`${r.emoji}-${rIdx}`}
                                  style={[
                                    styles.reactionPill,
                                    reactedByMe && styles.reactionPillActive,
                                  ]}
                                  onPress={() => handleReaction(item.id, r.emoji)}
                                >
                                  <Text style={styles.reactionEmojiText}>{r.emoji}</Text>
                                  <Text
                                    style={[
                                      styles.reactionCountText,
                                      reactedByMe && styles.reactionCountTextActive,
                                    ]}
                                  >
                                    {r.count}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        );
                      })()}
                    </TouchableOpacity>
                    </View>
                  </View>
                );
              }}
                ListEmptyComponent={
                  <View style={styles.emptyMessagesBox}>
                    <MessageSquare size={32} color="#CBD5E1" />
                    <Text style={styles.emptyMessagesTitle}>Start the discussion</Text>
                    <Text style={styles.emptyMessagesSubtitle}>
                      Send a message to kick off this communication thread.
                    </Text>
                  </View>
                }
              />
            )}
          </View>

          {/* Announcement Mode Form Fields (Title & Expiry Date) */}
          {isAnnouncementMode && (
            <View style={styles.announcementComposerBox}>
              <View style={styles.announcementHeaderRow}>
                <View style={styles.announcementTag}>
                  <Megaphone size={12} color="#B45309" />
                  <Text style={styles.announcementTagText}>Official Announcement Composer</Text>
                </View>
                <TouchableOpacity onPress={() => setIsAnnouncementMode(false)}>
                  <X size={15} color="#92400E" />
                </TouchableOpacity>
              </View>

              <TextInput
                style={styles.announcementInput}
                placeholder="Announcement Headline / Title (required)..."
                placeholderTextColor="#A1A1AA"
                value={announcementTitle}
                onChangeText={setAnnouncementTitle}
              />

              <TextInput
                style={styles.announcementInput}
                placeholder="Expiry Date (optional: YYYY-MM-DD)..."
                placeholderTextColor="#A1A1AA"
                value={announcementExpiry}
                onChangeText={setAnnouncementExpiry}
              />
            </View>
          )}

          {/* Replying To Preview Banner */}
          {replyingToMsg && (
            <View style={styles.replyingBanner}>
              <Reply size={14} color="#2878C7" />
              <View style={styles.replyingBannerTextCol}>
                <Text style={styles.replyingBannerTitle} numberOfLines={1}>
                  Replying to {replyingToMsg.sender_name || 'Colleague'}
                </Text>
                <Text style={styles.replyingBannerSub} numberOfLines={1}>
                  {replyingToMsg.message_text ||
                    (replyingToMsg.file_name ? `📎 ${replyingToMsg.file_name}` : 'Message')}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setReplyingToMsg(null)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <X size={15} color="#64748B" />
              </TouchableOpacity>
            </View>
          )}

          {/* Attached File Preview Pill */}
          {selectedFile && (
            <View style={styles.selectedFilePill}>
              {isImageFile(selectedFile.name, selectedFile.type) ? (
                <ImageIcon size={14} color="#2563EB" />
              ) : isAudioFile(selectedFile.name, selectedFile.type) ? (
                <Mic size={14} color="#E11D48" />
              ) : (
                <FileText size={14} color="#059669" />
              )}
              <Text style={styles.selectedFileName} numberOfLines={1}>
                {selectedFile.name}
              </Text>
              <TouchableOpacity
                onPress={() => setSelectedFile(null)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <X size={14} color="#64748B" />
              </TouchableOpacity>
            </View>
          )}

          {/* Mention Candidates Dropdown Popover */}
          {showMentionDropdown && mentionCandidates.length > 0 && (
            <View style={styles.mentionDropdown}>
              <View style={styles.mentionHeaderRow}>
                <Text style={styles.mentionHeaderTitle}>Tag Colleague (@)</Text>
                <TouchableOpacity
                  style={styles.mentionCloseBtn}
                  onPress={() => setShowMentionDropdown(false)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <X size={14} color="#64748B" />
                </TouchableOpacity>
              </View>
              <ScrollView
                style={styles.mentionScrollList}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled={true}
                showsVerticalScrollIndicator={true}
              >
                {mentionCandidates.map((c, idx) => (
                  <TouchableOpacity
                    key={c.id}
                    style={[
                      styles.mentionItemRow,
                      idx === mentionCandidates.length - 1 && styles.mentionItemRowLast,
                    ]}
                    onPress={() => handleSelectMention(c)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.mentionAvatar}>
                      <Text style={styles.mentionAvatarText}>
                        {(c.name || 'U')[0].toUpperCase()}
                      </Text>
                    </View>
                    <View style={styles.mentionCol}>
                      <Text style={styles.mentionName} numberOfLines={1}>
                        {c.name}
                      </Text>
                      <Text style={styles.mentionSub} numberOfLines={1}>
                        {c.department_name || c.role || 'Member'}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}
          {/* Emoji Tray Popover */}
          {showEmojiPicker && (
            <View style={styles.emojiTray}>
              {EMOJI_TRAY.map((em) => (
                <TouchableOpacity
                  key={em}
                  style={styles.emojiTrayItem}
                  onPress={() => {
                    insertAtCursor(em);
                    setShowEmojiPicker(false);
                  }}
                >
                  <Text style={styles.emojiTrayText}>{em}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* Message Composer Toolbar & Text Input Field */}
          <View
            style={[
              styles.composerContainer,
              {
                paddingBottom: isKeyboardVisible
                  ? 8
                  : Math.max(insets.bottom, Platform.OS === 'ios' ? 20 : 10),
              },
            ]}
          >
            {/* Expandable Composer Tools Bar (shown when + is clicked, or while active) */}
            {(showComposerTools || isAnnouncementMode || isRecordingAudio) && (
              <View style={styles.composerFormatBar}>
                {showComposerTools && (
                  <>
                    {chatPerms?.allow_file_sharing !== false && (
                      <TouchableOpacity
                        style={styles.formatPillBtn}
                        onPress={() => {
                          setShowComposerTools(false);
                          setIsAttachmentModalOpen(true);
                        }}
                        accessibilityLabel="Attach Document or Image"
                      >
                        <Paperclip size={16} color="#475569" />
                      </TouchableOpacity>
                    )}

                    {chatPerms?.allow_file_sharing !== false && (
                      <TouchableOpacity
                        style={[
                          styles.formatPillBtn,
                          isRecordingAudio && styles.composerActionBtnVoiceActive,
                        ]}
                        onPress={handleToggleVoiceRecording}
                        accessibilityLabel={isRecordingAudio ? 'Stop voice note recording' : 'Record voice note'}
                      >
                        {isRecordingAudio ? (
                          <Square size={14} color="#E11D48" fill="#E11D48" />
                        ) : (
                          <Mic size={16} color="#475569" />
                        )}
                      </TouchableOpacity>
                    )}

                    {(isAdmin ||
                      activeConversation?.user_role === 'ADMIN' ||
                      activeConversation?.type === 'BROADCAST') && (
                      <TouchableOpacity
                        style={[styles.formatPillBtn, isAnnouncementMode && styles.formatPillBtnWarn]}
                        onPress={() => setIsAnnouncementMode(!isAnnouncementMode)}
                        accessibilityLabel="Official Announcement Mode"
                      >
                        <Megaphone
                          size={16}
                          color={isAnnouncementMode ? '#B45309' : '#475569'}
                        />
                      </TouchableOpacity>
                    )}

                    {canUseKnowledgeBase && (
                      <TouchableOpacity
                        style={[styles.formatPillBtn, showKbModal && styles.formatPillBtnActive]}
                        onPress={() => {
                          setShowComposerTools(false);
                          openKbModal();
                        }}
                        accessibilityLabel="Search Knowledge Base"
                      >
                        <BookOpen size={16} color={showKbModal ? '#17365D' : '#475569'} />
                      </TouchableOpacity>
                    )}

                    <TouchableOpacity
                      style={[
                        styles.formatPillBtn,
                        showMentionDropdown && styles.formatPillBtnActive,
                      ]}
                      onPress={() => {
                        if (showMentionDropdown) {
                          setShowMentionDropdown(false);
                          return;
                        }
                        if (directoryUsers.length === 0) {
                          loadDirectory();
                        }
                        const next =
                          messageText.endsWith(' ') || !messageText
                            ? `${messageText}@`
                            : `${messageText} @`;
                        syncComposerText(next, true);
                        setShowMentionDropdown(true);
                        setMentionQuery('');
                      }}
                      accessibilityLabel="Tag Colleague"
                    >
                      <AtSign size={16} color={showMentionDropdown ? '#2563EB' : '#475569'} />
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.formatPillBtn, showEmojiPicker && styles.formatPillBtnWarn]}
                      onPress={() => setShowEmojiPicker(!showEmojiPicker)}
                      accessibilityLabel="Insert Emoji"
                    >
                      <Smile size={16} color={showEmojiPicker ? '#D97706' : '#475569'} />
                    </TouchableOpacity>

                    <View style={styles.formatBarDivider} />

                    <RichToolbar
                      key={`rich-toolbar-${selectedConvId}`}
                      editor={richEditorRef as any}
                      getEditor={() => richEditorRef.current as any}
                      actions={[actions.setBold, actions.setItalic]}
                      iconSize={15}
                      iconGap={10}
                      iconTint="#475569"
                      selectedIconTint="#2563EB"
                      style={styles.richToolbarLeft}
                      unselectedButtonStyle={styles.richToolbarBtn}
                      selectedButtonStyle={styles.richToolbarBtnSelected}
                      iconMap={{
                        [actions.setBold]: ({ tintColor }: { tintColor: string }) => (
                          <Bold size={15} color={tintColor} strokeWidth={2.4} />
                        ),
                        [actions.setItalic]: ({ tintColor }: { tintColor: string }) => (
                          <Italic size={15} color={tintColor} strokeWidth={2.2} />
                        ),
                      }}
                    />

                    <TouchableOpacity
                      style={styles.formatPillBtn}
                      onPress={() => applyRichFormat('code')}
                      accessibilityLabel="Inline Code"
                    >
                      <Code size={15} color="#475569" strokeWidth={2.2} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.formatPillBtn}
                      onPress={() => applyRichFormat('link')}
                      accessibilityLabel="Insert Link"
                    >
                      <Link2 size={15} color="#475569" strokeWidth={2.2} />
                    </TouchableOpacity>
                  </>
                )}
                {isAnnouncementMode && (
                  <>
                    {showComposerTools && <View style={styles.formatBarDivider} />}
                    <Text style={styles.formatAnnouncementPill}>Announcement</Text>
                  </>
                )}
                {isRecordingAudio && (
                  <>
                    {(showComposerTools || isAnnouncementMode) && (
                      <View style={styles.formatBarDivider} />
                    )}
                    <Text style={styles.formatVoiceListeningPill}>
                      Recording {formatAudioTime(recordingSeconds)}
                    </Text>
                  </>
                )}
              </View>
            )}

            <View style={styles.composerBar}>
              {/* Left Side: Only + Toggle Button (+ Stop shortcut while recording) */}
              <View style={styles.composerLeftIcons}>
                <TouchableOpacity
                  style={[
                    styles.composerToggleBtn,
                    showComposerTools && styles.composerToggleBtnActive,
                  ]}
                  onPress={() => setShowComposerTools((prev) => !prev)}
                  hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                  accessibilityLabel={showComposerTools ? 'Hide chat tools' : 'Show chat tools'}
                >
                  {showComposerTools ? (
                    <X size={17} color="#17365D" strokeWidth={2.3} />
                  ) : (
                    <Plus size={18} color="#475569" strokeWidth={2.3} />
                  )}
                </TouchableOpacity>

                {isRecordingAudio && !showComposerTools && (
                  <TouchableOpacity
                    style={[styles.composerActionBtn, styles.composerActionBtnVoiceActive]}
                    onPress={handleToggleVoiceRecording}
                    hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
                    accessibilityLabel="Stop voice recording"
                  >
                    <Square size={14} color="#E11D48" fill="#E11D48" />
                  </TouchableOpacity>
                )}
              </View>

              {/* Main Chat Rich Text Input Field (Bold & Italic WYSIWYG) */}
              <View style={styles.composerInputWrap}>
                <ScrollView
                  style={styles.composerInputScroll}
                  nestedScrollEnabled
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                >
                  <RichEditor
                    key={`rich-editor-${selectedConvId}`}
                    ref={richEditorRef}
                    placeholder="Type here.."
                    useContainer={true}
                    initialHeight={36}
                    firstFocusEnd={true}
                    editorStyle={{
                      backgroundColor: 'transparent',
                      color: '#0F172A',
                      placeholderColor: '#94A3B8',
                      contentCSSText:
                        'font-size: 13px; line-height: 18px; padding: 8px 6px; min-height: 20px;',
                    }}
                    onChange={(html) => {
                      const val = htmlToChatMarkdown(html);
                      setMessageText(val);
                      const lastAt = val.lastIndexOf('@');
                      if (lastAt !== -1 && lastAt >= val.length - 15) {
                        setShowMentionDropdown(true);
                        setMentionQuery(val.slice(lastAt + 1));
                      } else {
                        setShowMentionDropdown(false);
                      }
                    }}
                  />
                </ScrollView>
              </View>

              {/* Send Button */}
              <TouchableOpacity
                style={[
                  styles.sendBtn,
                  (!messageText.trim() && !selectedFile) && styles.sendBtnDisabled,
                ]}
                onPress={handleSendMessage}
                disabled={sending || (!messageText.trim() && !selectedFile)}
                activeOpacity={0.8}
              >
                {sending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Send size={16} color="#FFFFFF" strokeWidth={2.5} />
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      ) : (
        /* ────────────────────────────────────────────────────────
            VIEW 2: CONVERSATIONS ROSTER LIST VIEW
        ──────────────────────────────────────────────────────── */
        <>
          {/* Curved App Header */}
          <AppHeader
            title="Chat"
            showBack={false}
            backgroundColor={theme.colors.primary}
            curveRadius={65}
          />

          {/* Search Box & Quick New Communication Button */}
          <View style={styles.searchContainer}>
            <View style={styles.searchRow}>
              <View style={styles.searchInner}>
                <Search size={16} color="#94A3B8" />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search chats, colleagues, or messages..."
                  placeholderTextColor="#94A3B8"
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                />
                {searchQuery.length > 0 && (
                  <TouchableOpacity onPress={() => setSearchQuery('')}>
                    <X size={15} color="#94A3B8" />
                  </TouchableOpacity>
                )}
              </View>

              {/* + Icon Button on the Right Side of Search Input */}
              <TouchableOpacity
                style={styles.searchAddBtn}
                onPress={() => setIsNewMenuOpen(true)}
                activeOpacity={0.8}
                accessibilityLabel="New Chat or Group"
              >
                <Plus size={20} color="#FFFFFF" strokeWidth={2.5} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Filter Categories Horizontal Bar */}
          <View style={styles.filterBar}>
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'DIRECT', label: 'Direct' },
                { id: 'GROUP', label: 'Groups' },
                { id: 'BROADCAST', label: 'Broadcasts' },
                { id: 'UNREAD', label: 'Unread', count: totalUnreadCount },
              ] as const
            ).map((tab) => {
              const isActive = filterCategory === tab.id;
              return (
                <TouchableOpacity
                  key={tab.id}
                  style={[styles.filterPill, isActive && styles.filterPillActive]}
                  onPress={() => setFilterCategory(tab.id)}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      styles.filterPillText,
                      isActive && styles.filterPillTextActive,
                    ]}
                  >
                    {tab.label}
                  </Text>
                  {Boolean((tab as any).count && (tab as any).count > 0) && (
                    <View style={styles.filterPillBadge}>
                      <Text style={styles.filterPillBadgeText}>{(tab as any).count}</Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Conversations List */}
          {loadingConversations && !refreshing ? (
            <View style={styles.centerLoading}>
              <ActivityIndicator size="large" color="#17365D" />
              <Text style={styles.loadingText}>Loading conversations...</Text>
            </View>
          ) : (
            <FlatList
              data={filteredConversations}
              keyExtractor={(item) => String(item.id)}
              contentContainerStyle={styles.convListContent}
              showsVerticalScrollIndicator={false}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  colors={['#17365D']}
                  tintColor="#17365D"
                />
              }
              renderItem={({ item }) => {
                const meta = getConvMeta(item);
                const hasUnread = (Number(item.unread_count) || 0) > 0;

                return (
                  <TouchableOpacity
                    style={[styles.convItemCard, hasUnread && styles.convItemUnread]}
                    onPress={() => openConversation(item.id)}
                    activeOpacity={0.7}
                  >
                    {/* Avatar */}
                    <View style={styles.convAvatarCircle}>
                      <Text style={styles.convAvatarText}>{meta.initial}</Text>
                    </View>

                    {/* Middle Info */}
                    <View style={styles.convMiddleCol}>
                      <View style={styles.convTitleRow}>
                        <Text style={styles.convName} numberOfLines={1}>
                          {meta.name}
                        </Text>
                        <Text style={styles.convTimeText}>
                          {formatTime(item.last_message_time || item.updated_at)}
                        </Text>
                      </View>

                      <View style={styles.convSnippetRow}>
                        <Text
                          style={[
                            styles.convSnippetText,
                            hasUnread && styles.convSnippetUnread,
                          ]}
                          numberOfLines={1}
                        >
                          {item.last_message_sender_name
                            ? `${item.last_message_sender_name}: `
                            : ''}
                          {item.last_message_text || 'No messages yet'}
                        </Text>

                        {hasUnread && (
                          <View style={styles.unreadCounterBadge}>
                            <Text style={styles.unreadCounterText}>
                              {item.unread_count}
                            </Text>
                          </View>
                        )}
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              }}
              ListEmptyComponent={
                <View style={styles.emptyConvBox}>
                  <MessageSquare size={36} color="#94A3B8" />
                  <Text style={styles.emptyConvTitle}>
                    {filterCategory === 'GROUP'
                      ? 'No group channels found'
                      : filterCategory === 'DIRECT'
                      ? 'No direct chats found'
                      : filterCategory === 'BROADCAST'
                      ? 'No announcement channels found'
                      : 'No conversations found'}
                  </Text>
                  <Text style={styles.emptyConvSubtitle}>
                    {filterCategory === 'GROUP'
                      ? 'Create a group channel to collaborate with multiple team members.'
                      : filterCategory === 'DIRECT'
                      ? 'Start a private 1-on-1 direct chat with any colleague.'
                      : filterCategory === 'BROADCAST'
                      ? 'No official broadcast channels found.'
                      : 'Tap "+" at the top right to start messaging or create a channel.'}
                  </Text>
                  {filterCategory === 'GROUP' ? (
                    <TouchableOpacity
                      style={styles.emptyStartBtn}
                      onPress={() => {
                        loadDirectory();
                        setIsGroupModalOpen(true);
                      }}
                    >
                      <Users size={14} color="#FFFFFF" />
                      <Text style={styles.emptyStartBtnText}>Create Group Channel</Text>
                    </TouchableOpacity>
                  ) : filterCategory === 'BROADCAST' ? (
                    <TouchableOpacity
                      style={styles.emptyStartBtn}
                      onPress={() => {
                        loadDirectory();
                        setIsBroadcastModalOpen(true);
                      }}
                    >
                      <Megaphone size={14} color="#FFFFFF" />
                      <Text style={styles.emptyStartBtnText}>New Announcement Channel</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={styles.emptyStartBtn}
                      onPress={() => {
                        loadDirectory();
                        setIsDirectModalOpen(true);
                      }}
                    >
                      <UserPlus size={14} color="#FFFFFF" />
                      <Text style={styles.emptyStartBtnText}>Start Direct Chat</Text>
                    </TouchableOpacity>
                  )}
                </View>
              }
            />
          )}
        </>
      )}

      {/* ────────────────────────────────────────────────────────
          ACTION MENU MODAL (NEW CHAT / GROUP / BROADCAST)
      ──────────────────────────────────────────────────────── */}
      <Modal
        visible={isNewMenuOpen}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsNewMenuOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setIsNewMenuOpen(false)}
        >
          <View
            style={[
              styles.actionSheet,
              {
                paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 28 : 20) + 16,
              },
            ]}
          >
            <Text style={styles.actionSheetTitle}>Start New Communication</Text>

            {/* Direct Message Option */}
            <TouchableOpacity
              style={styles.actionSheetItem}
              onPress={() => {
                setIsNewMenuOpen(false);
                loadDirectory();
                setIsDirectModalOpen(true);
              }}
            >
              <View style={[styles.actionIconWrap, styles.actionIconBlue]}>
                <UserPlus size={18} color="#2563EB" />
              </View>
              <View style={styles.actionItemTextCol}>
                <Text style={styles.actionItemTitle}>Direct</Text>
                <Text style={styles.actionItemDesc}>1-on-1 private messaging with a colleague</Text>
              </View>
            </TouchableOpacity>

            {/* Channel / Group Option */}
            <TouchableOpacity
              style={styles.actionSheetItem}
              onPress={() => {
                setIsNewMenuOpen(false);
                loadDirectory();
                setIsGroupModalOpen(true);
              }}
            >
              <View style={[styles.actionIconWrap, styles.actionIconPurple]}>
                <Users size={18} color="#7C3AED" />
              </View>
              <View style={styles.actionItemTextCol}>
                <Text style={styles.actionItemTitle}>Create Group</Text>
                <Text style={styles.actionItemDesc}>Team collaboration with multiple members</Text>
              </View>
            </TouchableOpacity>

            {/* Broadcast Option */}
            <TouchableOpacity
              style={styles.actionSheetItem}
              onPress={() => {
                setIsNewMenuOpen(false);
                loadDirectory();
                setIsBroadcastModalOpen(true);
              }}
            >
              <View style={[styles.actionIconWrap, styles.actionIconAmber]}>
                <Megaphone size={18} color="#D97706" />
              </View>
              <View style={styles.actionItemTextCol}>
                <Text style={styles.actionItemTitle}>New Announcement Channel</Text>
                <Text style={styles.actionItemDesc}>Official announcements to department or company</Text>
              </View>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ────────────────────────────────────────────────────────
          MODAL: NEW DIRECT CHAT (DIRECTORFY)
      ──────────────────────────────────────────────────────── */}
      <Modal
        visible={isDirectModalOpen}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setIsDirectModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalHeaderTitle}>Start Direct Chat</Text>
              <TouchableOpacity onPress={() => setIsDirectModalOpen(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            {/* Search Directory Users */}
            <View style={styles.modalSearchBox}>
              <Search size={15} color="#94A3B8" />
              <TextInput
                style={styles.modalSearchInput}
                placeholder="Search colleagues..."
                placeholderTextColor="#94A3B8"
                value={userSearchQuery}
                onChangeText={setUserSearchQuery}
              />
            </View>

            {loadingDirectory ? (
              <View style={styles.modalLoadingBox}>
                <ActivityIndicator size="small" color="#2563EB" />
                <Text style={styles.modalLoadingText}>Loading colleagues...</Text>
              </View>
            ) : (
              <FlatList
                data={filteredUsers.filter((u) => u.id !== user?.id)}
                keyExtractor={(item) => String(item.id)}
                style={styles.modalListHeight380}
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={styles.userDirectoryRow}
                    onPress={() => handleStartDirect(item)}
                  >
                    <View style={styles.userDirAvatar}>
                      <Text style={styles.userDirAvatarText}>
                        {(item.name || 'U')[0].toUpperCase()}
                      </Text>
                    </View>
                    <View style={styles.userDirInfo}>
                      <Text style={styles.userDirName}>{item.name}</Text>
                      <Text style={styles.userDirSub}>
                        {item.department_name || item.role || 'Member'}
                      </Text>
                    </View>
                    <ChevronRight size={14} color="#94A3B8" />
                  </TouchableOpacity>
                )}
                ListEmptyComponent={
                  <View style={styles.emptyBox}>
                    <Text style={styles.emptyTitle}>No colleagues found</Text>
                  </View>
                }
              />
            )}
          </View>
        </View>
      </Modal>

      {/* ────────────────────────────────────────────────────────
          MODAL: NEW GROUP / CHANNEL
      ──────────────────────────────────────────────────────── */}
      <Modal
        visible={isGroupModalOpen}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setIsGroupModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalHeaderTitle}>Create New Channel</Text>
              <TouchableOpacity onPress={() => setIsGroupModalOpen(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalScrollHeight420} showsVerticalScrollIndicator={false}>
              <Text style={styles.formLabel}>Channel Name *</Text>
              <TextInput
                style={styles.formInput}
                placeholder="e.g. Project Architecture Sync"
                placeholderTextColor="#94A3B8"
                value={groupTitle}
                onChangeText={setGroupTitle}
              />

              <Text style={styles.formLabelSpaced}>Description</Text>
              <TextInput
                style={styles.formInputMultiline}
                placeholder="Brief purpose of this team channel..."
                placeholderTextColor="#94A3B8"
                value={groupDescription}
                onChangeText={setGroupDescription}
                multiline
                numberOfLines={2}
              />

              <View style={styles.toggleRow}>
                <Text style={styles.toggleLabel}>Admins Only Can Post</Text>
                <Switch
                  value={groupIsAdminOnly}
                  onValueChange={setGroupIsAdminOnly}
                  trackColor={{ false: '#CBD5E1', true: '#2878C7' }}
                />
              </View>

              <Text style={styles.formLabelSpaced}>
                Select Members ({groupSelectedMembers.length} selected)
              </Text>
              <View style={styles.memberSelectionContainer}>
                {directoryUsers
                  .filter((u) => u.id !== user?.id)
                  .map((u) => {
                    const isSelected = groupSelectedMembers.includes(u.id);
                    return (
                      <TouchableOpacity
                        key={u.id}
                        style={[
                          styles.memberCheckRow,
                          isSelected && styles.memberCheckRowSelected,
                        ]}
                        onPress={() => {
                          setGroupSelectedMembers((prev) =>
                            isSelected ? prev.filter((id) => id !== u.id) : [...prev, u.id]
                          );
                        }}
                      >
                        <View
                          style={[
                            styles.checkboxBox,
                            isSelected && styles.checkboxBoxActive,
                          ]}
                        >
                          {isSelected && <Text style={styles.whiteCheckMark}>✓</Text>}
                        </View>
                        <View style={styles.memberCheckInfo}>
                          <Text style={styles.memberCheckName}>{u.name}</Text>
                          <Text style={styles.memberCheckDept}>
                            {u.department_name || u.role || 'Member'}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
              </View>

              <TouchableOpacity
                style={[
                  styles.modalSubmitBtn,
                  creatingGroup && styles.btnDisabled,
                ]}
                onPress={handleCreateGroup}
                disabled={creatingGroup}
              >
                {creatingGroup ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalSubmitBtnText}>Create Channel</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ────────────────────────────────────────────────────────
          MODAL: NEW BROADCAST CHANNEL
      ──────────────────────────────────────────────────────── */}
      <Modal
        visible={isBroadcastModalOpen}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setIsBroadcastModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalHeaderTitle}>New Broadcast Channel</Text>
              <TouchableOpacity onPress={() => setIsBroadcastModalOpen(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalScrollHeight400} showsVerticalScrollIndicator={false}>
              <Text style={styles.formLabel}>Broadcast Title *</Text>
              <TextInput
                style={styles.formInput}
                placeholder="e.g. Executive & HR Announcements"
                placeholderTextColor="#94A3B8"
                value={broadcastTitle}
                onChangeText={setBroadcastTitle}
              />

              <Text style={styles.formLabelSpaced}>Description</Text>
              <TextInput
                style={styles.formInputMultiline}
                placeholder="Purpose of announcements..."
                placeholderTextColor="#94A3B8"
                value={broadcastDescription}
                onChangeText={setBroadcastDescription}
                multiline
                numberOfLines={2}
              />

              <Text style={styles.formLabelSpaced}>Broadcast Scope</Text>
              <View style={styles.priorityPillRow}>
                {[
                  { id: 'COMPANY_UPDATE', label: 'Company Wide' },
                  { id: 'URGENT_NOTICE', label: 'Urgent Notice' },
                  { id: 'POLICY_ALERT', label: 'Policy Alert' },
                ].map((p) => (
                  <TouchableOpacity
                    key={p.id}
                    style={[
                      styles.priorityPill,
                      broadcastPriority === p.id && styles.priorityPillActive,
                    ]}
                    onPress={() => setBroadcastPriority(p.id)}
                  >
                    <Text
                      style={[
                        styles.priorityPillText,
                        broadcastPriority === p.id && styles.priorityPillTextActive,
                      ]}
                    >
                      {p.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.formLabelSpaced}>Target Department</Text>
              <View style={styles.deptPillsWrap}>
                <TouchableOpacity
                  style={[
                    styles.deptPill,
                    broadcastTargetDept === '' && styles.deptPillActive,
                  ]}
                  onPress={() => setBroadcastTargetDept('')}
                >
                  <Text
                    style={[
                      styles.deptPillText,
                      broadcastTargetDept === '' && styles.deptPillTextActive,
                    ]}
                  >
                    All Company
                  </Text>
                </TouchableOpacity>
                {departments.map((dept) => (
                  <TouchableOpacity
                    key={dept.id}
                    style={[
                      styles.deptPill,
                      broadcastTargetDept === String(dept.id) && styles.deptPillActive,
                    ]}
                    onPress={() => setBroadcastTargetDept(String(dept.id))}
                  >
                    <Text
                      style={[
                        styles.deptPillText,
                        broadcastTargetDept === String(dept.id) && styles.deptPillTextActive,
                      ]}
                    >
                      {dept.department_name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <TouchableOpacity
                style={[
                  styles.modalSubmitBtn,
                  creatingBroadcast && styles.btnDisabled,
                ]}
                onPress={handleCreateBroadcast}
                disabled={creatingBroadcast}
              >
                {creatingBroadcast ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalSubmitBtnText}>Launch Broadcast Channel</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ────────────────────────────────────────────────────────
          MODAL: ATTACHMENT SELECTOR (GALLERY VS FILE)
      ──────────────────────────────────────────────────────── */}
      <Modal
        visible={isAttachmentModalOpen}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setIsAttachmentModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.attachmentModalOverlay}
          activeOpacity={1}
          onPress={() => setIsAttachmentModalOpen(false)}
        >
          <View
            style={[
              styles.attachmentModalSheet,
              {
                paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 28 : 20) + 20,
              },
            ]}
          >
            <View style={styles.attachmentModalHeader}>
              <Text style={styles.attachmentModalTitle}>Send Attachment</Text>
              <TouchableOpacity
                onPress={() => setIsAttachmentModalOpen(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            <View style={styles.attachmentOptionsRow}>
              {/* Option 1: Gallery */}
              <TouchableOpacity
                style={styles.attachmentOptionCard}
                onPress={handlePickGallery}
                activeOpacity={0.75}
              >
                <View style={[styles.attachmentOptionIconWrap, { backgroundColor: '#EFF6FF' }]}>
                  <ImageIcon size={26} color="#2563EB" />
                </View>
                <Text style={styles.attachmentOptionLabel}>Gallery</Text>
                <Text style={styles.attachmentOptionSub}>Single Image</Text>
              </TouchableOpacity>

              {/* Option 2: File */}
              <TouchableOpacity
                style={styles.attachmentOptionCard}
                onPress={handlePickFile}
                activeOpacity={0.75}
              >
                <View style={[styles.attachmentOptionIconWrap, { backgroundColor: '#ECFDF5' }]}>
                  <FileText size={26} color="#059669" />
                </View>
                <Text style={styles.attachmentOptionLabel}>File</Text>
                <Text style={styles.attachmentOptionSub}>PDF / Word / Excel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ────────────────────────────────────────────────────────
          MODAL: FULLSCREEN BIG IMAGE PREVIEW (RIGHT CLOSE ICON)
      ──────────────────────────────────────────────────────── */}
      <Modal
        visible={Boolean(selectedPreviewImage)}
        transparent={true}
        statusBarTranslucent={true}
        animationType="fade"
        onRequestClose={() => setSelectedPreviewImage(null)}
      >
        <View style={styles.imageModalBackdrop}>
          <View style={[styles.imageModalHeader, { paddingTop: safeThreadTop }]}>
            <Text style={styles.imageModalFileName} numberOfLines={1}>
              {selectedPreviewImage?.name || 'Image Preview'}
            </Text>
            <TouchableOpacity
              style={styles.imageModalCloseBtn}
              onPress={() => setSelectedPreviewImage(null)}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <X size={22} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <View
            style={[
              styles.imageModalImageContainer,
              { paddingBottom: Math.max(insets.bottom, 16) },
            ]}
          >
            {Boolean(selectedPreviewImage?.url) && (
              <Image
                source={
                  selectedPreviewImage?.headers
                    ? { uri: selectedPreviewImage.url, headers: selectedPreviewImage.headers }
                    : { uri: selectedPreviewImage?.url }
                }
                style={styles.imageModalBigImage}
                resizeMode="contain"
              />
            )}
            <DiagonalWatermarkOverlay
              enabled={watermarkEnabled}
              dark={true}
              userName={user?.name || 'Authorized User'}
              userHandle={user?.username || ''}
              userId={user?.id || ''}
              userEmail={user?.email || ''}
              deviceId={deviceId}
              companyName={activeCompany?.name || 'Interlink'}
              contextRef={
                activeConversation
                  ? `Conv #${activeConversation.id} • ${getConvMeta(activeConversation).name}`
                  : 'Interlink Chat'
              }
            />
          </View>
        </View>
      </Modal>

      {/* ────────────────────────────────────────────────────────
          MODAL: DOCUMENT ACTIONS (VIEW AND DOWNLOAD BUTTONS)
      ──────────────────────────────────────────────────────── */}
      <Modal
        visible={Boolean(selectedPreviewDoc)}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setSelectedPreviewDoc(null)}
      >
        <TouchableOpacity
          style={styles.docModalOverlay}
          activeOpacity={1}
          onPress={() => setSelectedPreviewDoc(null)}
        >
          <View
            style={[
              styles.docModalSheet,
              {
                paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 28 : 20) + 20,
              },
            ]}
          >
            <View style={styles.docModalHeader}>
              <View style={styles.docModalFileMetaRow}>
                <View style={styles.docModalFileIconWrap}>
                  <FileText size={22} color="#2563EB" />
                </View>
                <View style={styles.docModalFileDetails}>
                  <Text style={styles.docModalFileName} numberOfLines={2}>
                    {(() => {
                      try {
                        return decodeURIComponent(
                          selectedPreviewDoc?.file_name ||
                            selectedPreviewDoc?.file_url?.split('/').pop() ||
                            'Document'
                        );
                      } catch {
                        return selectedPreviewDoc?.file_name || 'Document';
                      }
                    })()}
                  </Text>
                  <Text style={styles.docModalFileSize}>
                    {selectedPreviewDoc?.file_size
                      ? selectedPreviewDoc.file_size > 1024 * 1024
                        ? `${(selectedPreviewDoc.file_size / (1024 * 1024)).toFixed(1)} MB`
                        : `${(selectedPreviewDoc.file_size / 1024).toFixed(1)} KB`
                      : 'Attachment Document'}
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => setSelectedPreviewDoc(null)}
                style={styles.docModalCloseBtn}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <View style={styles.docModalButtonsRow}>
              {/* View Button */}
              <TouchableOpacity
                style={styles.docViewActionBtn}
                activeOpacity={0.8}
                onPress={() => {
                  const url = getFullFileUrl(
                    selectedPreviewDoc?.file_url,
                    selectedPreviewDoc?.id,
                    'preview'
                  );
                  handleViewDocument(url);
                }}
              >
                <Eye size={18} color="#FFFFFF" />
                <Text style={styles.docViewActionText}>View Document</Text>
              </TouchableOpacity>

              {/* Download Button */}
              <TouchableOpacity
                style={styles.docDownloadActionBtn}
                activeOpacity={0.8}
                onPress={() => {
                  const url = getFullFileUrl(
                    selectedPreviewDoc?.file_url,
                    selectedPreviewDoc?.id,
                    'download'
                  );
                  handleDownloadDocument(url, selectedPreviewDoc?.file_name);
                }}
              >
                <Download size={18} color="#17365D" />
                <Text style={styles.docDownloadActionText}>Download</Text>
              </TouchableOpacity>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* 8. Full Emoji Reaction Picker Modal (for any message) */}
      <Modal
        visible={Boolean(reactionPickerMsg)}
        transparent
        animationType="fade"
        onRequestClose={() => setReactionPickerMsg(null)}
      >
        <TouchableOpacity
          style={styles.modalBackdropCenter}
          activeOpacity={1}
          onPress={() => setReactionPickerMsg(null)}
        >
          <View
            style={styles.reactionModalBox}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.reactionModalHeader}>
              <Text style={styles.reactionModalTitle}>Add Reaction</Text>
              <TouchableOpacity onPress={() => setReactionPickerMsg(null)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            <View style={styles.reactionEmojiGrid}>
              {EMOJI_TRAY.map((em) => (
                <TouchableOpacity
                  key={em}
                  style={styles.reactionEmojiCell}
                  onPress={() => {
                    if (reactionPickerMsg) {
                      handleReaction(reactionPickerMsg.id, em);
                    }
                    setReactionPickerMsg(null);
                  }}
                >
                  <Text style={styles.reactionEmojiCellText}>{em}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* 9. Message Long-Press Action Sheet */}
      <Modal
        visible={Boolean(actionTargetMsg)}
        transparent
        animationType="slide"
        onRequestClose={() => setActionTargetMsg(null)}
      >
        <TouchableOpacity
          style={styles.modalBackdropBottom}
          activeOpacity={1}
          onPress={() => setActionTargetMsg(null)}
        >
          <View
            style={[
              styles.actionSheetBox,
              { paddingBottom: Math.max(insets.bottom, 16) + 10 },
            ]}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.actionSheetEmojiBar}>
              {EMOJI_TRAY.slice(0, 7).map((em) => (
                <TouchableOpacity
                  key={em}
                  style={styles.actionSheetEmojiBtn}
                  onPress={() => {
                    if (actionTargetMsg) {
                      handleReaction(actionTargetMsg.id, em);
                    }
                    setActionTargetMsg(null);
                  }}
                >
                  <Text style={styles.actionSheetEmojiText}>{em}</Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                style={styles.actionSheetEmojiBtn}
                onPress={() => {
                  const target = actionTargetMsg;
                  setActionTargetMsg(null);
                  if (target) setReactionPickerMsg(target);
                }}
                accessibilityLabel="More Emojis"
              >
                <Smile size={21} color="#64748B" />
              </TouchableOpacity>
            </View>

            {actionTargetMsg && (() => {
              const target = actionTargetMsg;
              const isMineTarget = Number(target.sender_id) === Number(user?.id);
              const canEditTarget =
                isMineTarget &&
                chatPerms?.allow_message_editing !== false &&
                !chatPerms?.legal_hold_enabled;
              const canDeleteTarget =
                (isMineTarget || isAdmin) &&
                (chatPerms?.allow_message_deletion !== false || isAdmin) &&
                (!chatPerms?.legal_hold_enabled || isAdmin);
              return (
                <View style={styles.actionSheetList}>
                  <TouchableOpacity
                    style={styles.msgActionSheetItem}
                    onPress={() => {
                      setActionTargetMsg(null);
                      setReplyingToMsg(target);
                    }}
                  >
                    <Reply size={18} color="#2878C7" />
                    <Text style={styles.msgActionSheetItemText}>Reply in Thread</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.msgActionSheetItem}
                    onPress={() => {
                      setActionTargetMsg(null);
                      handleOpenForward(target);
                    }}
                  >
                    <Share2 size={18} color="#2878C7" />
                    <Text style={styles.msgActionSheetItemText}>Forward / Share</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.msgActionSheetItem}
                    onPress={() => {
                      setActionTargetMsg(null);
                      handleTogglePinMessage(target);
                    }}
                  >
                    <Pin size={18} color="#D97706" />
                    <Text style={styles.msgActionSheetItemText}>
                      {target.is_pinned ? 'Unpin Message' : 'Pin Message'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.msgActionSheetItem}
                    onPress={() => {
                      setActionTargetMsg(null);
                      handleToggleBookmark(target);
                    }}
                  >
                    <Bookmark size={18} color="#2563EB" />
                    <Text style={styles.msgActionSheetItemText}>
                      {target.bookmarked_by_me ? 'Remove Bookmark' : 'Bookmark Message'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.msgActionSheetItem}
                    onPress={() => {
                      setActionTargetMsg(null);
                      handleOpenConvertToTask(target);
                    }}
                  >
                    <ListChecks size={18} color="#059669" />
                    <Text style={styles.msgActionSheetItemText}>Convert Message to Task</Text>
                  </TouchableOpacity>

                  {canEditTarget && (
                    <TouchableOpacity
                      style={styles.msgActionSheetItem}
                      onPress={() => {
                        setActionTargetMsg(null);
                        handleOpenEditMessage(target);
                      }}
                    >
                      <Pencil size={18} color="#2563EB" />
                      <Text style={styles.msgActionSheetItemText}>Edit Message</Text>
                    </TouchableOpacity>
                  )}

                  {canDeleteTarget && (
                    <TouchableOpacity
                      style={styles.msgActionSheetItem}
                      onPress={() => {
                        setActionTargetMsg(null);
                        handleDeleteMessage(target);
                      }}
                    >
                      <Trash2 size={18} color="#EF4444" />
                      <Text style={[styles.msgActionSheetItemText, { color: '#EF4444' }]}>
                        Delete Message
                      </Text>
                    </TouchableOpacity>
                  )}

                  {!isMineTarget && (
                    <TouchableOpacity
                      style={styles.msgActionSheetItem}
                      onPress={() => {
                        setActionTargetMsg(null);
                        handleOpenReport(target);
                      }}
                    >
                      <Flag size={18} color="#D97706" />
                      <Text style={styles.msgActionSheetItemText}>Report Message</Text>
                    </TouchableOpacity>
                  )}
                </View>
              );
            })()}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* 10. Forward / Share Message Modal matching frontend ForwardMessageModal.jsx */}
      <Modal
        visible={Boolean(forwardingMsg)}
        transparent
        animationType="slide"
        onRequestClose={() => setForwardingMsg(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdropBottom}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View
            style={[
              styles.sheetModalCard,
              { paddingBottom: Math.max(insets.bottom, 16) + 10 },
            ]}
          >
            <View style={styles.sheetModalHeader}>
              <View style={styles.sheetHeaderLeft}>
                <View style={[styles.sheetHeaderIcon, { backgroundColor: '#EFF6FF' }]}>
                  <Share2 size={16} color="#2878C7" />
                </View>
                <View>
                  <Text style={styles.sheetHeaderTitle}>Forward Message</Text>
                  <Text style={styles.sheetHeaderSub}>
                    Choose conversations or colleagues
                  </Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setForwardingMsg(null)}>
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            {forwardingMsg && (
              <View style={styles.forwardPreviewBox}>
                <Text style={styles.forwardPreviewMeta}>
                  From: {forwardingMsg.sender_name || 'Colleague'}
                </Text>
                <Text style={styles.forwardPreviewText} numberOfLines={2}>
                  {forwardingMsg.message_text ||
                    forwardingMsg.file_name ||
                    'Attachment'}
                </Text>
              </View>
            )}

            <View style={styles.sheetSearchRow}>
              <Search size={15} color="#94A3B8" />
              <TextInput
                style={styles.sheetSearchInput}
                placeholder="Search chats, groups, or colleagues..."
                placeholderTextColor="#94A3B8"
                value={forwardSearch}
                onChangeText={setForwardSearch}
              />
            </View>

            <ScrollView style={styles.sheetScrollArea} keyboardShouldPersistTaps="handled">
              {(() => {
                const q = forwardSearch.trim().toLowerCase();
                const writableConvs = conversations.filter(
                  (c) => c.participant_status !== 'REMOVED'
                );
                const existingDirectIds = new Set(
                  writableConvs
                    .filter((c) => c.type === 'DIRECT' && c.other_user_id)
                    .map((c) => Number(c.other_user_id))
                );
                const filteredConvs = writableConvs.filter((c) =>
                  !q || getConvMeta(c).name.toLowerCase().includes(q)
                );
                const otherColleagues = directoryUsers.filter(
                  (u) =>
                    !existingDirectIds.has(Number(u.id)) &&
                    Number(u.id) !== Number(user?.id) &&
                    (!q ||
                      (u.name || '').toLowerCase().includes(q) ||
                      (u.department_name || '').toLowerCase().includes(q))
                );

                return (
                  <>
                    {filteredConvs.length > 0 && (
                      <Text style={styles.sheetGroupLabel}>RECENT CONVERSATIONS</Text>
                    )}
                    {filteredConvs.map((c) => {
                      const checked = forwardSelectedConvIds.includes(c.id);
                      const meta = getConvMeta(c);
                      return (
                        <TouchableOpacity
                          key={`fwd-c-${c.id}`}
                          style={[
                            styles.sheetSelectRow,
                            checked && styles.sheetSelectRowActive,
                          ]}
                          onPress={() =>
                            setForwardSelectedConvIds((prev) =>
                              prev.includes(c.id)
                                ? prev.filter((x) => x !== c.id)
                                : [...prev, c.id]
                            )
                          }
                        >
                          <View style={styles.sheetSelectInfo}>
                            <Text style={styles.sheetSelectName} numberOfLines={1}>
                              {meta.name}
                            </Text>
                            <Text style={styles.sheetSelectSub}>{c.type}</Text>
                          </View>
                          <View
                            style={[
                              styles.sheetCheckBox,
                              checked && styles.sheetCheckBoxOn,
                            ]}
                          >
                            {checked && <Check size={12} color="#FFFFFF" />}
                          </View>
                        </TouchableOpacity>
                      );
                    })}

                    {otherColleagues.length > 0 && (
                      <Text style={[styles.sheetGroupLabel, { marginTop: 10 }]}>
                        OTHER COLLEAGUES
                      </Text>
                    )}
                    {otherColleagues.map((u) => {
                      const checked = forwardSelectedUserIds.includes(u.id);
                      return (
                        <TouchableOpacity
                          key={`fwd-u-${u.id}`}
                          style={[
                            styles.sheetSelectRow,
                            checked && styles.sheetSelectRowActive,
                          ]}
                          onPress={() =>
                            setForwardSelectedUserIds((prev) =>
                              prev.includes(u.id)
                                ? prev.filter((x) => x !== u.id)
                                : [...prev, u.id]
                            )
                          }
                        >
                          <View style={styles.sheetSelectInfo}>
                            <Text style={styles.sheetSelectName} numberOfLines={1}>
                              {u.name}
                            </Text>
                            <Text style={styles.sheetSelectSub} numberOfLines={1}>
                              {u.department_name || u.role || 'Colleague'}
                            </Text>
                          </View>
                          <View
                            style={[
                              styles.sheetCheckBox,
                              checked && styles.sheetCheckBoxOn,
                            ]}
                          >
                            {checked && <Check size={12} color="#FFFFFF" />}
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </>
                );
              })()}
            </ScrollView>

            <View style={styles.sheetFooterRow}>
              <Text style={styles.sheetSelectedCount}>
                {forwardSelectedConvIds.length + forwardSelectedUserIds.length} selected
              </Text>
              <View style={styles.sheetFooterBtns}>
                <TouchableOpacity
                  style={styles.sheetCancelBtn}
                  onPress={() => setForwardingMsg(null)}
                >
                  <Text style={styles.sheetCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.sheetPrimaryBtn,
                    (forwardingSubmitting ||
                      forwardSelectedConvIds.length + forwardSelectedUserIds.length === 0) && {
                      opacity: 0.5,
                    },
                  ]}
                  disabled={
                    forwardingSubmitting ||
                    forwardSelectedConvIds.length + forwardSelectedUserIds.length === 0
                  }
                  onPress={handleSubmitForward}
                >
                  <Share2 size={14} color="#FFFFFF" />
                  <Text style={styles.sheetPrimaryText}>
                    {forwardingSubmitting ? 'Forwarding...' : 'Forward'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* 11. Convert Chat Message to Task Modal matching frontend ConvertToTaskModal.jsx */}
      <Modal
        visible={Boolean(taskTargetMsg)}
        transparent
        animationType="slide"
        onRequestClose={() => setTaskTargetMsg(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdropBottom}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View
            style={[
              styles.sheetModalCard,
              { paddingBottom: Math.max(insets.bottom, 16) + 10 },
            ]}
          >
            <View style={styles.sheetModalHeader}>
              <View style={styles.sheetHeaderLeft}>
                <View style={[styles.sheetHeaderIcon, { backgroundColor: '#ECFDF5' }]}>
                  <ListChecks size={16} color="#059669" />
                </View>
                <View>
                  <Text style={styles.sheetHeaderTitle}>Convert Message to Task</Text>
                  <Text style={styles.sheetHeaderSub}>Track follow-up in Tasks</Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setTaskTargetMsg(null)}>
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.sheetScrollArea} keyboardShouldPersistTaps="handled">
              <Text style={styles.taskFieldLabel}>Task Title *</Text>
              <TextInput
                style={styles.taskTextInput}
                value={taskTitle}
                onChangeText={setTaskTitle}
                placeholder="Enter task title"
                placeholderTextColor="#94A3B8"
              />

              <Text style={styles.taskFieldLabel}>Description</Text>
              <TextInput
                style={[styles.taskTextInput, styles.taskTextArea]}
                value={taskDesc}
                onChangeText={setTaskDesc}
                placeholder="Task description"
                placeholderTextColor="#94A3B8"
                multiline
              />

              <Text style={styles.taskFieldLabel}>Priority</Text>
              <View style={styles.taskPriorityRow}>
                {(['low', 'medium', 'high', 'urgent'] as const).map((p) => (
                  <TouchableOpacity
                    key={p}
                    style={[
                      styles.taskPriorityChip,
                      taskPriority === p && styles.taskPriorityChipActive,
                    ]}
                    onPress={() => setTaskPriority(p)}
                  >
                    <Text
                      style={[
                        styles.taskPriorityChipText,
                        taskPriority === p && styles.taskPriorityChipTextActive,
                      ]}
                    >
                      {p.charAt(0).toUpperCase() + p.slice(1)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.taskFieldLabel}>Project (Optional)</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.taskChipRow}
              >
                <TouchableOpacity
                  style={[
                    styles.taskSelectChip,
                    taskProjectId === null && styles.taskSelectChipActive,
                  ]}
                  onPress={() => setTaskProjectId(null)}
                >
                  <Text
                    style={[
                      styles.taskSelectChipText,
                      taskProjectId === null && styles.taskSelectChipTextActive,
                    ]}
                  >
                    Standalone Task
                  </Text>
                </TouchableOpacity>
                {taskProjects.map((proj) => (
                  <TouchableOpacity
                    key={proj.id}
                    style={[
                      styles.taskSelectChip,
                      taskProjectId === proj.id && styles.taskSelectChipActive,
                    ]}
                    onPress={() => setTaskProjectId(proj.id)}
                  >
                    <Text
                      style={[
                        styles.taskSelectChipText,
                        taskProjectId === proj.id && styles.taskSelectChipTextActive,
                      ]}
                    >
                      {proj.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.taskFieldLabel}>Assignee (Optional)</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.taskChipRow}
              >
                <TouchableOpacity
                  style={[
                    styles.taskSelectChip,
                    taskAssigneeId === null && styles.taskSelectChipActive,
                  ]}
                  onPress={() => setTaskAssigneeId(null)}
                >
                  <Text
                    style={[
                      styles.taskSelectChipText,
                      taskAssigneeId === null && styles.taskSelectChipTextActive,
                    ]}
                  >
                    Unassigned
                  </Text>
                </TouchableOpacity>
                {directoryUsers.map((u) => (
                  <TouchableOpacity
                    key={u.id}
                    style={[
                      styles.taskSelectChip,
                      taskAssigneeId === u.id && styles.taskSelectChipActive,
                    ]}
                    onPress={() => setTaskAssigneeId(u.id)}
                  >
                    <Text
                      style={[
                        styles.taskSelectChipText,
                        taskAssigneeId === u.id && styles.taskSelectChipTextActive,
                      ]}
                    >
                      {u.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </ScrollView>

            <View style={styles.sheetFooterBtnsRight}>
              <TouchableOpacity
                style={styles.sheetCancelBtn}
                onPress={() => setTaskTargetMsg(null)}
              >
                <Text style={styles.sheetCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.sheetPrimaryBtn,
                  { backgroundColor: '#059669' },
                  creatingTaskFromMsg && { opacity: 0.6 },
                ]}
                disabled={creatingTaskFromMsg}
                onPress={handleSubmitConvertToTask}
              >
                <ListChecks size={14} color="#FFFFFF" />
                <Text style={styles.sheetPrimaryText}>
                  {creatingTaskFromMsg ? 'Creating...' : 'Create Task'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* 12. Edit Message Modal */}
      <Modal
        visible={Boolean(editingMsg)}
        transparent
        animationType="fade"
        onRequestClose={() => setEditingMsg(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdropCenter}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.compactPromptBox}>
            <Text style={styles.compactPromptTitle}>Edit Message</Text>
            <TextInput
              style={[styles.taskTextInput, styles.taskTextArea]}
              value={editMessageDraft}
              onChangeText={setEditMessageDraft}
              multiline
              autoFocus
            />
            <View style={styles.sheetFooterBtnsRight}>
              <TouchableOpacity
                style={styles.sheetCancelBtn}
                onPress={() => setEditingMsg(null)}
              >
                <Text style={styles.sheetCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.sheetPrimaryBtn, savingEdit && { opacity: 0.6 }]}
                disabled={savingEdit}
                onPress={handleSaveEditMessage}
              >
                <Text style={styles.sheetPrimaryText}>
                  {savingEdit ? 'Saving...' : 'Save'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* 13. Report Message Modal */}
      <Modal
        visible={Boolean(reportingMsg)}
        transparent
        animationType="fade"
        onRequestClose={() => setReportingMsg(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdropCenter}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.compactPromptBox}>
            <Text style={styles.compactPromptTitle}>Report Message</Text>
            <TextInput
              style={[styles.taskTextInput, styles.taskTextArea]}
              placeholder="Reason for reporting this message..."
              placeholderTextColor="#94A3B8"
              value={reportReason}
              onChangeText={setReportReason}
              multiline
              autoFocus
            />
            <View style={styles.sheetFooterBtnsRight}>
              <TouchableOpacity
                style={styles.sheetCancelBtn}
                onPress={() => setReportingMsg(null)}
              >
                <Text style={styles.sheetCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.sheetPrimaryBtn,
                  { backgroundColor: '#D97706' },
                  submittingReport && { opacity: 0.6 },
                ]}
                disabled={submittingReport}
                onPress={handleSubmitReport}
              >
                <Text style={styles.sheetPrimaryText}>
                  {submittingReport ? 'Submitting...' : 'Submit Report'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* 14. Insert Rich Link Modal */}
      <Modal
        visible={linkModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setLinkModalOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdropCenter}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.compactPromptBox}>
            <Text style={styles.compactPromptTitle}>Insert Formatted Link</Text>
            <Text style={styles.taskFieldLabel}>Display Text (optional)</Text>
            <TextInput
              style={styles.taskTextInput}
              placeholder="e.g. Q4 Project Brief"
              placeholderTextColor="#94A3B8"
              value={linkLabel}
              onChangeText={setLinkLabel}
            />
            <Text style={styles.taskFieldLabel}>URL</Text>
            <TextInput
              style={styles.taskTextInput}
              placeholder="https://example.com"
              placeholderTextColor="#94A3B8"
              value={linkUrl}
              onChangeText={setLinkUrl}
              autoCapitalize="none"
              keyboardType="url"
              autoFocus
            />
            <View style={styles.sheetFooterBtnsRight}>
              <TouchableOpacity
                style={styles.sheetCancelBtn}
                onPress={() => setLinkModalOpen(false)}
              >
                <Text style={styles.sheetCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.sheetPrimaryBtn}
                onPress={handleInsertRichLink}
              >
                <Link2 size={14} color="#FFFFFF" />
                <Text style={styles.sheetPrimaryText}>Insert</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* 15. Knowledge Base Search & Insert Modal */}
      <Modal
        visible={showKbModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowKbModal(false)}
      >
        <View style={styles.modalBackdropBottom}>
          <View style={[styles.sheetModalCard, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
            <View style={styles.sheetModalHeader}>
              <View style={styles.sheetHeaderLeft}>
                <View style={[styles.sheetHeaderIcon, { backgroundColor: '#EFF6FF' }]}>
                  <BookOpen size={17} color="#17365D" />
                </View>
                <View>
                  <Text style={styles.sheetHeaderTitle}>Knowledge Base</Text>
                  <Text style={styles.sheetHeaderSub}>Insert an article into this chat</Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setShowKbModal(false)}>
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <View style={[styles.threadSearchBar, { marginHorizontal: 0, marginTop: 10, borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0' }]}>
              <Search size={15} color="#64748B" />
              <TextInput
                style={styles.threadSearchInput}
                placeholder="Search Knowledge Base articles..."
                placeholderTextColor="#94A3B8"
                value={kbSearchQuery}
                onChangeText={(q) => {
                  setKbSearchQuery(q);
                  loadKbArticles(q);
                }}
              />
            </View>

            <ScrollView style={{ maxHeight: 340, marginTop: 10 }}>
              {loadingKb ? (
                <ActivityIndicator size="small" color="#17365D" style={{ marginVertical: 24 }} />
              ) : kbArticles.length === 0 ? (
                <Text style={styles.detailsEmptyText}>No published articles found.</Text>
              ) : (
                kbArticles.map((art) => (
                  <TouchableOpacity
                    key={art.id}
                    style={styles.kbResultRow}
                    onPress={() => handleInsertKbArticle(art)}
                    activeOpacity={0.75}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.kbResultTitle} numberOfLines={1}>
                        {art.title}
                      </Text>
                      <Text style={styles.kbResultSub} numberOfLines={1}>
                        {art.category_name || 'Knowledge Base'}
                      </Text>
                    </View>
                    <Text style={styles.kbInsertTag}>Insert</Text>
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* 16. Channel / Conversation Details Modal */}
      <Modal
        visible={showDetailsModal && Boolean(activeConversation)}
        transparent
        animationType="slide"
        onRequestClose={() => setShowDetailsModal(false)}
      >
        <View style={styles.modalBackdropBottom}>
          <View style={[styles.sheetModalCard, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
            <View style={styles.sheetModalHeader}>
              <View style={styles.sheetHeaderLeft}>
                <View style={[styles.sheetHeaderIcon, { backgroundColor: '#EFF6FF' }]}>
                  <Info size={17} color="#2878C7" />
                </View>
                <View>
                  <Text style={styles.sheetHeaderTitle}>Chat Details</Text>
                  <Text style={styles.sheetHeaderSub} numberOfLines={1}>
                    {activeConversation ? getConvMeta(activeConversation).name : ''}
                  </Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setShowDetailsModal(false)}>
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            {/* Details Tabs */}
            <View style={styles.detailsTabsRow}>
              {(
                [
                  { id: 'INFO', label: 'Overview' },
                  ...(activeConversation?.type !== 'DIRECT'
                    ? [{ id: 'MEMBERS', label: `Members (${channelParticipants.length})` }]
                    : []),
                  { id: 'FILES', label: `Files (${sharedFilesInThread.length})` },
                ] as Array<{ id: 'INFO' | 'MEMBERS' | 'FILES'; label: string }>
              ).map((t) => (
                <TouchableOpacity
                  key={t.id}
                  style={[styles.detailsTabBtn, detailsTab === t.id && styles.detailsTabBtnActive]}
                  onPress={() => setDetailsTab(t.id)}
                >
                  <Text
                    style={[
                      styles.detailsTabText,
                      detailsTab === t.id && styles.detailsTabTextActive,
                    ]}
                  >
                    {t.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <ScrollView style={{ maxHeight: 390 }} showsVerticalScrollIndicator={false}>
              {detailsTab === 'INFO' && activeConversation && (
                <View style={styles.detailsOverviewWrap}>
                  <View style={styles.detailsHeroCard}>
                    <View style={styles.detailsHeroAvatar}>
                      <Text style={styles.detailsHeroAvatarText}>
                        {getConvMeta(activeConversation).initial}
                      </Text>
                    </View>
                    <Text style={styles.detailsHeroTitle}>
                      {getConvMeta(activeConversation).name}
                    </Text>
                    <Text style={styles.detailsHeroSub}>
                      {activeConversation.description || getConvMeta(activeConversation).subtitle}
                    </Text>
                  </View>

                  <View style={styles.detailsMetaBox}>
                    <View style={styles.detailsMetaRow}>
                      <Text style={styles.detailsMetaLabel}>Channel Type</Text>
                      <Text style={styles.detailsMetaValue}>
                        {String(activeConversation.type || 'DIRECT')}
                      </Text>
                    </View>
                    {Boolean(activeConversation.target_department_name) && (
                      <View style={styles.detailsMetaRow}>
                        <Text style={styles.detailsMetaLabel}>Department</Text>
                        <Text style={styles.detailsMetaValue}>
                          {activeConversation.target_department_name}
                        </Text>
                      </View>
                    )}
                    {Boolean(activeConversation.created_at) && (
                      <View style={styles.detailsMetaRow}>
                        <Text style={styles.detailsMetaLabel}>Created</Text>
                        <Text style={styles.detailsMetaValue}>
                          {new Date(activeConversation.created_at!).toLocaleDateString()}
                        </Text>
                      </View>
                    )}
                  </View>

                  <View style={styles.detailsPrefSection}>
                    <TouchableOpacity
                      style={styles.detailsPrefBtn}
                      disabled={togglingPref}
                      onPress={() => handleToggleConvPreference('is_pinned')}
                    >
                      <Text style={styles.detailsPrefLabel}>Pin Conversation</Text>
                      <View
                        style={[
                          styles.detailsPrefBadge,
                          Boolean(activeConversation.is_pinned) && styles.detailsPrefBadgeWarn,
                        ]}
                      >
                        <Text
                          style={[
                            styles.detailsPrefBadgeText,
                            Boolean(activeConversation.is_pinned) &&
                              styles.detailsPrefBadgeTextWarn,
                          ]}
                        >
                          {activeConversation.is_pinned ? 'Pinned' : 'Off'}
                        </Text>
                      </View>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.detailsPrefBtn}
                      disabled={togglingPref}
                      onPress={() => handleToggleConvPreference('is_muted')}
                    >
                      <Text style={styles.detailsPrefLabel}>Mute Notifications</Text>
                      <View
                        style={[
                          styles.detailsPrefBadge,
                          Boolean(activeConversation.is_muted) && styles.detailsPrefBadgeDark,
                        ]}
                      >
                        <Text
                          style={[
                            styles.detailsPrefBadgeText,
                            Boolean(activeConversation.is_muted) &&
                              styles.detailsPrefBadgeTextDark,
                          ]}
                        >
                          {activeConversation.is_muted ? 'Muted' : 'Off'}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {detailsTab === 'MEMBERS' && (
                <View style={{ paddingVertical: 10 }}>
                  {loadingParticipants ? (
                    <ActivityIndicator size="small" color="#17365D" style={{ marginVertical: 24 }} />
                  ) : channelParticipants.length === 0 ? (
                    <Text style={styles.detailsEmptyText}>No participants listed.</Text>
                  ) : (
                    channelParticipants.map((p, idx) => (
                      <View key={`${p.id}-${idx}`} style={styles.detailsMemberRow}>
                        <View style={styles.mentionAvatar}>
                          <Text style={styles.mentionAvatarText}>
                            {(p.name || 'U')[0].toUpperCase()}
                          </Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.mentionName} numberOfLines={1}>
                            {p.name}
                          </Text>
                          <Text style={styles.mentionSub} numberOfLines={1}>
                            {p.department_name || p.email || 'Member'}
                          </Text>
                        </View>
                        {Boolean(p.role) && (
                          <View style={styles.detailsRoleChip}>
                            <Text style={styles.detailsRoleText}>{p.role}</Text>
                          </View>
                        )}
                      </View>
                    ))
                  )}
                </View>
              )}

              {detailsTab === 'FILES' && (
                <View style={{ paddingVertical: 10 }}>
                  {sharedFilesInThread.length === 0 ? (
                    <Text style={styles.detailsEmptyText}>No shared files in this chat yet.</Text>
                  ) : (
                    sharedFilesInThread.map((f) => {
                      const isImg = isImageFile(f.file_name, f.file_mime);
                      return (
                        <TouchableOpacity
                          key={f.id}
                          style={styles.detailsFileRow}
                          onPress={() => {
                            setShowDetailsModal(false);
                            if (isImg) {
                              const resolved = getFullFileUrl(f.file_url, f.id, 'preview');
                              const needsAuth =
                                isProtectedAttachmentUrl(f.file_url) ||
                                isProtectedAttachmentUrl(resolved);
                              setSelectedPreviewImage({
                                url: resolved,
                                name: f.file_name || 'Image',
                                headers: needsAuth ? attachmentHeaders : undefined,
                              });
                            } else {
                              setSelectedPreviewDoc(f);
                            }
                          }}
                        >
                          <View style={styles.mentionAvatar}>
                            {isImg ? (
                              <ImageIcon size={16} color="#2563EB" />
                            ) : (
                              <FileText size={16} color="#059669" />
                            )}
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.mentionName} numberOfLines={1}>
                              {f.file_name || 'Attachment'}
                            </Text>
                            <Text style={styles.mentionSub} numberOfLines={1}>
                              {f.sender_name || 'Colleague'} · {formatTime(f.created_at)}
                            </Text>
                          </View>
                          <Eye size={16} color="#2878C7" />
                        </TouchableOpacity>
                      );
                    })
                  )}
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScreenWrapper>
  );
};

const styles = StyleSheet.create({
  threadContainer: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  threadHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#17365D',
    paddingHorizontal: 12,
    paddingBottom: 12,
    gap: 6,
  },
  backButton: {
    padding: 6,
  },
  threadHeaderTitleTouch: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
  },
  threadAvatarCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  threadAvatarText: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  threadHeaderInfo: {
    flex: 1,
    minWidth: 0,
  },
  threadHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  threadHeaderIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  threadHeaderIconBtnActive: {
    backgroundColor: '#FFFFFF',
  },
  threadSearchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 8,
  },
  threadSearchInput: {
    flex: 1,
    fontSize: 13,
    color: '#0F172A',
    paddingVertical: 2,
  },
  threadSearchCount: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2878C7',
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  threadHeaderName: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  threadHeaderSubtitle: {
    fontSize: 11,
    color: 'rgba(255, 255, 255, 0.7)',
    marginTop: 1,
  },
  threadInfoBtn: {
    padding: 6,
  },
  messagesFlatList: {
    flex: 1,
  },
  messagesListContent: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  messagesListEmptyContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  messageRow: {
    flexDirection: 'row',
    marginVertical: 4,
    alignItems: 'flex-end',
  },
  messageRowMe: {
    justifyContent: 'flex-end',
  },
  messageRowOther: {
    justifyContent: 'flex-start',
  },
  msgAvatarBox: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
    marginBottom: 4,
  },
  msgAvatarInitial: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#475569',
  },
  messageBubble: {
    minWidth: 96,
    maxWidth: '100%',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
  },
  bubbleMe: {
    backgroundColor: '#2563EB',
    borderBottomRightRadius: 4,
  },
  bubbleOther: {
    backgroundColor: '#FFFFFF',
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  bubbleBroadcast: {
    borderColor: '#FDE68A',
    borderWidth: 1.5,
  },
  bubbleWithDoc: {
    width: 270,
    maxWidth: '100%',
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: 6,
  },
  bubbleWithImage: {
    paddingHorizontal: 6,
    paddingTop: 6,
    paddingBottom: 6,
  },
  messageTextWithAttachment: {
    marginTop: 6,
    paddingHorizontal: 4,
    marginBottom: 2,
  },
  broadcastBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },
  broadcastBannerText: {
    fontSize: 9,
    fontWeight: 'bold',
    color: '#D97706',
  },
  senderName: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#2563EB',
    marginBottom: 2,
  },
  messageText: {
    fontSize: 13,
    lineHeight: 18,
  },
  messageTextMe: {
    color: '#FFFFFF',
  },
  messageTextOther: {
    color: '#0F172A',
  },
  fileAttachmentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0, 0, 0, 0.08)',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    marginBottom: 4,
  },
  fileNameText: {
    fontSize: 12,
    fontWeight: '600',
  },
  fileNameTextMe: {
    color: '#FFFFFF',
  },
  fileNameTextOther: {
    color: '#2563EB',
  },
  msgFooterRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    marginTop: 4,
  },
  msgTimeText: {
    fontSize: 9.5,
    flexShrink: 0,
  },
  msgTimeTextMe: {
    color: 'rgba(255, 255, 255, 0.75)',
  },
  msgTimeTextOther: {
    color: '#94A3B8',
  },
  msgCheckIcon: {
    marginLeft: 3,
  },
  reactionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 4,
  },
  reactionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.06)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
    gap: 2,
  },
  reactionEmojiText: {
    fontSize: 11,
  },
  reactionCountText: {
    fontSize: 9,
    fontWeight: 'bold',
    color: '#475569',
  },
  quickReactionBar: {
    flexDirection: 'row',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    paddingVertical: 4,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 12,
  },
  quickReactionBtn: {
    padding: 4,
  },
  quickReactionEmoji: {
    fontSize: 16,
  },
  announcementComposerBox: {
    backgroundColor: '#FFFBEB',
    borderTopWidth: 1,
    borderTopColor: '#FDE68A',
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 6,
  },
  announcementHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  announcementTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  announcementTagText: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#B45309',
  },
  announcementInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 12,
    color: '#0F172A',
  },
  selectedFilePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    marginHorizontal: 12,
    marginBottom: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    gap: 6,
  },
  selectedFileName: {
    flex: 1,
    fontSize: 12,
    color: '#2563EB',
    fontWeight: '600',
  },
  mentionDropdown: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    marginHorizontal: 12,
    marginBottom: 8,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: -3 },
        shadowOpacity: 0.1,
        shadowRadius: 6,
      },
      android: {
        elevation: 6,
      },
    }),
  },
  mentionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    backgroundColor: '#F8FAFC',
  },
  mentionHeaderTitle: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#64748B',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  mentionCloseBtn: {
    padding: 2,
  },
  mentionScrollList: {
    maxHeight: 190,
  },
  mentionItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#F1F5F9',
  },
  mentionItemRowLast: {
    borderBottomWidth: 0,
  },
  mentionAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mentionAvatarText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#2563EB',
  },
  mentionCol: {
    flex: 1,
    justifyContent: 'center',
  },
  mentionName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
  },
  mentionSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  emojiTray: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-start',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    marginHorizontal: 12,
    marginBottom: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  emojiTrayItem: {
    padding: 4,
  },
  emojiTrayText: {
    fontSize: 20,
  },
  composerContainer: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingBottom: Platform.OS === 'ios' ? 24 : 16,
  },
  composerFormatBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#F1F5F9',
    backgroundColor: '#F8FAFC',
    gap: 4,
  },
  formatPillBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  formatPillBtnActive: {
    backgroundColor: '#DBEAFE',
  },
  formatPillBtnWarn: {
    backgroundColor: '#FEF3C7',
  },
  formatBarDivider: {
    width: 1,
    height: 14,
    backgroundColor: '#CBD5E1',
    marginHorizontal: 3,
  },
  formatAnnouncementPill: {
    fontSize: 10,
    fontWeight: '700',
    color: '#B45309',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  formatVoiceListeningPill: {
    fontSize: 10,
    fontWeight: '700',
    color: '#BE123C',
    backgroundColor: '#FFE4E6',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  composerBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 8,
    paddingTop: 7,
    gap: 5,
  },
  composerLeftIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingBottom: 1,
  },
  composerToggleBtn: {
    width: 34,
    height: 36,
    borderRadius: 17,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerToggleBtnActive: {
    backgroundColor: '#DBEAFE',
  },
  richToolbarLeft: {
    height: 28,
    backgroundColor: 'transparent',
    justifyContent: 'center',
    paddingHorizontal: 0,
  },
  richToolbarBtn: {
    borderRadius: 7,
    marginHorizontal: 1,
    height: 26,
  },
  richToolbarBtnSelected: {
    backgroundColor: '#DBEAFE',
    borderRadius: 7,
    marginHorizontal: 1,
    height: 26,
  },
  composerActionBtn: {
    width: 26,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  composerActionBtnActive: {
    backgroundColor: '#FEF3C7',
  },
  composerActionBtnBlue: {
    backgroundColor: '#EFF6FF',
  },
  composerActionBtnVoiceActive: {
    backgroundColor: '#FFE4E6',
  },
  composerInputWrap: {
    flex: 1,
    minWidth: 100,
    backgroundColor: '#F1F5F9',
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 1,
    minHeight: 38,
    maxHeight: 96,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  composerInputScroll: {
    maxHeight: 94,
  },
  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 1,
  },
  sendBtnDisabled: {
    backgroundColor: '#CBD5E1',
  },
  emptyMessagesBox: {
    paddingVertical: 60,
    alignItems: 'center',
  },
  emptyMessagesTitle: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#0F172A',
    marginTop: 8,
  },
  emptyMessagesSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 4,
    textAlign: 'center',
    paddingHorizontal: 20,
  },

  /* Conversations Roster Styles */
  searchContainer: {
    paddingHorizontal: 16,
    marginTop: 10,
    marginBottom: 8,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchInner: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 10 : 8,
    gap: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#0F172A',
    padding: 0,
  },
  searchAddBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#17365D',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#17365D',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
    elevation: 3,
  },
  filterBar: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    gap: 6,
    marginBottom: 4,
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    gap: 4,
  },
  filterPillActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  filterPillText: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#64748B',
  },
  filterPillTextActive: {
    color: '#FFFFFF',
  },
  filterPillBadge: {
    backgroundColor: '#EF4444',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 8,
  },
  filterPillBadgeText: {
    fontSize: 9,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  convListContent: {
    paddingHorizontal: 0,
    paddingBottom: 16,
  },
  convItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'transparent',
    paddingHorizontal: 16,
    paddingVertical: 11,
    marginBottom: 0,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E2E8F0',
  },
  convItemUnread: {
    backgroundColor: 'transparent',
  },
  convAvatarCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  convAvatarText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#2563EB',
  },
  convMiddleCol: {
    flex: 1,
  },
  convTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
  },
  convName: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#0F172A',
    flex: 1,
    marginRight: 6,
  },
  convTimeText: {
    fontSize: 10,
    color: '#94A3B8',
  },
  convSnippetRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  convSnippetText: {
    fontSize: 12,
    color: '#64748B',
    flex: 1,
    marginRight: 8,
  },
  convSnippetUnread: {
    color: '#0F172A',
    fontWeight: '600',
  },
  unreadCounterBadge: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
  },
  unreadCounterText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  emptyConvBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginTop: 20,
  },
  emptyConvTitle: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#0F172A',
    marginTop: 8,
  },
  emptyConvSubtitle: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 16,
  },
  emptyStartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2563EB',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    marginTop: 14,
    gap: 6,
  },
  emptyStartBtnText: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  centerLoading: {
    paddingVertical: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  threadMessagesArea: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  threadCenterLoading: {
    flex: 1,
  },
  loadingText: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 8,
  },

  /* Modals */
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  actionSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
    gap: 12,
  },
  actionSheetTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#0F172A',
    marginBottom: 4,
  },
  actionSheetItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  actionIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionIconBlue: { backgroundColor: '#EFF6FF' },
  actionIconPurple: { backgroundColor: '#F3E8FF' },
  actionIconAmber: { backgroundColor: '#FEF3C7' },
  actionItemTextCol: { flex: 1 },
  actionItemTitle: { fontSize: 13, fontWeight: 'bold', color: '#0F172A' },
  actionItemDesc: { fontSize: 11, color: '#64748B', marginTop: 1 },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  modalContainer: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
    maxHeight: '88%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  modalHeaderTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#0F172A',
  },
  modalSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginVertical: 10,
    gap: 6,
  },
  modalSearchInput: {
    flex: 1,
    fontSize: 12,
    color: '#0F172A',
    padding: 0,
  },
  modalListHeight380: {
    maxHeight: 380,
  },
  modalScrollHeight420: {
    maxHeight: 420,
  },
  modalScrollHeight400: {
    maxHeight: 400,
  },
  userDirectoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 10,
  },
  userDirAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  userDirAvatarText: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  userDirInfo: { flex: 1 },
  userDirName: { fontSize: 13, fontWeight: 'bold', color: '#0F172A' },
  userDirSub: { fontSize: 11, color: '#64748B', marginTop: 1 },

  formLabel: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#334155',
    marginBottom: 4,
    marginTop: 8,
    textTransform: 'uppercase',
  },
  formLabelSpaced: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#334155',
    marginBottom: 4,
    marginTop: 12,
    textTransform: 'uppercase',
  },
  formInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    color: '#0F172A',
  },
  formInputMultiline: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    color: '#0F172A',
    height: 60,
    textAlignVertical: 'top',
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
  },
  toggleLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1E293B',
  },
  memberSelectionContainer: {
    maxHeight: 180,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 8,
  },
  memberCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    gap: 8,
  },
  memberCheckRowSelected: {
    backgroundColor: '#EFF6FF',
    borderRadius: 6,
  },
  checkboxBox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxBoxActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  whiteCheckMark: {
    fontSize: 11,
    color: '#FFFFFF',
    fontWeight: 'bold',
  },
  memberCheckInfo: { flex: 1 },
  memberCheckName: { fontSize: 12, fontWeight: '600', color: '#0F172A' },
  memberCheckDept: { fontSize: 10, color: '#64748B' },
  priorityPillRow: {
    flexDirection: 'row',
    gap: 6,
  },
  priorityPill: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  priorityPillActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  priorityPillText: {
    fontSize: 11,
    color: '#475569',
    fontWeight: '600',
  },
  priorityPillTextActive: {
    color: '#FFFFFF',
    fontWeight: 'bold',
  },
  deptPillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  deptPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  deptPillActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  deptPillText: {
    fontSize: 11,
    color: '#475569',
    fontWeight: '600',
  },
  deptPillTextActive: {
    color: '#FFFFFF',
    fontWeight: 'bold',
  },
  modalSubmitBtn: {
    backgroundColor: '#2563EB',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 16,
  },
  modalSubmitBtnText: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  btnDisabled: {
    opacity: 0.6,
  },
  emptyBox: {
    paddingVertical: 20,
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: 12,
    color: '#94A3B8',
  },
  modalLoadingBox: {
    paddingVertical: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalLoadingText: {
    marginTop: 8,
    fontSize: 12,
    color: '#64748B',
  },

  // Message Image Thumbnail
  messageImageCard: {
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 6,
    backgroundColor: '#E2E8F0',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.08)',
  },
  messageImageThumb: {
    width: 220,
    height: 160,
    borderRadius: 12,
  },
  imageThumbWrap: {
    backgroundColor: '#E2E8F0',
    overflow: 'hidden',
  },
  imageLoadingOverlay: {
    backgroundColor: 'rgba(241, 245, 249, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  imagePlaceholderBox: {
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  imagePlaceholderText: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '500',
  },

  // Message Document Card
  docAttachmentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 12,
    marginBottom: 4,
    width: '100%',
  },
  docAttachmentCardMe: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
  },
  docAttachmentCardOther: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  docIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  docIconCircleMe: {
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
  docIconCircleOther: {
    backgroundColor: '#EFF6FF',
  },
  docInfoContainer: {
    flex: 1,
    marginLeft: 10,
    marginRight: 6,
    justifyContent: 'center',
    minWidth: 0,
  },
  docTitleText: {
    fontSize: 13,
    fontWeight: '700',
  },
  docTitleTextMe: {
    color: '#FFFFFF',
  },
  docTitleTextOther: {
    color: '#0F172A',
  },
  docSubtitleText: {
    fontSize: 11,
    marginTop: 2,
  },
  docSubtitleTextMe: {
    color: 'rgba(255, 255, 255, 0.85)',
  },
  docSubtitleTextOther: {
    color: '#64748B',
  },
  docActionIconBox: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  docActionIconBoxMe: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  docActionIconBoxOther: {
    backgroundColor: '#EFF6FF',
  },

  // Attachment Modal (Gallery vs File)
  attachmentModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end',
  },
  attachmentModalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
  },
  attachmentModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    marginBottom: 16,
  },
  attachmentModalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
  },
  attachmentOptionsRow: {
    flexDirection: 'row',
    gap: 14,
    justifyContent: 'center',
  },
  attachmentOptionCard: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    paddingVertical: 18,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachmentOptionIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  attachmentOptionLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1E293B',
    marginBottom: 2,
  },
  attachmentOptionSub: {
    fontSize: 11,
    color: '#64748B',
    textAlign: 'center',
  },

  // Fullscreen Big Image Modal
  imageModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.94)',
  },
  imageModalHeader: {
    paddingTop: Platform.OS === 'ios' ? 50 : 20,
    paddingHorizontal: 16,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  imageModalFileName: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
    marginRight: 12,
  },
  imageModalCloseBtn: {
    padding: 6,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderRadius: 20,
  },
  imageModalImageContainer: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
  },
  imageModalBigImage: {
    width: '100%',
    height: '100%',
  },

  // Document Modal (View & Download)
  docModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end',
  },
  docModalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: Platform.OS === 'ios' ? 52 : 32,
  },
  docModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    marginBottom: 16,
  },
  docModalFileMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 12,
    marginRight: 10,
  },
  docModalFileIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  docModalFileDetails: {
    flex: 1,
  },
  docModalFileName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  docModalFileSize: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  docModalCloseBtn: {
    padding: 4,
  },
  docModalButtonsRow: {
    flexDirection: 'column',
    gap: 10,
  },
  docViewActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#2563EB',
    borderRadius: 14,
    paddingVertical: 14,
  },
  docViewActionText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  docDownloadActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 14,
    paddingVertical: 14,
  },
  docDownloadActionText: {
    color: '#17365D',
    fontSize: 14,
    fontWeight: '700',
  },
  threadPinnedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  threadPinnedBtnActive: {
    backgroundColor: '#FDE68A',
  },
  threadPinnedBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  threadPinnedBtnTextActive: {
    color: '#17365D',
  },
  pinnedStripBox: {
    backgroundColor: '#FFFBEB',
    borderBottomWidth: 1,
    borderBottomColor: '#FDE68A',
    paddingHorizontal: 14,
    paddingVertical: 8,
    maxHeight: 130,
  },
  pinnedStripHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  pinnedStripTitle: {
    fontSize: 10,
    fontWeight: '800',
    color: '#92400E',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  pinnedStripHideText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B45309',
  },
  pinnedStripScroll: {
    maxHeight: 88,
  },
  pinnedStripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 4,
    gap: 8,
  },
  pinnedStripItemText: {
    flex: 1,
    fontSize: 11.5,
    color: '#334155',
  },
  pinnedStripSender: {
    fontWeight: '700',
    color: '#92400E',
  },
  pinnedStripJump: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#2878C7',
  },
  messageColWrap: {
    maxWidth: '84%',
  },
  messageColMe: {
    alignItems: 'flex-end',
  },
  messageColOther: {
    alignItems: 'flex-start',
  },
  forwardedLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },
  forwardedLabelText: {
    fontSize: 10,
    fontWeight: '600',
    fontStyle: 'italic',
  },
  forwardedLabelMe: {
    color: '#E0F2FE',
  },
  forwardedLabelOther: {
    color: '#94A3B8',
  },
  replyQuoteBox: {
    borderLeftWidth: 3,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginBottom: 6,
  },
  replyQuoteBoxMe: {
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderLeftColor: 'rgba(255, 255, 255, 0.75)',
  },
  replyQuoteBoxOther: {
    backgroundColor: '#F1F5F9',
    borderLeftColor: '#2878C7',
  },
  replyQuoteSenderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  replyQuoteSender: {
    fontSize: 10,
    fontWeight: '700',
  },
  replyQuoteSenderMe: {
    color: '#FFFFFF',
  },
  replyQuoteSenderOther: {
    color: '#17365D',
  },
  replyQuoteText: {
    fontSize: 11,
    marginTop: 2,
  },
  replyQuoteTextMe: {
    color: 'rgba(255, 255, 255, 0.85)',
  },
  replyQuoteTextOther: {
    color: '#64748B',
  },
  deletedMessageText: {
    fontSize: 12.5,
    fontStyle: 'italic',
  },
  msgPinIndicator: {
    marginRight: 4,
  },
  msgEditedTag: {
    fontSize: 9,
    marginRight: 4,
  },
  reactionPillActive: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#93C5FD',
  },
  reactionCountTextActive: {
    color: '#2878C7',
  },
  replyingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 12,
    marginBottom: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 12,
  },
  replyingBannerTextCol: {
    flex: 1,
    minWidth: 0,
  },
  replyingBannerTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#17365D',
  },
  replyingBannerSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  modalBackdropCenter: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalBackdropBottom: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  reactionModalBox: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
  },
  reactionModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  reactionModalTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  reactionEmojiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'center',
  },
  reactionEmojiCell: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reactionEmojiCellText: {
    fontSize: 22,
  },
  actionSheetBox: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 16,
    paddingHorizontal: 16,
  },
  actionSheetEmojiBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 6,
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    marginBottom: 12,
  },
  actionSheetEmojiBtn: {
    padding: 4,
  },
  actionSheetEmojiText: {
    fontSize: 22,
  },
  actionSheetList: {
    gap: 4,
  },
  msgActionSheetItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  msgActionSheetItemText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1E293B',
  },
  sheetModalCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 16,
    maxHeight: '85%',
  },
  sheetModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  sheetHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sheetHeaderIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetHeaderTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
  },
  sheetHeaderSub: {
    fontSize: 11,
    color: '#64748B',
  },
  forwardPreviewBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 10,
    marginTop: 12,
  },
  forwardPreviewMeta: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#64748B',
    marginBottom: 3,
  },
  forwardPreviewText: {
    fontSize: 12.5,
    color: '#334155',
  },
  sheetSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 42,
    marginTop: 12,
  },
  sheetSearchInput: {
    flex: 1,
    fontSize: 13,
    color: '#0F172A',
  },
  sheetScrollArea: {
    maxHeight: 310,
    marginTop: 12,
  },
  sheetGroupLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#94A3B8',
    letterSpacing: 0.7,
    marginBottom: 6,
  },
  sheetSelectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    marginBottom: 6,
  },
  sheetSelectRowActive: {
    borderColor: '#2878C7',
    backgroundColor: '#EFF6FF',
  },
  sheetSelectInfo: {
    flex: 1,
    marginRight: 10,
  },
  sheetSelectName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B',
  },
  sheetSelectSub: {
    fontSize: 10.5,
    color: '#64748B',
    marginTop: 1,
  },
  sheetCheckBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetCheckBoxOn: {
    backgroundColor: '#2878C7',
    borderColor: '#2878C7',
  },
  sheetFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    marginTop: 8,
  },
  sheetSelectedCount: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  sheetFooterBtns: {
    flexDirection: 'row',
    gap: 8,
  },
  sheetFooterBtnsRight: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    marginTop: 10,
  },
  sheetCancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  sheetCancelText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
  },
  sheetPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#2878C7',
  },
  sheetPrimaryText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  taskFieldLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#334155',
    marginTop: 10,
    marginBottom: 5,
  },
  taskTextInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: '#0F172A',
    backgroundColor: '#FFFFFF',
  },
  taskTextArea: {
    minHeight: 74,
    textAlignVertical: 'top',
  },
  taskPriorityRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  taskPriorityChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
  },
  taskPriorityChipActive: {
    borderColor: '#2878C7',
    backgroundColor: '#EFF6FF',
  },
  taskPriorityChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  taskPriorityChipTextActive: {
    color: '#1D4ED8',
  },
  taskChipRow: {
    gap: 8,
    paddingVertical: 4,
  },
  taskSelectChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  taskSelectChipActive: {
    borderColor: '#059669',
    backgroundColor: '#ECFDF5',
  },
  taskSelectChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  taskSelectChipTextActive: {
    color: '#065F46',
  },
  compactPromptBox: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
  },
  compactPromptTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 10,
  },
  inlineCodeText: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 12,
    borderRadius: 4,
  },
  inlineCodeTextMe: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    color: '#FFFFFF',
  },
  inlineCodeTextOther: {
    backgroundColor: '#F1F5F9',
    color: '#BE123C',
  },
  inlineLinkText: {
    textDecorationLine: 'underline',
    fontWeight: '600',
  },
  inlineLinkMe: {
    color: '#E0F2FE',
  },
  inlineLinkOther: {
    color: '#2563EB',
  },
  kbResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    marginBottom: 8,
    backgroundColor: '#FFFFFF',
  },
  kbResultTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  kbResultSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  kbInsertTag: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#2878C7',
  },
  detailsTabsRow: {
    flexDirection: 'row',
    gap: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingTop: 10,
  },
  detailsTabBtn: {
    paddingBottom: 9,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  detailsTabBtnActive: {
    borderBottomColor: '#2878C7',
  },
  detailsTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#94A3B8',
  },
  detailsTabTextActive: {
    color: '#2878C7',
  },
  detailsOverviewWrap: {
    paddingTop: 14,
    paddingBottom: 8,
    gap: 12,
  },
  detailsHeroCard: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  detailsHeroAvatar: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  detailsHeroAvatarText: {
    fontSize: 22,
    fontWeight: '800',
    color: '#2878C7',
  },
  detailsHeroTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
    textAlign: 'center',
  },
  detailsHeroSub: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 3,
  },
  detailsMetaBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    gap: 8,
  },
  detailsMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  detailsMetaLabel: {
    fontSize: 12,
    color: '#64748B',
  },
  detailsMetaValue: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
  },
  detailsPrefSection: {
    gap: 8,
  },
  detailsPrefBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  detailsPrefLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1E293B',
  },
  detailsPrefBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: '#F1F5F9',
  },
  detailsPrefBadgeWarn: {
    backgroundColor: '#FEF3C7',
  },
  detailsPrefBadgeDark: {
    backgroundColor: '#1E293B',
  },
  detailsPrefBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  detailsPrefBadgeTextWarn: {
    color: '#92400E',
  },
  detailsPrefBadgeTextDark: {
    color: '#FFFFFF',
  },
  detailsMemberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#F1F5F9',
  },
  detailsRoleChip: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  detailsRoleText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#2563EB',
  },
  detailsFileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#F1F5F9',
  },
  detailsEmptyText: {
    textAlign: 'center',
    color: '#94A3B8',
    fontSize: 12.5,
    paddingVertical: 24,
  },
  audioAttachmentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 210,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    marginBottom: 4,
  },
  audioAttachmentCardMe: {
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  audioAttachmentCardOther: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  audioPlayBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  audioPlayBtnMe: {
    backgroundColor: '#FFFFFF',
  },
  audioPlayBtnOther: {
    backgroundColor: '#2563EB',
  },
  audioMetaCol: {
    flex: 1,
    gap: 4,
  },
  audioTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  audioTitleText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
  },
  audioTitleTextMe: {
    color: '#FFFFFF',
  },
  audioTitleTextOther: {
    color: '#0F172A',
  },
  audioProgressTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    width: '100%',
  },
  audioProgressTrackMe: {
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
  audioProgressTrackOther: {
    backgroundColor: '#CBD5E1',
  },
  audioProgressFill: {
    height: 4,
    borderRadius: 2,
  },
  audioProgressFillMe: {
    backgroundColor: '#FFFFFF',
  },
  audioProgressFillOther: {
    backgroundColor: '#2563EB',
  },
  audioDurationText: {
    fontSize: 10,
  },
  audioDurationTextMe: {
    color: 'rgba(255, 255, 255, 0.85)',
  },
  audioDurationTextOther: {
    color: '#64748B',
  },
});
