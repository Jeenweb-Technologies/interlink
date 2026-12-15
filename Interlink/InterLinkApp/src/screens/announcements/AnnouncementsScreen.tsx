import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Modal,
  Alert,
  Platform,
  KeyboardAvoidingView,
  RefreshControl,
  Linking,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { pick, types, isErrorWithCode, errorCodes } from '@react-native-documents/picker';
import {
  Megaphone,
  Plus,
  Search,
  Pin,
  Archive,
  Trash2,
  Edit2,
  Eye,
  MessageSquare,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Newspaper,
  Scale,
  Wrench,
  Calendar,
  Paperclip,
  Users,
  PieChart,
  Send,
  X,
  FileCheck,
  Download,
  ChevronRight,
  ArchiveRestore,
} from 'lucide-react-native';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { AppHeader } from '../../components/common/AppHeader';
import { DateTimePickerField } from '../../components/common/DateTimePickerField';
import { NoPermissionView } from '../../components/common/NoPermissionView';
import {
  getAnnouncements,
  getAnnouncementStats,
  createAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
  togglePinAnnouncement,
  toggleArchiveAnnouncement,
  recordAnnouncementView,
  recordBatchAnnouncementViews,
  acknowledgeAnnouncement,
  getAcknowledgementReport,
  getAnnouncementComments,
  addAnnouncementComment,
  deleteAnnouncementComment,
  getAudienceTargets,
  resolveAnnouncementAttachmentUrl,
  AnnouncementItem,
  AnnouncementStats,
  AnnouncementComment,
  AnnouncementAttachment,
  AudienceTargetsResponse,
  AcknowledgementReportResponse,
} from '../../api/announcementApi';
import { theme } from '../../constants/theme';
import { useAuthStore } from '../../store/authStore';
import { usePermissionStore } from '../../store/permissionStore';
import { RootStackParamList } from '../../navigation/types';

type FeedTab = 'all' | 'pinned' | 'unacknowledged' | 'archive';

interface CategoryMeta {
  id: string;
  label: string;
  accentColor: string;
  badgeBg: string;
  badgeText: string;
}

const CATEGORIES: CategoryMeta[] = [
  { id: 'all', label: 'All Categories', accentColor: '#2563EB', badgeBg: '#EFF6FF', badgeText: '#1D4ED8' },
  { id: 'general', label: 'General Notice', accentColor: '#4F46E5', badgeBg: '#EEF2FF', badgeText: '#4338CA' },
  { id: 'news', label: 'Company News', accentColor: '#0284C7', badgeBg: '#F0F9FF', badgeText: '#0369A1' },
  { id: 'policy', label: 'Policy Change', accentColor: '#7C3AED', badgeBg: '#F5F3FF', badgeText: '#6D28D9' },
  { id: 'emergency', label: 'Urgent Alert', accentColor: '#E11D48', badgeBg: '#FFF1F2', badgeText: '#BE123C' },
  { id: 'event', label: 'Company Event', accentColor: '#D97706', badgeBg: '#FFFBEB', badgeText: '#B45309' },
  { id: 'maintenance', label: 'IT / Maintenance', accentColor: '#0D9488', badgeBg: '#F0FDFA', badgeText: '#0F766E' },
];

const CREATE_CATEGORIES = CATEGORIES.filter((c) => c.id !== 'all');

const PRIORITIES = [
  { id: 'low', label: 'Low', bg: '#F1F5F9', text: '#475569', border: '#E2E8F0' },
  { id: 'normal', label: 'Normal', bg: '#EFF6FF', text: '#1D4ED8', border: '#BFDBFE' },
  { id: 'high', label: 'High', bg: '#FFFBEB', text: '#B45309', border: '#FDE68A' },
  { id: 'urgent', label: 'Urgent', bg: '#FFF1F2', text: '#BE123C', border: '#FECDD3' },
] as const;

const getCategoryMeta = (catId?: string): CategoryMeta => {
  const key = (catId || 'general').toLowerCase();
  return CATEGORIES.find((c) => c.id === key) || CATEGORIES[1];
};

const renderCategoryIcon = (catId: string, color: string, size = 12) => {
  switch ((catId || 'general').toLowerCase()) {
    case 'news':
      return <Newspaper size={size} color={color} />;
    case 'policy':
      return <Scale size={size} color={color} />;
    case 'emergency':
      return <AlertTriangle size={size} color={color} />;
    case 'event':
      return <Calendar size={size} color={color} />;
    case 'maintenance':
      return <Wrench size={size} color={color} />;
    default:
      return <Megaphone size={size} color={color} />;
  }
};

const formatDateShort = (val?: string | null): string => {
  if (!val) return '';
  const d = new Date(val);
  if (isNaN(d.getTime())) return val;
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
};

const formatDateTimeShort = (val?: string | null): string => {
  if (!val) return '';
  const d = new Date(val);
  if (isNaN(d.getTime())) return val;
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const splitDateAndTime = (val?: string | null): { date: string; time: string } => {
  if (!val) return { date: '', time: '' };
  const d = new Date(val);
  if (isNaN(d.getTime())) return { date: '', time: '' };
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
};

interface PickedFile {
  uri: string;
  name: string;
  size?: number;
  type: string;
}

export const AnnouncementsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<RouteProp<RootStackParamList, 'AnnouncementsScreen'>>();
  const insets = useSafeAreaInsets();
  const { user } = useAuthStore();
  const { hasPermission, isAdmin: isPermAdmin, permissions } = usePermissionStore();

  const role = (user?.role || '').toLowerCase();
  const isAdmin =
    role === 'admin' ||
    role === 'super admin' ||
    role === 'super_admin' ||
    role === 'developer' ||
    isPermAdmin;

  const canRead = hasPermission('announcements', 'read');
  const canCreate =
    hasPermission('announcements', 'write') ||
    (canRead && Boolean((user as any)?.can_write_announcements));

  // Feed & Stats State
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [stats, setStats] = useState<AnnouncementStats>({
    total_active: 0,
    pinned_count: 0,
    unacknowledged_count: 0,
    urgent_count: 0,
    archived_count: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [activeTab, setActiveTab] = useState<FeedTab>('all');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedPriority, setSelectedPriority] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedCards, setExpandedCards] = useState<Record<number, boolean>>({});
  const [acknowledgingIds, setAcknowledgingIds] = useState<Record<number, boolean>>({});

  // Audience metadata
  const [audienceTargets, setAudienceTargets] = useState<AudienceTargetsResponse>({
    departments: [],
    teams: [],
    users: [],
  });

  // View Modal
  const [viewingAnnouncement, setViewingAnnouncement] = useState<AnnouncementItem | null>(null);

  // Comments Modal
  const [commentAnnouncement, setCommentAnnouncement] = useState<AnnouncementItem | null>(null);
  const [comments, setComments] = useState<AnnouncementComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);

  // Acknowledgement Report Modal
  const [reportModalAnnouncementId, setReportModalAnnouncementId] = useState<number | null>(null);
  const [reportData, setReportData] = useState<AcknowledgementReportResponse | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [reportStatusFilter, setReportStatusFilter] = useState<'all' | 'acknowledged' | 'viewed' | 'not_viewed'>('all');
  const [reportSearch, setReportSearch] = useState('');

  // Create / Edit Modal
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingAnnouncement, setEditingAnnouncement] = useState<AnnouncementItem | null>(null);
  const [composeTab, setComposeTab] = useState<'compose' | 'preview'>('compose');
  const [submittingCreate, setSubmittingCreate] = useState(false);
  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState('general');
  const [formPriority, setFormPriority] = useState('normal');
  const [formTargetType, setFormTargetType] = useState<'company' | 'department' | 'team' | 'users'>('company');
  const [formTargetIds, setFormTargetIds] = useState<number[]>([]);
  const [audienceSearch, setAudienceSearch] = useState('');
  const [formSummary, setFormSummary] = useState('');
  const [formContent, setFormContent] = useState('');
  const [formIsPinned, setFormIsPinned] = useState(false);
  const [formRequiresAck, setFormRequiresAck] = useState(false);
  const [formAckPrompt, setFormAckPrompt] = useState(
    'I acknowledge that I have read and understood this announcement'
  );
  const [formAllowComments, setFormAllowComments] = useState(true);
  const [formIsScheduled, setFormIsScheduled] = useState(false);
  const [formPublishDate, setFormPublishDate] = useState('');
  const [formPublishTime, setFormPublishTime] = useState('');
  const [formHasExpiry, setFormHasExpiry] = useState(false);
  const [formExpiryDate, setFormExpiryDate] = useState('');
  const [formExpiryTime, setFormExpiryTime] = useState('');
  const [existingAttachments, setExistingAttachments] = useState<AnnouncementAttachment[]>([]);
  const [stagedFiles, setStagedFiles] = useState<PickedFile[]>([]);

  const modalBottomPadding = Math.max(insets.bottom, Platform.OS === 'android' ? 28 : 20) + 12;

  const fetchFeed = useCallback(async () => {
    try {
      setLoading(true);
      const [feedRes, statsRes] = await Promise.all([
        getAnnouncements({
          is_archived: activeTab === 'archive',
          only_pinned: activeTab === 'pinned',
          only_unacknowledged: activeTab === 'unacknowledged',
          category: selectedCategory !== 'all' ? selectedCategory : undefined,
          priority: selectedPriority !== 'all' ? selectedPriority : undefined,
          search: searchQuery.trim() || undefined,
        }),
        getAnnouncementStats().catch(() => null),
      ]);

      if (feedRes?.success) {
        const list = feedRes.announcements || (feedRes.data as any)?.announcements || [];
        const normalized: AnnouncementItem[] = Array.isArray(list) ? list : [];
        setAnnouncements(normalized);

        const unviewedIds = normalized.filter((a) => !a.viewed_by_me).map((a) => a.id);
        if (unviewedIds.length > 0) {
          recordBatchAnnouncementViews(unviewedIds)
            .then(() => {
              setAnnouncements((prev) =>
                prev.map((a) =>
                  unviewedIds.includes(a.id)
                    ? { ...a, viewed_by_me: true, views_count: (a.views_count || 0) + 1 }
                    : a
                )
              );
            })
            .catch(() => {});
        }
      }

      if (statsRes?.success) {
        const s = statsRes.stats || (statsRes.data as any)?.stats;
        if (s) setStats(s);
      }
    } catch {
      // Keep graceful UI
    } finally {
      setLoading(false);
    }
  }, [activeTab, selectedCategory, selectedPriority, searchQuery]);

  const loadTargets = useCallback(async () => {
    try {
      const res = await getAudienceTargets();
      if (res.success) {
        const targets = res.targets || (res.data as any)?.targets;
        if (targets) {
          setAudienceTargets({
            departments: targets.departments || [],
            teams: targets.teams || [],
            users: targets.users || [],
          });
        }
      }
    } catch {
      // Ignore secondary lookup error
    }
  }, []);

  useEffect(() => {
    if (!canRead) return;
    loadTargets();
  }, [canRead, loadTargets]);

  useEffect(() => {
    if (!canRead) return;
    fetchFeed();
  }, [canRead, fetchFeed]);

  // Support deep link openCreate
  useEffect(() => {
    if (route.params?.openCreate && canCreate) {
      openCreateModal(null);
    }
  }, [route.params?.openCreate, canCreate]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([fetchFeed(), loadTargets()]);
    } finally {
      setRefreshing(false);
    }
  };

  // Acknowledge announcement
  const handleAcknowledge = async (announcementId: number) => {
    setAcknowledgingIds((prev) => ({ ...prev, [announcementId]: true }));
    try {
      const res = await acknowledgeAnnouncement(announcementId);
      if (res.success) {
        const nowIso = new Date().toISOString();
        setAnnouncements((prev) =>
          prev.map((a) =>
            a.id === announcementId
              ? {
                  ...a,
                  acknowledged_by_me: true,
                  my_acknowledged_at: nowIso,
                  acknowledgements_count: (a.acknowledgements_count || 0) + 1,
                }
              : a
          )
        );
        setViewingAnnouncement((prev) =>
          prev && prev.id === announcementId
            ? {
                ...prev,
                acknowledged_by_me: true,
                my_acknowledged_at: nowIso,
                acknowledgements_count: (prev.acknowledgements_count || 0) + 1,
              }
            : prev
        );
        getAnnouncementStats()
          .then((s) => {
            const st = s?.stats || (s?.data as any)?.stats;
            if (st) setStats(st);
          })
          .catch(() => {});
        Alert.alert('Confirmed', 'Your acknowledgement has been recorded.');
      } else {
        Alert.alert('Notice', res.message || 'Failed to acknowledge announcement.');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to acknowledge announcement.');
    } finally {
      setAcknowledgingIds((prev) => ({ ...prev, [announcementId]: false }));
    }
  };

  // Pin / Unpin
  const handleTogglePin = async (ann: AnnouncementItem) => {
    try {
      const nextPinned = !ann.is_pinned;
      const res = await togglePinAnnouncement(ann.id, nextPinned);
      if (res.success) {
        fetchFeed();
        if (viewingAnnouncement?.id === ann.id) {
          setViewingAnnouncement((prev) => (prev ? { ...prev, is_pinned: nextPinned } : prev));
        }
      } else {
        Alert.alert('Notice', res.message || 'Failed to update pin status.');
      }
    } catch {
      Alert.alert('Error', 'Failed to update pin status.');
    }
  };

  // Archive / Restore
  const handleToggleArchive = (ann: AnnouncementItem) => {
    const label = ann.is_archived ? 'restore to feed' : 'archive';
    Alert.alert(
      ann.is_archived ? 'Restore Announcement' : 'Archive Announcement',
      `Are you sure you want to ${label} this announcement?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: ann.is_archived ? 'Restore' : 'Archive',
          onPress: async () => {
            try {
              const res = await toggleArchiveAnnouncement(ann.id, !ann.is_archived);
              if (res.success) {
                setViewingAnnouncement(null);
                fetchFeed();
              } else {
                Alert.alert('Notice', res.message || 'Failed to update archive status.');
              }
            } catch {
              Alert.alert('Error', 'Failed to update archive status.');
            }
          },
        },
      ]
    );
  };

  // Delete
  const handleDeleteAnnouncement = (id: number) => {
    Alert.alert(
      'Delete Announcement',
      'Are you sure you want to permanently delete this announcement?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await deleteAnnouncement(id);
              if (res.success) {
                setViewingAnnouncement(null);
                setAnnouncements((prev) => prev.filter((a) => a.id !== id));
                getAnnouncementStats()
                  .then((s) => {
                    const st = s?.stats || (s?.data as any)?.stats;
                    if (st) setStats(st);
                  })
                  .catch(() => {});
              } else {
                Alert.alert('Notice', res.message || 'Failed to delete announcement.');
              }
            } catch {
              Alert.alert('Error', 'Failed to delete announcement.');
            }
          },
        },
      ]
    );
  };

  // Open View Modal & Record View
  const handleOpenView = async (ann: AnnouncementItem) => {
    setViewingAnnouncement(ann);
    try {
      const res = await recordAnnouncementView(ann.id);
      if (res.success) {
        const newCount = res.views_count || (ann.viewed_by_me ? ann.views_count : (ann.views_count || 0) + 1);
        setAnnouncements((prev) =>
          prev.map((a) =>
            a.id === ann.id ? { ...a, viewed_by_me: true, views_count: newCount } : a
          )
        );
        setViewingAnnouncement((prev) =>
          prev && prev.id === ann.id ? { ...prev, viewed_by_me: true, views_count: newCount } : prev
        );
      }
    } catch {
      // Ignore view logging errors
    }
  };

  // Open Attachment URL
  const handleOpenAttachment = async (att: AnnouncementAttachment) => {
    try {
      const fullUrl = await resolveAnnouncementAttachmentUrl(att.url);
      if (!fullUrl) return;
      await Linking.openURL(fullUrl);
    } catch {
      Alert.alert('Open Failed', `Unable to open attachment "${att.name}".`);
    }
  };

  // Comments Drawer / Modal
  const openCommentsModal = async (ann: AnnouncementItem) => {
    setCommentAnnouncement(ann);
    setCommentText('');
    setLoadingComments(true);
    try {
      const res = await getAnnouncementComments(ann.id);
      if (res.success) {
        const list = res.comments || (res.data as any)?.comments || [];
        setComments(Array.isArray(list) ? list : []);
      }
    } catch {
      Alert.alert('Error', 'Failed to load comments.');
    } finally {
      setLoadingComments(false);
    }
  };

  const handleAddComment = async () => {
    if (!commentAnnouncement || !commentText.trim()) return;
    try {
      setSubmittingComment(true);
      const res = await addAnnouncementComment(commentAnnouncement.id, {
        comment_text: commentText.trim(),
      });
      if (res.success) {
        const created = res.comment || (res.data as any)?.comment;
        if (created) {
          setComments((prev) => [...prev, created]);
        }
        setCommentText('');
        setAnnouncements((prev) =>
          prev.map((a) =>
            a.id === commentAnnouncement.id
              ? { ...a, comments_count: (a.comments_count || 0) + 1 }
              : a
          )
        );
      } else {
        Alert.alert('Notice', res.message || 'Failed to post comment.');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to post comment.');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleDeleteComment = (commentId: number) => {
    Alert.alert('Delete Comment', 'Delete this comment?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            const res = await deleteAnnouncementComment(commentId);
            if (res.success) {
              setComments((prev) => prev.filter((c) => c.id !== commentId));
              if (commentAnnouncement) {
                setAnnouncements((prev) =>
                  prev.map((a) =>
                    a.id === commentAnnouncement.id
                      ? { ...a, comments_count: Math.max(0, (a.comments_count || 1) - 1) }
                      : a
                  )
                );
              }
            }
          } catch {
            Alert.alert('Error', 'Failed to delete comment.');
          }
        },
      },
    ]);
  };

  // Acknowledgement Report Modal
  const openReportModal = async (announcementId: number) => {
    setReportModalAnnouncementId(announcementId);
    setReportStatusFilter('all');
    setReportSearch('');
    setLoadingReport(true);
    try {
      const res = await getAcknowledgementReport(announcementId);
      if (res.success) {
        const rep = res.report || (res.data as any)?.report || null;
        setReportData(rep);
      } else {
        Alert.alert('Notice', res.message || 'Failed to load acknowledgement report.');
      }
    } catch {
      Alert.alert('Error', 'Failed to load acknowledgement report.');
    } finally {
      setLoadingReport(false);
    }
  };

  // Create / Edit Modal Setup
  const openCreateModal = (ann: AnnouncementItem | null) => {
    setEditingAnnouncement(ann);
    setComposeTab('compose');
    setAudienceSearch('');
    if (ann) {
      setFormTitle(ann.title || '');
      setFormCategory(ann.category || 'general');
      setFormPriority(ann.priority || 'normal');
      setFormTargetType((ann.target_type as any) || 'company');
      setFormTargetIds(Array.isArray(ann.target_ids) ? ann.target_ids.map(Number) : []);
      setFormSummary(ann.summary || '');
      setFormContent(ann.content || '');
      setFormIsPinned(Boolean(ann.is_pinned));
      setFormRequiresAck(Boolean(ann.requires_acknowledgement));
      setFormAckPrompt(
        ann.acknowledgement_prompt ||
          'I acknowledge that I have read and understood this announcement'
      );
      setFormAllowComments(ann.allow_comments !== false);

      if (ann.publish_at && new Date(ann.publish_at) > new Date()) {
        const { date, time } = splitDateAndTime(ann.publish_at);
        setFormIsScheduled(true);
        setFormPublishDate(date);
        setFormPublishTime(time || '09:00');
      } else {
        setFormIsScheduled(false);
        setFormPublishDate('');
        setFormPublishTime('');
      }

      if (ann.expires_at) {
        const { date, time } = splitDateAndTime(ann.expires_at);
        setFormHasExpiry(true);
        setFormExpiryDate(date);
        setFormExpiryTime(time || '18:00');
      } else {
        setFormHasExpiry(false);
        setFormExpiryDate('');
        setFormExpiryTime('');
      }

      setExistingAttachments(Array.isArray(ann.attachments) ? ann.attachments : []);
      setStagedFiles([]);
    } else {
      setFormTitle('');
      setFormCategory('general');
      setFormPriority('normal');
      setFormTargetType('company');
      setFormTargetIds([]);
      setFormSummary('');
      setFormContent('');
      setFormIsPinned(false);
      setFormRequiresAck(false);
      setFormAckPrompt('I acknowledge that I have read and understood this announcement');
      setFormAllowComments(true);
      setFormIsScheduled(false);
      setFormPublishDate('');
      setFormPublishTime('09:00');
      setFormHasExpiry(false);
      setFormExpiryDate('');
      setFormExpiryTime('18:00');
      setExistingAttachments([]);
      setStagedFiles([]);
    }
    setIsCreateModalOpen(true);
  };

  const handlePickFiles = async () => {
    try {
      const picked = await pick({ type: [types.allFiles], allowMultiSelection: true });
      if (!picked || picked.length === 0) return;
      if (picked.length + stagedFiles.length + existingAttachments.length > 10) {
        Alert.alert('Limit Reached', 'Maximum 10 attachments allowed.');
        return;
      }
      const mapped: PickedFile[] = picked.map((p) => ({
        uri: p.uri,
        name: p.name || 'attachment',
        size: p.size || 0,
        type: p.type || 'application/octet-stream',
      }));
      setStagedFiles((prev) => [...prev, ...mapped]);
    } catch (err) {
      if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) return;
      Alert.alert('Picker Error', 'Unable to pick files.');
    }
  };

  const handleToggleTargetId = (id: number) => {
    const numId = Number(id);
    setFormTargetIds((prev) =>
      prev.includes(numId) ? prev.filter((item) => item !== numId) : [...prev, numId]
    );
  };

  const handleSaveAnnouncement = async () => {
    if (!formTitle.trim()) {
      Alert.alert('Required', 'Please enter an announcement title.');
      return;
    }
    if (!formContent.trim()) {
      Alert.alert('Required', 'Please enter the announcement message content.');
      return;
    }
    if (formTargetType !== 'company' && formTargetIds.length === 0) {
      Alert.alert(
        'Target Required',
        `Please select at least one ${
          formTargetType === 'department' ? 'department' : formTargetType === 'team' ? 'team' : 'user'
        }.`
      );
      return;
    }
    if (formIsScheduled && !formPublishDate) {
      Alert.alert('Required', 'Please choose a scheduled publish date.');
      return;
    }
    if (formHasExpiry && !formExpiryDate) {
      Alert.alert('Required', 'Please choose an expiry date.');
      return;
    }

    try {
      setSubmittingCreate(true);
      const fd = new FormData();
      fd.append('title', formTitle.trim());
      fd.append('content', formContent);
      if (formSummary.trim()) fd.append('summary', formSummary.trim());
      fd.append('category', formCategory);
      fd.append('priority', formPriority);
      fd.append('status', formIsScheduled ? 'scheduled' : 'published');
      fd.append('target_type', formTargetType);
      fd.append('target_ids', JSON.stringify(formTargetIds));
      fd.append('is_pinned', String(formIsPinned));
      fd.append('requires_acknowledgement', String(formRequiresAck));
      fd.append('acknowledgement_prompt', formAckPrompt.trim());
      fd.append('allow_comments', String(formAllowComments));

      if (formIsScheduled && formPublishDate) {
        const t = formPublishTime || '09:00';
        fd.append('publish_at', `${formPublishDate} ${t.length === 5 ? `${t}:00` : t}`);
      } else if (!editingAnnouncement) {
        fd.append('publish_at', new Date().toISOString().slice(0, 19).replace('T', ' '));
      }

      if (formHasExpiry && formExpiryDate) {
        const t = formExpiryTime || '18:00';
        fd.append('expires_at', `${formExpiryDate} ${t.length === 5 ? `${t}:00` : t}`);
      } else {
        fd.append('expires_at', '');
      }

      fd.append('attachments', JSON.stringify(existingAttachments));
      stagedFiles.forEach((f) => fd.append('files', f as any));

      const res = editingAnnouncement
        ? await updateAnnouncement(editingAnnouncement.id, fd)
        : await createAnnouncement(fd);

      if (res.success) {
        Alert.alert(
          'Success',
          editingAnnouncement
            ? 'Announcement updated successfully.'
            : 'Announcement published successfully.'
        );
        setIsCreateModalOpen(false);
        setEditingAnnouncement(null);
        fetchFeed();
      } else {
        Alert.alert('Notice', res.message || 'Failed to save announcement.');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to save announcement.');
    } finally {
      setSubmittingCreate(false);
    }
  };

  // Filtered audience items inside Create/Edit modal
  const filteredAudienceList = useMemo(() => {
    const q = audienceSearch.trim().toLowerCase();
    if (formTargetType === 'department') {
      return audienceTargets.departments.filter(
        (d) => !q || (d.name || '').toLowerCase().includes(q)
      );
    }
    if (formTargetType === 'team') {
      return audienceTargets.teams.filter((t) => !q || (t.name || '').toLowerCase().includes(q));
    }
    if (formTargetType === 'users') {
      return audienceTargets.users.filter(
        (u) =>
          !q ||
          (u.name || '').toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q) ||
          (u.department_name || '').toLowerCase().includes(q)
      );
    }
    return [];
  }, [audienceTargets, formTargetType, audienceSearch]);

  // Filtered acknowledgement report roster
  const filteredReportAudience = useMemo(() => {
    const audience = reportData?.audience || [];
    const q = reportSearch.trim().toLowerCase();
    return audience.filter((item) => {
      if (reportStatusFilter !== 'all' && item.status !== reportStatusFilter) return false;
      if (q) {
        return (
          (item.name || '').toLowerCase().includes(q) ||
          (item.email || '').toLowerCase().includes(q) ||
          (item.department_name || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [reportData, reportStatusFilter, reportSearch]);

  if (!canRead) {
    return (
      <NoPermissionView
        moduleName="Announcements & News"
        headerTitle="Announcements & News"
        onBackPress={() => navigation.goBack()}
      />
    );
  }

  return (
    <ScreenWrapper dark={false} edges={['left', 'right']} statusBarStyle="light-content">
      <AppHeader
        title="Announcements & News"
        onBackPress={() => navigation.goBack()}
        showBack
        backgroundColor={theme.colors.primary}
        curveRadius={65}
        rightElement={
          canCreate ? (
            <TouchableOpacity
              style={styles.headerAddBtn}
              onPress={() => openCreateModal(null)}
              activeOpacity={0.8}
            >
              <Plus size={18} color="#FFFFFF" />
            </TouchableOpacity>
          ) : undefined
        }
      />

      <ScrollView
        style={styles.mainScroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 24) + 40 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={[theme.colors.primary]}
          />
        }
      >
        {/* Summary Stats Banner (2x2 Grid matching web header KPIs) */}
        <View style={styles.statsGrid}>
          <View style={styles.statCard}>
            <View style={[styles.statIconBox, { backgroundColor: '#EFF6FF' }]}>
              <Newspaper size={16} color="#1D4ED8" />
            </View>
            <View>
              <Text style={styles.statValue}>{stats.total_active || 0}</Text>
              <Text style={styles.statLabel}>Active Notices</Text>
            </View>
          </View>

          <View style={styles.statCard}>
            <View style={[styles.statIconBox, { backgroundColor: '#FFFBEB' }]}>
              <Pin size={16} color="#B45309" />
            </View>
            <View>
              <Text style={styles.statValue}>{stats.pinned_count || 0}</Text>
              <Text style={styles.statLabel}>Pinned Bulletins</Text>
            </View>
          </View>

          <View
            style={[
              styles.statCard,
              (stats.unacknowledged_count || 0) > 0 && styles.statCardHighlight,
            ]}
          >
            <View
              style={[
                styles.statIconBox,
                {
                  backgroundColor:
                    (stats.unacknowledged_count || 0) > 0 ? '#D97706' : '#F1F5F9',
                },
              ]}
            >
              <CheckCircle2
                size={16}
                color={(stats.unacknowledged_count || 0) > 0 ? '#FFFFFF' : '#475569'}
              />
            </View>
            <View style={styles.flex1}>
              <Text style={styles.statValue}>{stats.unacknowledged_count || 0}</Text>
              <Text style={styles.statLabel} numberOfLines={1}>
                Needs Confirmation
              </Text>
            </View>
          </View>

          <View style={styles.statCard}>
            <View style={[styles.statIconBox, { backgroundColor: '#FFF1F2' }]}>
              <AlertTriangle size={16} color="#BE123C" />
            </View>
            <View>
              <Text style={styles.statValue}>{stats.urgent_count || 0}</Text>
              <Text style={styles.statLabel}>Urgent Updates</Text>
            </View>
          </View>
        </View>

        {/* Quick Create Banner Button */}
        {canCreate && (
          <TouchableOpacity
            style={styles.createBannerBtn}
            onPress={() => openCreateModal(null)}
            activeOpacity={0.85}
          >
            <Plus size={16} color="#FFFFFF" />
            <Text style={styles.createBannerBtnText}>New Announcement</Text>
          </TouchableOpacity>
        )}

        {/* Search Input */}
        <View style={styles.searchWrap}>
          <Search size={16} color="#94A3B8" />
          <TextInput
            style={styles.searchInput}
            placeholder="Search announcements..."
            placeholderTextColor="#94A3B8"
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery ? (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <X size={16} color="#94A3B8" />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Primary Feed Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterTabsRow}
        >
          <TouchableOpacity
            style={[styles.feedTabBtn, activeTab === 'all' && styles.feedTabBtnActive]}
            onPress={() => setActiveTab('all')}
          >
            <Text style={[styles.feedTabText, activeTab === 'all' && styles.feedTabTextActive]}>
              All Announcements
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.feedTabBtn, activeTab === 'pinned' && styles.feedTabBtnActive]}
            onPress={() => setActiveTab('pinned')}
          >
            <Pin size={12} color={activeTab === 'pinned' ? '#FFFFFF' : '#64748B'} />
            <Text
              style={[styles.feedTabText, activeTab === 'pinned' && styles.feedTabTextActive]}
            >
              Pinned ({stats.pinned_count || 0})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.feedTabBtn,
              activeTab === 'unacknowledged' && styles.feedTabBtnAmberActive,
            ]}
            onPress={() => setActiveTab('unacknowledged')}
          >
            <CheckCircle2
              size={12}
              color={activeTab === 'unacknowledged' ? '#FFFFFF' : '#B45309'}
            />
            <Text
              style={[
                styles.feedTabText,
                activeTab === 'unacknowledged' && styles.feedTabTextActive,
              ]}
            >
              Needs Ack ({stats.unacknowledged_count || 0})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.feedTabBtn, activeTab === 'archive' && styles.feedTabBtnDarkActive]}
            onPress={() => setActiveTab('archive')}
          >
            <Archive size={12} color={activeTab === 'archive' ? '#FFFFFF' : '#64748B'} />
            <Text
              style={[styles.feedTabText, activeTab === 'archive' && styles.feedTabTextActive]}
            >
              Archive ({stats.archived_count || 0})
            </Text>
          </TouchableOpacity>
        </ScrollView>

        {/* Category Filter Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
        >
          {CATEGORIES.map((c) => {
            const active = selectedCategory === c.id;
            return (
              <TouchableOpacity
                key={c.id}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setSelectedCategory(c.id)}
              >
                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                  {c.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Priority Filter Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
        >
          <TouchableOpacity
            style={[styles.priorityChip, selectedPriority === 'all' && styles.priorityChipActive]}
            onPress={() => setSelectedPriority('all')}
          >
            <Text
              style={[
                styles.priorityChipText,
                selectedPriority === 'all' && styles.priorityChipTextActive,
              ]}
            >
              All Priorities
            </Text>
          </TouchableOpacity>
          {PRIORITIES.map((p) => {
            const active = selectedPriority === p.id;
            return (
              <TouchableOpacity
                key={p.id}
                style={[styles.priorityChip, active && styles.priorityChipActive]}
                onPress={() => setSelectedPriority(p.id)}
              >
                <Text
                  style={[
                    styles.priorityChipText,
                    active && styles.priorityChipTextActive,
                  ]}
                >
                  {p.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Feed Content */}
        {loading ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={theme.colors.primary} />
            <Text style={styles.loadingText}>Loading company announcements...</Text>
          </View>
        ) : announcements.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconCircle}>
              <Megaphone size={26} color="#0056CF" />
            </View>
            <Text style={styles.emptyTitle}>No Announcements Found</Text>
            <Text style={styles.emptySubtitle}>
              {activeTab === 'archive'
                ? 'There are no archived announcements.'
                : activeTab === 'unacknowledged'
                  ? 'Great job! You have acknowledged all required announcements.'
                  : 'There are currently no active announcements matching your filters.'}
            </Text>
          </View>
        ) : (
          <View style={styles.feedList}>
            {announcements.map((a) => {
              const cat = getCategoryMeta(a.category);
              const prio = PRIORITIES.find((p) => p.id === a.priority) || PRIORITIES[1];
              const isExpanded = Boolean(expandedCards[a.id]);
              const isAuthor = Number(a.created_by) === Number(user?.id);
              const canManage = isAdmin || isAuthor;
              const isAckLoading = Boolean(acknowledgingIds[a.id]);
              const contentTooLong = (a.content || '').length > 260;

              return (
                <View key={a.id} style={styles.card}>
                  {/* Category Top Accent Strip */}
                  <View style={[styles.cardAccentBar, { backgroundColor: cat.accentColor }]} />

                  {/* Top Badges Row */}
                  <View style={styles.cardMetaRow}>
                    <View style={styles.cardBadgesWrap}>
                      {a.is_pinned && (
                        <View style={styles.pinnedBadge}>
                          <Pin size={10} color="#B45309" />
                          <Text style={styles.pinnedBadgeText}>Pinned</Text>
                        </View>
                      )}

                      <View
                        style={[
                          styles.prioBadge,
                          { backgroundColor: prio.bg, borderColor: prio.border },
                        ]}
                      >
                        <Text style={[styles.prioBadgeText, { color: prio.text }]}>
                          {prio.label}
                        </Text>
                      </View>

                      <View style={[styles.catBadge, { backgroundColor: cat.badgeBg }]}>
                        {renderCategoryIcon(a.category, cat.badgeText, 10)}
                        <Text style={[styles.catBadgeText, { color: cat.badgeText }]}>
                          {cat.label}
                        </Text>
                      </View>

                      <View style={styles.audienceBadge}>
                        <Users size={10} color="#64748B" />
                        <Text style={styles.audienceBadgeText}>
                          {a.target_type === 'company'
                            ? 'Entire Company'
                            : a.target_type === 'department'
                              ? `${a.target_ids?.length || 0} Depts`
                              : a.target_type === 'team'
                                ? `${a.target_ids?.length || 0} Teams`
                                : `${a.target_ids?.length || 0} Users`}
                        </Text>
                      </View>
                    </View>

                    <Text style={styles.dateText}>{formatDateShort(a.publish_at)}</Text>
                  </View>

                  {a.expires_at ? (
                    <View style={styles.expiryRow}>
                      <Clock size={11} color="#D97706" />
                      <Text style={styles.expiryText}>
                        Expires: {formatDateShort(a.expires_at)}
                      </Text>
                    </View>
                  ) : null}

                  {/* Title & Author */}
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => handleOpenView(a)}
                  >
                    <Text style={styles.cardTitle}>{a.title}</Text>
                  </TouchableOpacity>

                  <View style={styles.authorRow}>
                    <View style={styles.authorAvatar}>
                      <Text style={styles.authorAvatarText}>
                        {(a.creator_name || 'U').charAt(0).toUpperCase()}
                      </Text>
                    </View>
                    <Text style={styles.authorName}>{a.creator_name || 'Staff'}</Text>
                    <Text style={styles.authorDot}>•</Text>
                    <Text style={styles.authorRole}>{a.creator_role || 'Staff'}</Text>
                  </View>

                  {a.summary ? (
                    <View style={styles.summaryBox}>
                      <Text style={styles.summaryText}>{a.summary}</Text>
                    </View>
                  ) : null}

                  {/* Content with Read more / View details */}
                  <Text style={styles.cardContent}>
                    {isExpanded || !contentTooLong
                      ? a.content
                      : `${a.content.slice(0, 260)}...`}
                  </Text>

                  <View style={styles.readActionsRow}>
                    {contentTooLong && (
                      <TouchableOpacity
                        onPress={() =>
                          setExpandedCards((prev) => ({ ...prev, [a.id]: !isExpanded }))
                        }
                      >
                        <Text style={styles.readMoreLink}>
                          {isExpanded ? 'Show less' : 'Read more'}
                        </Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      style={styles.viewDetailsBtn}
                      onPress={() => handleOpenView(a)}
                    >
                      <Text style={styles.viewDetailsText}>View details</Text>
                      <ChevronRight size={13} color="#0056CF" />
                    </TouchableOpacity>
                  </View>

                  {/* Attachments */}
                  {a.attachments && a.attachments.length > 0 && (
                    <View style={styles.attachmentsBox}>
                      <Text style={styles.attachmentsHeading}>
                        Attachments ({a.attachments.length})
                      </Text>
                      <View style={styles.attachmentsWrap}>
                        {a.attachments.map((file, idx) => (
                          <TouchableOpacity
                            key={`${file.name}-${idx}`}
                            style={styles.attachmentChip}
                            onPress={() => handleOpenAttachment(file)}
                          >
                            <Download size={12} color="#0056CF" />
                            <Text style={styles.attachmentName} numberOfLines={1}>
                              {file.name}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                  )}

                  {/* Acknowledgement Box */}
                  {a.requires_acknowledgement && (
                    <View style={styles.ackContainer}>
                      {isAuthor ? (
                        <View style={styles.ackAuthorBox}>
                          <Text style={styles.ackAuthorText}>
                            You authored this notice. Confirmation required from targeted staff.
                          </Text>
                          <View style={styles.ackAuthorPill}>
                            <Text style={styles.ackAuthorPillText}>Author</Text>
                          </View>
                        </View>
                      ) : a.acknowledged_by_me ? (
                        <View style={styles.ackConfirmedBox}>
                          <CheckCircle2 size={15} color="#059669" />
                          <Text style={styles.ackConfirmedText}>
                            Acknowledged on {formatDateTimeShort(a.my_acknowledged_at)}
                          </Text>
                        </View>
                      ) : (
                        <View style={styles.ackRequiredBox}>
                          <Text style={styles.ackRequiredTitle}>Confirmation Required</Text>
                          <Text style={styles.ackRequiredPrompt}>
                            {a.acknowledgement_prompt ||
                              'Please confirm you have read and understood this notice.'}
                          </Text>
                          <TouchableOpacity
                            style={[styles.ackBtn, isAckLoading && styles.btnDisabled]}
                            onPress={() => handleAcknowledge(a.id)}
                            disabled={isAckLoading}
                          >
                            {isAckLoading ? (
                              <ActivityIndicator size="small" color="#FFFFFF" />
                            ) : (
                              <>
                                <CheckCircle2 size={14} color="#FFFFFF" />
                                <Text style={styles.ackBtnText}>I Acknowledge</Text>
                              </>
                            )}
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  )}

                  {/* Engagement & Governance Footer */}
                  <View style={styles.cardFooter}>
                    <View style={styles.engagementRow}>
                      <View style={styles.engageItem}>
                        <Eye size={13} color="#94A3B8" />
                        <Text style={styles.engageText}>{a.views_count || 0} views</Text>
                      </View>

                      {a.requires_acknowledgement && (
                        <TouchableOpacity
                          style={styles.engageItem}
                          disabled={!canManage}
                          onPress={() => canManage && openReportModal(a.id)}
                        >
                          <CheckCircle2 size={13} color="#059669" />
                          <Text
                            style={[
                              styles.engageText,
                              canManage && styles.engageLinkText,
                            ]}
                          >
                            {a.acknowledgements_count || 0} ack
                          </Text>
                        </TouchableOpacity>
                      )}

                      <TouchableOpacity
                        style={styles.engageItem}
                        onPress={() => openCommentsModal(a)}
                      >
                        <MessageSquare size={13} color="#64748B" />
                        <Text style={styles.engageText}>
                          {a.comments_count || 0} comments
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {canManage && (
                      <View style={styles.manageRow}>
                        {a.requires_acknowledgement && (
                          <TouchableOpacity
                            style={styles.manageChip}
                            onPress={() => openReportModal(a.id)}
                          >
                            <PieChart size={12} color="#059669" />
                            <Text style={styles.manageChipText}>Report</Text>
                          </TouchableOpacity>
                        )}
                        {isAdmin && (
                          <TouchableOpacity
                            style={[styles.manageChip, a.is_pinned && styles.manageChipPinned]}
                            onPress={() => handleTogglePin(a)}
                          >
                            <Pin size={12} color="#D97706" />
                            <Text style={styles.manageChipText}>
                              {a.is_pinned ? 'Unpin' : 'Pin'}
                            </Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          style={styles.manageChip}
                          onPress={() => openCreateModal(a)}
                        >
                          <Edit2 size={12} color="#2563EB" />
                          <Text style={styles.manageChipText}>Edit</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.manageChip}
                          onPress={() => handleToggleArchive(a)}
                        >
                          {a.is_archived ? (
                            <ArchiveRestore size={12} color="#475569" />
                          ) : (
                            <Archive size={12} color="#475569" />
                          )}
                          <Text style={styles.manageChipText}>
                            {a.is_archived ? 'Restore' : 'Archive'}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.deleteIconBtn}
                          onPress={() => handleDeleteAnnouncement(a.id)}
                        >
                          <Trash2 size={14} color="#EF4444" />
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* ─────────────────────────────────────────────────────────────
          MODAL 1: VIEW FULL ANNOUNCEMENT
      ───────────────────────────────────────────────────────────── */}
      <Modal
        visible={Boolean(viewingAnnouncement)}
        transparent
        animationType="slide"
        onRequestClose={() => setViewingAnnouncement(null)}
      >
        <View style={styles.modalOverlay}>
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={() => setViewingAnnouncement(null)}
          />
          {viewingAnnouncement && (
            <View style={[styles.modalSheet, { paddingBottom: modalBottomPadding }]}>
              <View style={styles.dragHandle} />
              <View style={styles.modalHeader}>
                <View style={styles.flex1}>
                  <Text style={styles.modalTitle} numberOfLines={2}>
                    {viewingAnnouncement.title}
                  </Text>
                  <Text style={styles.modalSub}>
                    By {viewingAnnouncement.creator_name || 'Staff'} •{' '}
                    {formatDateShort(viewingAnnouncement.publish_at)}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setViewingAnnouncement(null)}>
                  <X size={20} color="#64748B" />
                </TouchableOpacity>
              </View>

              <ScrollView style={styles.modalBody} contentContainerStyle={styles.modalBodyPad}>
                {viewingAnnouncement.summary ? (
                  <View style={styles.summaryBox}>
                    <Text style={styles.summaryText}>{viewingAnnouncement.summary}</Text>
                  </View>
                ) : null}

                <Text style={styles.fullContentText}>{viewingAnnouncement.content}</Text>

                {viewingAnnouncement.attachments &&
                  viewingAnnouncement.attachments.length > 0 && (
                    <View style={styles.attachmentsBox}>
                      <Text style={styles.attachmentsHeading}>
                        Attachments ({viewingAnnouncement.attachments.length})
                      </Text>
                      <View style={styles.attachmentsWrap}>
                        {viewingAnnouncement.attachments.map((file, idx) => (
                          <TouchableOpacity
                            key={`${file.name}-${idx}`}
                            style={styles.attachmentChip}
                            onPress={() => handleOpenAttachment(file)}
                          >
                            <Download size={12} color="#0056CF" />
                            <Text style={styles.attachmentName} numberOfLines={1}>
                              {file.name}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                  )}

                {viewingAnnouncement.requires_acknowledgement &&
                  Number(viewingAnnouncement.created_by) !== Number(user?.id) &&
                  !viewingAnnouncement.acknowledged_by_me && (
                    <TouchableOpacity
                      style={[styles.ackBtn, styles.mt14]}
                      onPress={() => handleAcknowledge(viewingAnnouncement.id)}
                    >
                      <CheckCircle2 size={15} color="#FFFFFF" />
                      <Text style={styles.ackBtnText}>I Acknowledge</Text>
                    </TouchableOpacity>
                  )}
              </ScrollView>

              <View style={styles.viewFooter}>
                <TouchableOpacity
                  style={styles.viewCommentFooterBtn}
                  onPress={() => {
                    const target = viewingAnnouncement;
                    setViewingAnnouncement(null);
                    openCommentsModal(target);
                  }}
                >
                  <MessageSquare size={14} color="#0056CF" />
                  <Text style={styles.viewCommentFooterText}>
                    Comments ({viewingAnnouncement.comments_count || 0})
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.modalCancelBtn}
                  onPress={() => setViewingAnnouncement(null)}
                >
                  <Text style={styles.modalCancelText}>Close</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      </Modal>

      {/* ─────────────────────────────────────────────────────────────
          MODAL 2: COMMENTS & Q&A
      ───────────────────────────────────────────────────────────── */}
      <Modal
        visible={Boolean(commentAnnouncement)}
        transparent
        animationType="slide"
        onRequestClose={() => setCommentAnnouncement(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={() => setCommentAnnouncement(null)}
          />
          {commentAnnouncement && (
            <View style={[styles.modalSheet, { paddingBottom: modalBottomPadding }]}>
              <View style={styles.dragHandle} />
              <View style={styles.modalHeader}>
                <View style={styles.flex1}>
                  <Text style={styles.modalTitle}>Questions &amp; Discussion ({comments.length})</Text>
                  <Text style={styles.modalSub} numberOfLines={1}>
                    {commentAnnouncement.title}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setCommentAnnouncement(null)}>
                  <X size={20} color="#64748B" />
                </TouchableOpacity>
              </View>

              <ScrollView
                style={styles.modalBody}
                contentContainerStyle={styles.modalBodyPad}
                keyboardShouldPersistTaps="handled"
              >
                {loadingComments ? (
                  <ActivityIndicator size="small" color={theme.colors.primary} style={styles.mt14} />
                ) : comments.length === 0 ? (
                  <Text style={styles.emptyCommentsText}>
                    No questions or comments yet. Start the conversation below.
                  </Text>
                ) : (
                  comments.map((c) => {
                    const canDel = isAdmin || Number(c.user_id) === Number(user?.id);
                    return (
                      <View key={c.id} style={styles.commentCard}>
                        <View style={styles.commentTopRow}>
                          <Text style={styles.commentAuthor}>
                            {c.author_name || 'User'}
                            {c.author_department ? ` (${c.author_department})` : ''}
                          </Text>
                          <View style={styles.commentRightRow}>
                            <Text style={styles.commentTime}>
                              {formatDateTimeShort(c.created_at)}
                            </Text>
                            {canDel && (
                              <TouchableOpacity onPress={() => handleDeleteComment(c.id)}>
                                <Trash2 size={13} color="#EF4444" />
                              </TouchableOpacity>
                            )}
                          </View>
                        </View>
                        <Text style={styles.commentBody}>{c.comment_text}</Text>
                      </View>
                    );
                  })
                )}
              </ScrollView>

              {commentAnnouncement.allow_comments ? (
                <View style={styles.commentInputRow}>
                  <TextInput
                    style={styles.commentInput}
                    placeholder="Ask a question or leave a comment..."
                    placeholderTextColor="#94A3B8"
                    value={commentText}
                    onChangeText={setCommentText}
                    multiline
                  />
                  <TouchableOpacity
                    style={[
                      styles.commentSendBtn,
                      (submittingComment || !commentText.trim()) && styles.btnDisabled,
                    ]}
                    disabled={submittingComment || !commentText.trim()}
                    onPress={handleAddComment}
                  >
                    {submittingComment ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Send size={15} color="#FFFFFF" />
                    )}
                  </TouchableOpacity>
                </View>
              ) : (
                <Text style={styles.commentsDisabledNote}>
                  Comments are disabled for this announcement.
                </Text>
              )}
            </View>
          )}
        </KeyboardAvoidingView>
      </Modal>

      {/* ─────────────────────────────────────────────────────────────
          MODAL 3: ACKNOWLEDGEMENT & DELIVERY REPORT
      ───────────────────────────────────────────────────────────── */}
      <Modal
        visible={Boolean(reportModalAnnouncementId)}
        transparent
        animationType="slide"
        onRequestClose={() => setReportModalAnnouncementId(null)}
      >
        <View style={styles.modalOverlay}>
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={() => setReportModalAnnouncementId(null)}
          />
          <View style={[styles.modalSheet, { paddingBottom: modalBottomPadding }]}>
            <View style={styles.dragHandle} />
            <View style={styles.modalHeader}>
              <View style={styles.flex1}>
                <Text style={styles.modalTitle}>Acknowledgement &amp; Delivery Report</Text>
                <Text style={styles.modalSub} numberOfLines={1}>
                  {reportData?.announcement?.title || 'Audit Roster'}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setReportModalAnnouncementId(null)}>
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody} contentContainerStyle={styles.modalBodyPad}>
              {loadingReport ? (
                <ActivityIndicator size="large" color={theme.colors.primary} style={styles.mt14} />
              ) : (
                <>
                  <View style={styles.statsGrid}>
                    <View style={styles.reportStatBox}>
                      <Text style={styles.reportStatVal}>
                        {reportData?.summary?.total_audience || 0}
                      </Text>
                      <Text style={styles.reportStatLbl}>Target Audience</Text>
                    </View>
                    <View style={styles.reportStatBox}>
                      <Text style={[styles.reportStatVal, { color: '#1D4ED8' }]}>
                        {reportData?.summary?.total_viewed || 0} (
                        {reportData?.summary?.view_rate_percentage || 0}%)
                      </Text>
                      <Text style={styles.reportStatLbl}>Delivered &amp; Viewed</Text>
                    </View>
                    <View style={styles.reportStatBox}>
                      <Text style={[styles.reportStatVal, { color: '#059669' }]}>
                        {reportData?.summary?.total_acknowledged || 0} (
                        {reportData?.summary?.acknowledgement_rate_percentage || 0}%)
                      </Text>
                      <Text style={styles.reportStatLbl}>Acknowledged</Text>
                    </View>
                    <View style={styles.reportStatBox}>
                      <Text style={[styles.reportStatVal, { color: '#D97706' }]}>
                        {reportData?.summary?.pending_acknowledgements || 0}
                      </Text>
                      <Text style={styles.reportStatLbl}>Pending Confirmations</Text>
                    </View>
                  </View>

                  <View style={[styles.searchWrap, styles.mt10]}>
                    <Search size={14} color="#94A3B8" />
                    <TextInput
                      style={styles.searchInput}
                      placeholder="Filter audience by name, email, department..."
                      placeholderTextColor="#94A3B8"
                      value={reportSearch}
                      onChangeText={setReportSearch}
                    />
                  </View>

                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={[styles.chipsRow, styles.mt10]}
                  >
                    {(['all', 'acknowledged', 'viewed', 'not_viewed'] as const).map((st) => (
                      <TouchableOpacity
                        key={st}
                        style={[
                          styles.filterChip,
                          reportStatusFilter === st && styles.filterChipActive,
                        ]}
                        onPress={() => setReportStatusFilter(st)}
                      >
                        <Text
                          style={[
                            styles.filterChipText,
                            reportStatusFilter === st && styles.filterChipTextActive,
                          ]}
                        >
                          {st === 'all'
                            ? 'All'
                            : st === 'acknowledged'
                              ? 'Acknowledged'
                              : st === 'viewed'
                                ? 'Viewed Only'
                                : 'Not Viewed'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>

                  <View style={styles.mt10}>
                    {filteredReportAudience.map((u) => (
                      <View key={u.user_id} style={styles.reportUserRow}>
                        <View style={styles.flex1}>
                          <Text style={styles.reportUserName}>{u.name}</Text>
                          <Text style={styles.reportUserMeta}>
                            {u.department_name || 'Unassigned'} • {u.email || ''}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.reportStatusPill,
                            u.status === 'acknowledged'
                              ? { backgroundColor: '#ECFDF5' }
                              : u.status === 'viewed'
                                ? { backgroundColor: '#EFF6FF' }
                                : { backgroundColor: '#F1F5F9' },
                          ]}
                        >
                          <Text
                            style={[
                              styles.reportStatusText,
                              u.status === 'acknowledged'
                                ? { color: '#047857' }
                                : u.status === 'viewed'
                                  ? { color: '#1D4ED8' }
                                  : { color: '#64748B' },
                            ]}
                          >
                            {u.status === 'acknowledged'
                              ? 'Acknowledged'
                              : u.status === 'viewed'
                                ? 'Viewed'
                                : 'Not Viewed'}
                          </Text>
                        </View>
                      </View>
                    ))}
                  </View>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ─────────────────────────────────────────────────────────────
          MODAL 4: CREATE / EDIT ANNOUNCEMENT (COMPOSE & PREVIEW)
      ───────────────────────────────────────────────────────────── */}
      <Modal
        visible={isCreateModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIsCreateModalOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={() => setIsCreateModalOpen(false)}
          />

          <View style={[styles.modalSheetLarge, { paddingBottom: modalBottomPadding }]}>
            <View style={styles.dragHandle} />
            <View style={styles.modalHeader}>
              <View style={styles.flex1}>
                <Text style={styles.modalTitle}>
                  {editingAnnouncement ? 'Edit Announcement' : 'Create New Announcement'}
                </Text>
                <Text style={styles.modalSub}>
                  Broadcast news, policies, or urgent updates to your workforce.
                </Text>
              </View>
              <TouchableOpacity onPress={() => setIsCreateModalOpen(false)}>
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            {/* Compose / Preview Switcher */}
            <View style={styles.composeTabsRow}>
              <TouchableOpacity
                style={[styles.composeTabBtn, composeTab === 'compose' && styles.composeTabActive]}
                onPress={() => setComposeTab('compose')}
              >
                <Text
                  style={[
                    styles.composeTabText,
                    composeTab === 'compose' && styles.composeTabTextActive,
                  ]}
                >
                  Compose
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.composeTabBtn, composeTab === 'preview' && styles.composeTabActive]}
                onPress={() => setComposeTab('preview')}
              >
                <Text
                  style={[
                    styles.composeTabText,
                    composeTab === 'preview' && styles.composeTabTextActive,
                  ]}
                >
                  Preview
                </Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.modalBody}
              contentContainerStyle={styles.modalBodyPad}
              keyboardShouldPersistTaps="handled"
            >
              {composeTab === 'preview' ? (
                <View style={styles.previewBox}>
                  <View style={styles.cardBadgesWrap}>
                    {formIsPinned && (
                      <View style={styles.pinnedBadge}>
                        <Pin size={10} color="#B45309" />
                        <Text style={styles.pinnedBadgeText}>Pinned</Text>
                      </View>
                    )}
                    <View style={styles.catBadge}>
                      <Text style={styles.catBadgeText}>
                        {getCategoryMeta(formCategory).label}
                      </Text>
                    </View>
                    <View style={styles.prioBadge}>
                      <Text style={styles.prioBadgeText}>{formPriority.toUpperCase()}</Text>
                    </View>
                  </View>
                  <Text style={styles.previewTitle}>
                    {formTitle.trim() || 'Untitled Announcement'}
                  </Text>
                  {formSummary.trim() ? (
                    <View style={styles.summaryBox}>
                      <Text style={styles.summaryText}>{formSummary.trim()}</Text>
                    </View>
                  ) : null}
                  <Text style={styles.fullContentText}>
                    {formContent.trim() || 'No content provided.'}
                  </Text>
                  {(existingAttachments.length > 0 || stagedFiles.length > 0) && (
                    <Text style={styles.previewAttachCount}>
                      Attachments ({existingAttachments.length + stagedFiles.length})
                    </Text>
                  )}
                </View>
              ) : (
                <>
                  {/* Title */}
                  <Text style={styles.inputLabel}>
                    Announcement Title <Text style={styles.requiredAsterisk}>*</Text>
                  </Text>
                  <TextInput
                    style={styles.textInput}
                    value={formTitle}
                    onChangeText={setFormTitle}
                    maxLength={255}
                    placeholder="e.g. Q4 Company All-Hands & Strategy Briefing"
                    placeholderTextColor="#94A3B8"
                  />

                  {/* Category */}
                  <Text style={styles.inputLabel}>Category</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.chipsRow}
                  >
                    {CREATE_CATEGORIES.map((c) => (
                      <TouchableOpacity
                        key={c.id}
                        style={[styles.pickChip, formCategory === c.id && styles.pickChipActive]}
                        onPress={() => setFormCategory(c.id)}
                      >
                        <Text
                          style={[
                            styles.pickChipText,
                            formCategory === c.id && styles.pickChipTextActive,
                          ]}
                        >
                          {c.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>

                  {/* Priority */}
                  <Text style={styles.inputLabel}>Priority Level</Text>
                  <View style={styles.priorityGrid}>
                    {PRIORITIES.map((p) => {
                      const active = formPriority === p.id;
                      return (
                        <TouchableOpacity
                          key={p.id}
                          style={[
                            styles.prioritySelectBtn,
                            active && { backgroundColor: p.bg, borderColor: p.text },
                          ]}
                          onPress={() => setFormPriority(p.id)}
                        >
                          <Text
                            style={[
                              styles.prioritySelectText,
                              active && { color: p.text, fontWeight: '700' },
                            ]}
                          >
                            {p.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {/* Target Audience */}
                  <Text style={styles.inputLabel}>
                    Target Audience <Text style={styles.requiredAsterisk}>*</Text>
                  </Text>
                  <View style={styles.priorityGrid}>
                    {(
                      [
                        { id: 'company', label: 'Company' },
                        { id: 'department', label: 'Depts' },
                        { id: 'team', label: 'Teams' },
                        { id: 'users', label: 'Users' },
                      ] as const
                    ).map((t) => (
                      <TouchableOpacity
                        key={t.id}
                        style={[
                          styles.prioritySelectBtn,
                          formTargetType === t.id && styles.pickChipActive,
                        ]}
                        onPress={() => {
                          setFormTargetType(t.id);
                          setFormTargetIds([]);
                          setAudienceSearch('');
                        }}
                      >
                        <Text
                          style={[
                            styles.prioritySelectText,
                            formTargetType === t.id && styles.pickChipTextActive,
                          ]}
                        >
                          {t.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  {formTargetType !== 'company' && (
                    <View style={styles.audiencePickerBox}>
                      <View style={styles.searchWrap}>
                        <Search size={14} color="#94A3B8" />
                        <TextInput
                          style={styles.searchInput}
                          placeholder={`Search ${formTargetType}...`}
                          placeholderTextColor="#94A3B8"
                          value={audienceSearch}
                          onChangeText={setAudienceSearch}
                        />
                      </View>
                      <Text style={styles.audienceCountText}>
                        Selected: {formTargetIds.length}
                      </Text>
                      <View style={styles.audienceChipsWrap}>
                        {filteredAudienceList.map((item: any) => {
                          const selected = formTargetIds.includes(Number(item.id));
                          return (
                            <TouchableOpacity
                              key={item.id}
                              style={[styles.pickChip, selected && styles.pickChipActive]}
                              onPress={() => handleToggleTargetId(item.id)}
                            >
                              <Text
                                style={[
                                  styles.pickChipText,
                                  selected && styles.pickChipTextActive,
                                ]}
                              >
                                {item.name}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  )}

                  {/* Summary */}
                  <Text style={styles.inputLabel}>Short Summary / Highlight (Optional)</Text>
                  <TextInput
                    style={styles.textInput}
                    value={formSummary}
                    onChangeText={setFormSummary}
                    placeholder="One-line highlight for previews"
                    placeholderTextColor="#94A3B8"
                  />

                  {/* Detailed Message */}
                  <Text style={styles.inputLabel}>
                    Detailed Announcement Message <Text style={styles.requiredAsterisk}>*</Text>
                  </Text>
                  <TextInput
                    style={[styles.textInput, styles.textArea]}
                    value={formContent}
                    onChangeText={setFormContent}
                    placeholder="Write your announcement details here..."
                    placeholderTextColor="#94A3B8"
                    multiline
                    numberOfLines={5}
                  />

                  {/* File Attachments */}
                  <Text style={styles.inputLabel}>File Attachments (Up to 10)</Text>
                  {existingAttachments.map((att, idx) => (
                    <View key={`ex-${idx}`} style={styles.pickedFileRow}>
                      <Paperclip size={13} color="#64748B" />
                      <Text style={styles.pickedFileName} numberOfLines={1}>
                        {att.name}
                      </Text>
                      <TouchableOpacity
                        onPress={() =>
                          setExistingAttachments((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <X size={14} color="#EF4444" />
                      </TouchableOpacity>
                    </View>
                  ))}
                  {stagedFiles.map((f, idx) => (
                    <View key={`st-${idx}`} style={styles.pickedFileRow}>
                      <Paperclip size={13} color="#2563EB" />
                      <Text style={styles.pickedFileName} numberOfLines={1}>
                        {f.name}
                      </Text>
                      <TouchableOpacity
                        onPress={() =>
                          setStagedFiles((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <X size={14} color="#EF4444" />
                      </TouchableOpacity>
                    </View>
                  ))}
                  <TouchableOpacity style={styles.attachPickBtn} onPress={handlePickFiles}>
                    <Plus size={14} color="#0056CF" />
                    <Text style={styles.attachPickBtnText}>Attach Files</Text>
                  </TouchableOpacity>

                  {/* Governance Switches */}
                  <Text style={styles.inputLabel}>Governance &amp; Engagement Options</Text>

                  <TouchableOpacity
                    style={styles.toggleRow}
                    onPress={() => setFormIsPinned(!formIsPinned)}
                  >
                    <View style={styles.flex1}>
                      <Text style={styles.toggleLabel}>Pin to top of announcement feed</Text>
                      <Text style={styles.toggleSub}>
                        Keep this notice prominently at the top for maximum visibility.
                      </Text>
                    </View>
                    <View style={[styles.switchTrack, formIsPinned && styles.switchTrackOn]}>
                      <View style={[styles.switchThumb, formIsPinned && styles.switchThumbOn]} />
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.toggleRow}
                    onPress={() => setFormRequiresAck(!formRequiresAck)}
                  >
                    <View style={styles.flex1}>
                      <Text style={styles.toggleLabel}>Require read-acknowledgement</Text>
                      <Text style={styles.toggleSub}>
                        Track employee confirmations and generate audit reports.
                      </Text>
                    </View>
                    <View style={[styles.switchTrack, formRequiresAck && styles.switchTrackOn]}>
                      <View
                        style={[styles.switchThumb, formRequiresAck && styles.switchThumbOn]}
                      />
                    </View>
                  </TouchableOpacity>

                  {formRequiresAck && (
                    <TextInput
                      style={[styles.textInput, styles.mt8]}
                      value={formAckPrompt}
                      onChangeText={setFormAckPrompt}
                      placeholder="Acknowledgement prompt message"
                      placeholderTextColor="#94A3B8"
                    />
                  )}

                  <TouchableOpacity
                    style={styles.toggleRow}
                    onPress={() => setFormAllowComments(!formAllowComments)}
                  >
                    <View style={styles.flex1}>
                      <Text style={styles.toggleLabel}>Allow audience comments / Q&amp;A</Text>
                      <Text style={styles.toggleSub}>
                        Let readers post questions and feedback.
                      </Text>
                    </View>
                    <View style={[styles.switchTrack, formAllowComments && styles.switchTrackOn]}>
                      <View
                        style={[styles.switchThumb, formAllowComments && styles.switchThumbOn]}
                      />
                    </View>
                  </TouchableOpacity>

                  {/* Schedule & Expiry */}
                  <TouchableOpacity
                    style={styles.toggleRow}
                    onPress={() => setFormIsScheduled(!formIsScheduled)}
                  >
                    <View style={styles.flex1}>
                      <Text style={styles.toggleLabel}>Schedule for Later</Text>
                    </View>
                    <View style={[styles.switchTrack, formIsScheduled && styles.switchTrackOn]}>
                      <View
                        style={[styles.switchThumb, formIsScheduled && styles.switchThumbOn]}
                      />
                    </View>
                  </TouchableOpacity>

                  {formIsScheduled && (
                    <View style={styles.scheduleRow}>
                      <View style={styles.flex1}>
                        <DateTimePickerField
                          mode="date"
                          value={formPublishDate}
                          onChange={setFormPublishDate}
                          placeholder="Publish date"
                        />
                      </View>
                      <View style={styles.flex1}>
                        <DateTimePickerField
                          mode="time"
                          value={formPublishTime}
                          onChange={setFormPublishTime}
                          placeholder="Time"
                        />
                      </View>
                    </View>
                  )}

                  <TouchableOpacity
                    style={styles.toggleRow}
                    onPress={() => setFormHasExpiry(!formHasExpiry)}
                  >
                    <View style={styles.flex1}>
                      <Text style={styles.toggleLabel}>Set Expiry Date</Text>
                    </View>
                    <View style={[styles.switchTrack, formHasExpiry && styles.switchTrackOn]}>
                      <View style={[styles.switchThumb, formHasExpiry && styles.switchThumbOn]} />
                    </View>
                  </TouchableOpacity>

                  {formHasExpiry && (
                    <View style={styles.scheduleRow}>
                      <View style={styles.flex1}>
                        <DateTimePickerField
                          mode="date"
                          value={formExpiryDate}
                          onChange={setFormExpiryDate}
                          placeholder="Expiry date"
                        />
                      </View>
                      <View style={styles.flex1}>
                        <DateTimePickerField
                          mode="time"
                          value={formExpiryTime}
                          onChange={setFormExpiryTime}
                          placeholder="Time"
                        />
                      </View>
                    </View>
                  )}
                </>
              )}
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setIsCreateModalOpen(false)}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, submittingCreate && styles.btnDisabled]}
                onPress={handleSaveAnnouncement}
                disabled={submittingCreate}
              >
                {submittingCreate ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalSubmitText}>
                    {editingAnnouncement
                      ? 'Save Changes'
                      : formIsScheduled
                        ? 'Schedule'
                        : 'Publish'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </ScreenWrapper>
  );
};

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  mt8: { marginTop: 8 },
  mt10: { marginTop: 10 },
  mt14: { marginTop: 14 },
  headerAddBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mainScroll: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    gap: 12,
  },

  /* Stats */
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  statCard: {
    width: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  statCardHighlight: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  statIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statValue: {
    fontSize: 16,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  statLabel: {
    fontSize: 10,
    color: '#64748B',
    fontWeight: theme.typography.weights.semibold,
  },
  createBannerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0056CF',
    paddingVertical: 12,
    borderRadius: 14,
  },
  createBannerBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
  },

  /* Search & Filters */
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 10 : 4,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#0F172A',
  },
  filterTabsRow: {
    gap: 8,
    paddingVertical: 2,
  },
  feedTabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  feedTabBtnActive: {
    backgroundColor: '#0056CF',
    borderColor: '#0056CF',
  },
  feedTabBtnAmberActive: {
    backgroundColor: '#D97706',
    borderColor: '#D97706',
  },
  feedTabBtnDarkActive: {
    backgroundColor: '#1E293B',
    borderColor: '#1E293B',
  },
  feedTabText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.semibold,
    color: '#475569',
  },
  feedTabTextActive: {
    color: '#FFFFFF',
  },
  chipsRow: {
    gap: 8,
    paddingVertical: 2,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  filterChipActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  filterChipText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.semibold,
    color: '#475569',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
  },
  priorityChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  priorityChipActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2563EB',
  },
  priorityChipText: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: theme.typography.weights.medium,
  },
  priorityChipTextActive: {
    color: '#1D4ED8',
    fontWeight: theme.typography.weights.bold,
  },

  /* Loading & Empty */
  loadingWrap: {
    paddingVertical: 48,
    alignItems: 'center',
  },
  loadingText: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 8,
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  emptyIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
    marginTop: 10,
  },
  emptySubtitle: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 4,
  },

  /* Feed Cards */
  feedList: {
    gap: 12,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    paddingTop: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    gap: 8,
  },
  cardAccentBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 4,
  },
  cardMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  cardBadgesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  pinnedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
  },
  pinnedBadgeText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#B45309',
  },
  prioBadge: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
  },
  prioBadgeText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#475569',
  },
  catBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
  },
  catBadgeText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.semibold,
    color: '#334155',
  },
  audienceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
  },
  audienceBadgeText: {
    fontSize: 10,
    color: '#64748B',
  },
  dateText: {
    fontSize: 11,
    color: '#94A3B8',
  },
  expiryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  expiryText: {
    fontSize: 11,
    color: '#D97706',
    fontWeight: theme.typography.weights.medium,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
    lineHeight: 22,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  authorAvatar: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#DBEAFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  authorAvatarText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#0056CF',
  },
  authorName: {
    fontSize: 12,
    fontWeight: theme.typography.weights.semibold,
    color: '#334155',
  },
  authorDot: {
    fontSize: 11,
    color: '#94A3B8',
  },
  authorRole: {
    fontSize: 11,
    color: '#94A3B8',
    textTransform: 'capitalize',
  },
  summaryBox: {
    backgroundColor: '#F8FAFC',
    borderLeftWidth: 3,
    borderLeftColor: '#0056CF',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderTopRightRadius: 8,
    borderBottomRightRadius: 8,
  },
  summaryText: {
    fontSize: 12,
    color: '#475569',
    fontWeight: theme.typography.weights.medium,
  },
  cardContent: {
    fontSize: 13,
    color: '#334155',
    lineHeight: 19,
  },
  readActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  readMoreLink: {
    fontSize: 12,
    fontWeight: theme.typography.weights.semibold,
    color: '#0056CF',
  },
  viewDetailsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  viewDetailsText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.semibold,
    color: '#0056CF',
  },
  attachmentsBox: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 8,
    gap: 6,
  },
  attachmentsHeading: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#64748B',
    textTransform: 'uppercase',
  },
  attachmentsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  attachmentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    maxWidth: '90%',
  },
  attachmentName: {
    fontSize: 11,
    color: '#334155',
    fontWeight: theme.typography.weights.medium,
  },
  ackContainer: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 8,
  },
  ackAuthorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
  },
  ackAuthorText: {
    flex: 1,
    fontSize: 11,
    color: '#475569',
  },
  ackAuthorPill: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  ackAuthorPillText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#475569',
  },
  ackConfirmedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 10,
    padding: 10,
  },
  ackConfirmedText: {
    flex: 1,
    fontSize: 11,
    fontWeight: theme.typography.weights.medium,
    color: '#065F46',
  },
  ackRequiredBox: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  ackRequiredTitle: {
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
    color: '#92400E',
  },
  ackRequiredPrompt: {
    fontSize: 11,
    color: '#B45309',
  },
  ackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#D97706',
    paddingVertical: 9,
    borderRadius: 10,
    marginTop: 4,
  },
  ackBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
  },
  btnDisabled: {
    opacity: 0.55,
  },
  cardFooter: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 10,
    gap: 8,
  },
  engagementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 14,
  },
  engageItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  engageText: {
    fontSize: 11,
    color: '#64748B',
  },
  engageLinkText: {
    color: '#0056CF',
    fontWeight: theme.typography.weights.semibold,
  },
  manageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  manageChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  manageChipPinned: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  manageChipText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.medium,
    color: '#334155',
  },
  deleteIconBtn: {
    padding: 6,
    marginLeft: 'auto',
  },

  /* Modals */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    flex: 1,
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '85%',
  },
  modalSheetLarge: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '92%',
  },
  dragHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginTop: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 10,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  modalSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  modalBody: {
    maxHeight: 460,
  },
  modalBodyPad: {
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  fullContentText: {
    fontSize: 13,
    color: '#334155',
    lineHeight: 20,
    marginTop: 8,
  },
  viewFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingHorizontal: 18,
    paddingTop: 12,
  },
  viewCommentFooterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
  },
  viewCommentFooterText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
    color: '#0056CF',
  },

  /* Comments */
  emptyCommentsText: {
    textAlign: 'center',
    fontSize: 12,
    color: '#64748B',
    paddingVertical: 30,
  },
  commentCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    marginBottom: 10,
    gap: 4,
  },
  commentTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  commentAuthor: {
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
    flex: 1,
  },
  commentRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  commentTime: {
    fontSize: 10,
    color: '#94A3B8',
  },
  commentBody: {
    fontSize: 12,
    color: '#334155',
    lineHeight: 17,
  },
  commentInputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 18,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  commentInput: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    maxHeight: 90,
    color: '#0F172A',
  },
  commentSendBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#0056CF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  commentsDisabledNote: {
    textAlign: 'center',
    fontSize: 12,
    color: '#94A3B8',
    padding: 14,
  },

  /* Report */
  reportStatBox: {
    width: '48%',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
  },
  reportStatVal: {
    fontSize: 15,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  reportStatLbl: {
    fontSize: 10,
    color: '#64748B',
    marginTop: 2,
  },
  reportUserRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 8,
  },
  reportUserName: {
    fontSize: 13,
    fontWeight: theme.typography.weights.semibold,
    color: '#0F172A',
  },
  reportUserMeta: {
    fontSize: 11,
    color: '#64748B',
  },
  reportStatusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  reportStatusText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
  },

  /* Create/Edit Modal */
  composeTabsRow: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    marginHorizontal: 18,
    marginTop: 10,
    padding: 3,
    borderRadius: 10,
  },
  composeTabBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    borderRadius: 8,
  },
  composeTabActive: {
    backgroundColor: '#FFFFFF',
  },
  composeTabText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.semibold,
    color: '#64748B',
  },
  composeTabTextActive: {
    color: '#0F172A',
  },
  previewBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  previewTitle: {
    fontSize: 17,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  previewAttachCount: {
    fontSize: 11,
    color: '#475569',
    fontWeight: theme.typography.weights.semibold,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: theme.typography.weights.bold,
    color: '#334155',
    textTransform: 'uppercase',
    marginTop: 12,
    marginBottom: 6,
  },
  requiredAsterisk: {
    color: '#EF4444',
  },
  textInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: '#0F172A',
  },
  textArea: {
    height: 110,
    textAlignVertical: 'top',
  },
  pickChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  pickChipActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  pickChipText: {
    fontSize: 12,
    color: '#475569',
    fontWeight: theme.typography.weights.medium,
  },
  pickChipTextActive: {
    color: '#FFFFFF',
    fontWeight: theme.typography.weights.bold,
  },
  priorityGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  prioritySelectBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  prioritySelectText: {
    fontSize: 12,
    color: '#475569',
    fontWeight: theme.typography.weights.medium,
  },
  audiencePickerBox: {
    marginTop: 8,
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
    gap: 8,
  },
  audienceCountText: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: theme.typography.weights.semibold,
  },
  audienceChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  pickedFileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 6,
  },
  pickedFileName: {
    flex: 1,
    fontSize: 12,
    color: '#334155',
  },
  attachPickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#93C5FD',
    backgroundColor: '#EFF6FF',
  },
  attachPickBtnText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
    color: '#0056CF',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  toggleLabel: {
    fontSize: 13,
    fontWeight: theme.typography.weights.semibold,
    color: '#0F172A',
  },
  toggleSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  switchTrack: {
    width: 42,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#CBD5E1',
    padding: 2,
    justifyContent: 'center',
  },
  switchTrackOn: {
    backgroundColor: '#0056CF',
  },
  switchThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
  },
  switchThumbOn: {
    alignSelf: 'flex-end',
  },
  scheduleRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
    marginBottom: 4,
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingHorizontal: 18,
    paddingTop: 12,
  },
  modalCancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
  },
  modalCancelText: {
    fontSize: 13,
    fontWeight: theme.typography.weights.semibold,
    color: '#64748B',
  },
  modalSubmitBtn: {
    backgroundColor: '#0056CF',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
  },
  modalSubmitText: {
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },
});
