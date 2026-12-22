import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Modal,
  Image,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Stop, Rect, Path } from 'react-native-svg';
import {
  Activity,
  AlertTriangle,
  Bell,
  BellOff,
  BookOpen,
  Building,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  FolderKanban,
  Info,
  LayoutGrid,
  MessageSquare,
  Newspaper,
  PieChart,
  Flag,
  CheckSquare,
  ChevronRight,
  Link2,
  Lock,
  Pin,
  FileText,
  Paperclip,
  RefreshCw,
  Share2,
  ShieldAlert,
  Trash2,
  UserCheck,
  Users,
  Video,
  X,
} from 'lucide-react-native';
import {
  CompositeNavigationProp,
  useFocusEffect,
  useNavigation,
} from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { useAuthStore } from '../../store/authStore';
import { useNotificationStore } from '../../store/notificationStore';
import { usePermissionStore } from '../../store/permissionStore';
import { fetchCompanies, switchCompanyApi, CompanyItem } from '../../api/masterApi';
import {
  fetchNotificationsApi,
  NotificationItem,
} from '../../api/notificationApi';
import {
  fetchPortfolioMetrics,
  PortfolioMetricsData,
} from '../../api/projectApi';
import {
  fetchTaskDashboard,
  TaskDashboardData,
} from '../../api/taskApi';
import {
  fetchNotes,
  NoteItem,
} from '../../api/noteApi';
import {
  getReminderMetrics,
  ReminderMetrics,
} from '../../api/reminderApi';
import {
  getAnnouncementStats,
  AnnouncementStats,
} from '../../api/announcementApi';
import {
  listExpenseClaims,
  getMyAllowances,
  formatExpenseMoney,
  ExpenseClaim,
  AllowanceProfile,
} from '../../api/expenseApi';
import { MainTabParamList, RootStackParamList } from '../../navigation/types';

type NavigationProp = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'HomeTab'>,
  NativeStackNavigationProp<RootStackParamList>
>;

const stripHtml = (html?: string): string => {
  if (!html) return '';
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
};

const formatCurr = (amount: number | string | undefined, currency = 'INR') => {
  const num = Number(amount) || 0;
  const sym =
    currency === 'USD'
      ? '$'
      : currency === 'EUR'
      ? '€'
      : currency === 'GBP'
      ? '£'
      : '₹';
  if (Math.abs(num) >= 10000000) return `${sym}${(num / 10000000).toFixed(1)}Cr`;
  if (Math.abs(num) >= 100000) return `${sym}${(num / 100000).toFixed(1)}L`;
  if (Math.abs(num) >= 1000) return `${sym}${(num / 1000).toFixed(1)}K`;
  return `${sym}${num.toLocaleString()}`;
};

const formatDate = (dateStr?: string): string => {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? dateStr : d.toLocaleDateString();
  } catch {
    return dateStr;
  }
};

const NOTE_PRIORITIES: Record<
  string,
  { label: string; bg: string; text: string; border: string }
> = {
  urgent: { label: 'Urgent', bg: '#FEE2E2', text: '#DC2626', border: '#FECACA' },
  high: { label: 'High', bg: '#FEF3C7', text: '#D97706', border: '#FDE68A' },
  medium: { label: 'Medium', bg: '#EFF6FF', text: '#2563EB', border: '#BFDBFE' },
  low: { label: 'Low', bg: '#F1F5F9', text: '#64748B', border: '#E2E8F0' },
};

const getInitials = (name?: string) => {
  if (!name) return 'IL';
  return name
    .split(' ')
    .map((n) => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
};

const formatRelativeTime = (ts?: string) => {
  if (!ts) return '';
  const timeMs = new Date(ts).getTime();
  if (Number.isNaN(timeMs)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - timeMs) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
};

const getNotifIconMeta = (type?: string) => {
  switch (type) {
    case 'meeting_invite':
      return { bg: '#ECFDF5', color: '#059669', kind: 'video' as const };
    case 'calendar_invite':
    case 'calendar_update':
    case 'calendar_rsvp':
    case 'calendar_reminder':
      return { bg: '#EFF6FF', color: '#2563EB', kind: 'calendar' as const };
    case 'calendar_share':
      return { bg: '#F0FDFA', color: '#0D9488', kind: 'share' as const };
    case 'reminder':
      return { bg: '#FFFBEB', color: '#D97706', kind: 'bell' as const };
    default:
      return { bg: '#F1F5F9', color: '#475569', kind: 'info' as const };
  }
};

export const HomeScreen: React.FC = () => {
  const navigation = useNavigation<NavigationProp>();
  const insets = useSafeAreaInsets();
  const { user, activeCompanyId, activeCompany, switchCompany: storeSwitchCompany } =
    useAuthStore();
  const {
    hasPermission,
    fetchPermissions,
    loading: permLoading,
    hasLoaded: permHasLoaded,
  } = usePermissionStore();

  const canReadProjects = hasPermission('projects', 'read');
  const canReadTasks = hasPermission('tasks', 'read');
  const canReadNotes = hasPermission('notes', 'read');
  const canReadExpenses = hasPermission('expenses', 'read');
  const canReadReminders = hasPermission('reminders', 'read');
  const canReadAnnouncements = hasPermission('announcements', 'read');
  const canReadChat = hasPermission('chat', 'read');
  const canReadMeetings = hasPermission('meetings', 'read');
  const canReadCalendar = hasPermission('calendar', 'read');
  const canReadKb = hasPermission('knowledge_base', 'read');

  const hasAnyDashboardSection =
    canReadProjects ||
    canReadTasks ||
    canReadNotes ||
    canReadExpenses ||
    canReadReminders ||
    canReadAnnouncements;

  const [companies, setCompanies] = useState<CompanyItem[]>([]);
  const [isCompanyModalOpen, setIsCompanyModalOpen] = useState(false);
  const [currentCompanyId, setCurrentCompanyId] = useState<number>(
    activeCompanyId || user?.company_id || 1
  );

  // Notifications state (live synced via useNotificationStore + Socket.IO)
  const [isNotifModalOpen, setIsNotifModalOpen] = useState(false);
  const {
    notifications,
    unreadCount: unreadNotifCount,
    loading: loadingNotifs,
    fetchNotifications,
    setFromResponse: setNotificationsFromResponse,
    markRead: markNotificationRead,
    markAllRead: markAllNotificationsRead,
    deleteNotif: removeNotification,
  } = useNotificationStore();

  const [metrics, setMetrics] = useState<PortfolioMetricsData | null>(null);
  const [taskDashboard, setTaskDashboard] = useState<TaskDashboardData | null>(null);
  const [reminderMetrics, setReminderMetrics] = useState<ReminderMetrics>({
    overdue_count: 0,
    today_count: 0,
    snoozed_count: 0,
    upcoming_count: 0,
  });
  const [announcementStats, setAnnouncementStats] = useState<AnnouncementStats>({
    total_active: 0,
    pinned_count: 0,
    unacknowledged_count: 0,
    urgent_count: 0,
    archived_count: 0,
  });
  const [expenseClaims, setExpenseClaims] = useState<ExpenseClaim[]>([]);
  const [expenseAllowances, setExpenseAllowances] = useState<AllowanceProfile | null>(null);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (activeCompanyId && activeCompanyId !== currentCompanyId) {
      setCurrentCompanyId(activeCompanyId);
    }
  }, [activeCompanyId, currentCompanyId]);

  const currentCompanyObj = React.useMemo(() => {
    return (
      companies.find((c) => c.id === currentCompanyId) ||
      user?.companies?.find((c) => c.id === currentCompanyId) ||
      activeCompany ||
      null
    );
  }, [companies, currentCompanyId, user?.companies, activeCompany]);

  const loadNotifications = useCallback(async () => {
    await fetchNotifications(25);
  }, [fetchNotifications]);

  const loadData = useCallback(
    async (targetCompanyId?: number) => {
      const compId =
        targetCompanyId || currentCompanyId || activeCompanyId || user?.company_id || 1;
      try {
        const [
          metricsRes,
          taskDashRes,
          notesRes,
          compRes,
          notifRes,
          reminderRes,
          annStatsRes,
          expClaimsRes,
          expAllowRes,
        ] = await Promise.all([
          canReadProjects ? fetchPortfolioMetrics(compId).catch(() => null) : Promise.resolve(null),
          canReadTasks ? fetchTaskDashboard(compId).catch(() => null) : Promise.resolve(null),
          canReadNotes ? fetchNotes({ scope: 'my_notes' }).catch(() => null) : Promise.resolve(null),
          fetchCompanies().catch(() => null),
          fetchNotificationsApi(25).catch(() => null),
          canReadReminders ? getReminderMetrics().catch(() => null) : Promise.resolve(null),
          canReadAnnouncements ? getAnnouncementStats().catch(() => null) : Promise.resolve(null),
          canReadExpenses ? listExpenseClaims({ scope: 'mine' }).catch(() => null) : Promise.resolve(null),
          canReadExpenses ? getMyAllowances().catch(() => null) : Promise.resolve(null),
        ]);

        if (metricsRes?.success && metricsRes.data) {
          setMetrics(metricsRes.data);
        } else {
          setMetrics(null);
        }
        if (taskDashRes?.success && taskDashRes.data) {
          setTaskDashboard(taskDashRes.data);
        } else {
          setTaskDashboard(null);
        }
        if (notesRes?.success) {
          const rawList =
            (notesRes as any).notes ||
            notesRes.data?.notes ||
            (Array.isArray(notesRes.data) ? notesRes.data : []);
          setNotes(Array.isArray(rawList) ? rawList : []);
        } else {
          setNotes([]);
        }
        if (compRes?.success && Array.isArray((compRes as any).companies)) {
          setCompanies((compRes as any).companies);
        } else if (compRes?.success && Array.isArray((compRes as any).data)) {
          setCompanies((compRes as any).data);
        } else if (Array.isArray(compRes)) {
          setCompanies(compRes as any);
        }
        if (notifRes?.success) {
          setNotificationsFromResponse(
            Array.isArray(notifRes.data) ? notifRes.data : [],
            Number(notifRes.unreadCount) || 0
          );
        }
        if (reminderRes?.success && reminderRes.data) {
          setReminderMetrics(reminderRes.data);
        } else {
          setReminderMetrics({
            overdue_count: 0,
            today_count: 0,
            snoozed_count: 0,
            upcoming_count: 0,
          });
        }
        if (annStatsRes?.success) {
          const s = (annStatsRes as any).stats || (annStatsRes.data as any)?.stats;
          if (s) {
            setAnnouncementStats(s);
          }
        } else {
          setAnnouncementStats({
            total_active: 0,
            pinned_count: 0,
            unacknowledged_count: 0,
            urgent_count: 0,
            archived_count: 0,
          });
        }
        if (expClaimsRes?.success) {
          const list = expClaimsRes.claims || (expClaimsRes.data as any)?.claims || [];
          setExpenseClaims(Array.isArray(list) ? list : []);
        } else {
          setExpenseClaims([]);
        }
        if (expAllowRes?.success && expAllowRes.data) {
          setExpenseAllowances(expAllowRes.data);
        } else {
          setExpenseAllowances(null);
        }
      } catch (err) {
        console.error('Failed to load portfolio metrics or notes:', err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [
      currentCompanyId,
      activeCompanyId,
      user?.company_id,
      canReadProjects,
      canReadTasks,
      canReadNotes,
      canReadReminders,
      canReadAnnouncements,
      canReadExpenses,
    ]
  );

  const handleOpenNotifications = () => {
    setIsNotifModalOpen(true);
    loadNotifications();
  };

  const handleMarkAllNotifsRead = async () => {
    await markAllNotificationsRead();
  };

  const handleDeleteNotification = async (id: number) => {
    await removeNotification(id);
  };

  const handleNotificationPress = async (notif: NotificationItem) => {
    if (!notif.is_read) {
      markNotificationRead(notif.id);
    }
    setIsNotifModalOpen(false);

    const rawLink = notif.deep_link || '';
    const link = rawLink.toLowerCase();
    if (!link) return;
    if (link.includes('/projects/')) {
      const idMatch = link.match(/\/projects\/(\d+)/);
      if (idMatch?.[1]) {
        navigation.navigate('ProjectDetailScreen', { projectId: Number(idMatch[1]) });
        return;
      }
      navigation.navigate('ProjectsScreen');
    } else if (link.includes('/projects')) {
      navigation.navigate('ProjectsScreen');
    } else if (link.includes('/tasks')) {
      navigation.navigate('TasksScreen');
    } else if (link.includes('/calendar')) {
      navigation.navigate('CalendarScreen');
    } else if (link.includes('/reminders')) {
      navigation.navigate('ReminderCenterScreen');
    } else if (link.includes('/meetings')) {
      const joinMatch = rawLink.match(/\/meetings\/(?:join|room)\/([a-z0-9_-]+)/i);
      if (joinMatch?.[1]) {
        navigation.navigate('MeetingsScreen', { joinRoomCode: joinMatch[1] });
        return;
      }
      navigation.navigate('MeetingsScreen');
    } else if (link.includes('/announcements')) {
      navigation.navigate('AnnouncementsScreen');
    } else if (link.includes('/polls')) {
      navigation.navigate('PollsSurveysScreen');
    } else if (link.includes('/expenses')) {
      navigation.navigate('ExpensesScreen');
    } else if (link.includes('/approvals')) {
      navigation.navigate('ApprovalsScreen');
    } else if (link.includes('/notes')) {
      navigation.navigate('NotesScratchpadScreen');
    } else if (link.includes('/documents')) {
      navigation.navigate('DocumentCenterScreen');
    } else if (link.includes('/knowledge')) {
      navigation.navigate('KnowledgeBaseScreen');
    } else if (link.includes('/performance')) {
      navigation.navigate('PerformanceScreen');
    }
  };

  useEffect(() => {
    loadData(currentCompanyId);
  }, [loadData, currentCompanyId]);

  useFocusEffect(
    useCallback(() => {
      loadData(currentCompanyId);
    }, [loadData, currentCompanyId])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchPermissions();
    await loadData(currentCompanyId);
  };

  const handleSelectCompany = async (comp: CompanyItem) => {
    try {
      setCurrentCompanyId(comp.id);
      setIsCompanyModalOpen(false);
      await switchCompanyApi(comp.id).catch(() => null);
      await storeSwitchCompany(comp.id).catch(() => null);
      loadData(comp.id);
    } catch (err) {
      console.error('Failed to switch workspace in dashboard:', err);
    }
  };

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good Morning';
    if (hour < 17) return 'Good Afternoon';
    return 'Good Evening';
  };

  const goToProjects = () => {
    navigation.navigate('ProjectsScreen');
  };

  const goToTasks = () => {
    navigation.navigate('TasksScreen');
  };

  const goToNotes = () => {
    navigation.navigate('NotesScratchpadScreen');
  };

  const goToReminders = () => {
    navigation.navigate('ReminderCenterScreen');
  };

  const goToAnnouncements = () => {
    navigation.navigate('AnnouncementsScreen');
  };

  const goToExpenses = () => {
    navigation.navigate('ExpensesScreen');
  };

  const expenseSummary = React.useMemo(() => {
    const baseCurr = expenseAllowances?.base_currency || 'INR';
    const pendingTotal = expenseClaims
      .filter((c) =>
        ['SUBMITTED', 'IN_REVIEW', 'FINANCE_REVIEW', 'CLARIFICATION_REQUESTED'].includes(c.status)
      )
      .reduce((s, c) => s + Number(c.total_base_amount || 0), 0);
    const approvedUnpaid = expenseClaims
      .filter((c) => ['APPROVED', 'REIMBURSEMENT_PROCESSING'].includes(c.status))
      .reduce((s, c) => s + Number(c.approved_base_amount || c.total_base_amount || 0), 0);
    const paidTotal = expenseClaims
      .filter((c) => c.status === 'PAID')
      .reduce((s, c) => s + Number(c.approved_base_amount || c.total_base_amount || 0), 0);
    return { baseCurr, pendingTotal, approvedUnpaid, paidTotal };
  }, [expenseClaims, expenseAllowances]);

  // Extract metrics matching http://localhost:5173/projects
  const summary = metrics?.summary || {};
  const health = metrics?.health || { onTrack: 0, atRisk: 0, delayed: 0 };
  const currency = summary.currency || 'INR';
  const upcomingMilestones = metrics?.upcomingMilestones || [];
  const upcomingCount = Number(
    metrics?.upcomingMilestonesCount ?? upcomingMilestones.length
  );
  const upcoming30Count = Number(
    metrics?.upcoming30DaysCount ?? upcomingCount
  );
  const overdueCount = Number(
    metrics?.overdueMilestonesCount ?? metrics?.overdueMilestones?.length ?? 0
  );
  const totalApproved = Number(summary.total_approved_budget) || 0;
  const totalActual = Number(summary.total_actual_cost) || 0;
  const activeProjectsCount = summary.active_projects ?? 0;
  const totalProjectsCount = summary.total_projects ?? 0;

  // Extract task priority distribution matching http://localhost:5173/tasks
  const taskMetrics = taskDashboard?.metrics || {};
  const prioritiesList = taskDashboard?.priorities || [];
  const totalTasks =
    Number(taskMetrics.total) ||
    prioritiesList.reduce((acc, p) => acc + (Number(p.count) || 0), 0);

  const PRIORITY_CONFIG = [
    { key: 'urgent', label: 'Urgent', color: '#EF4444' },
    { key: 'high', label: 'High', color: '#F59E0B' },
    { key: 'medium', label: 'Medium', color: '#38BDF8' },
    { key: 'low', label: 'Low', color: '#94A3B8' },
  ] as const;

  const priorityBreakdown = PRIORITY_CONFIG.map(({ key, label, color }) => {
    const found = prioritiesList.find(
      (p) => (p.priority || '').toLowerCase() === key
    );
    const count = found ? Number(found.count) || 0 : 0;
    const pct = totalTasks > 0 ? Math.round((count / totalTasks) * 100) : 0;
    return { key, label, color, count, pct };
  });

  const userName = user?.name ? user.name.split(' ')[0] : 'Alex';

  return (
    <ScreenWrapper
      dark={false}
      statusBarStyle="dark-content"
      edges={['top', 'left', 'right']}
      style={{ backgroundColor: '#FFFFFF' }}
    >
      <ScrollView
        style={styles.screenScroll}
        contentContainerStyle={styles.scrollContent}
        stickyHeaderIndices={[0]}
        showsVerticalScrollIndicator={true}
        keyboardShouldPersistTaps="handled"
        bounces={true}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#6366F1"
          />
        }
      >
        {/* Index 0: Sticky Header */}
        <View style={styles.stickyHeaderContainer}>
          <View style={styles.topBrandBar}>
            <View style={styles.logoClipWrap}>
              <Image
                source={require('../../Images/logo.png')}
                style={styles.logoImage}
                resizeMode="contain"
              />
            </View>

            <View style={styles.headerRight}>
              <TouchableOpacity
                style={styles.notifBtn}
                onPress={handleOpenNotifications}
                activeOpacity={0.75}
                accessibilityLabel="Notifications"
              >
                <Bell size={20} color="#17365D" strokeWidth={2.2} />
                {unreadNotifCount > 0 && (
                  <View style={styles.notifBadge}>
                    <Text style={styles.notifBadgeText}>
                      {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.avatarContainer}
                onPress={() => navigation.navigate('ProfileTab')}
                activeOpacity={0.8}
              >
                <Text style={styles.avatarInitialsText}>
                  {getInitials(user?.name || user?.username)}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.greetingRow}>
            <Text style={styles.greetingSubtitle}>{getGreeting()}</Text>
            <Text style={styles.greetingTitle}>Hello, {userName} 👋</Text>
          </View>
        </View>

        {/* After-Header Rounded Curve Sheet */}
        <View style={styles.afterHeaderSheet}>
          {/* Active Workspace Banner with Switcher */}
          <TouchableOpacity
            style={styles.workspaceBanner}
            onPress={() => setIsCompanyModalOpen(true)}
            activeOpacity={0.8}
          >
            <View style={styles.workspaceBannerLeft}>
              <Building size={14} color="#2878C7" />
              <Text style={styles.workspaceBannerText} numberOfLines={1}>
                Active Workspace:{' '}
                <Text style={styles.workspaceBannerHighlight}>
                  {currentCompanyObj?.name || 'Default Company'}
                </Text>
              </Text>
            </View>
            <View style={styles.switchCompanyPill}>
              <Text style={styles.switchCompanyText}>Switch</Text>
              <ChevronDown size={12} color="#2878C7" />
            </View>
          </TouchableOpacity>

          <View style={styles.bodyContent}>
          {!hasAnyDashboardSection && !permHasLoaded && (permLoading || loading) ? (
            <View style={styles.restrictedLoadingCard}>
              <ActivityIndicator size="small" color="#2878C7" />
              <Text style={styles.restrictedLoadingText}>
                Checking your workspace permissions...
              </Text>
            </View>
          ) : !hasAnyDashboardSection ? (
            <View style={styles.restrictedWrap}>
              {/* Access Notice Hero Card */}
              <View style={styles.restrictedHeroCard}>
                <View style={styles.restrictedIconOuter}>
                  <View style={styles.restrictedIconInner}>
                    <ShieldAlert size={30} color="#E11D48" strokeWidth={2.2} />
                  </View>
                </View>

                <View style={styles.restrictedMetaRow}>
                  <View style={styles.restrictedRolePill}>
                    <Text style={styles.restrictedRoleText}>
                      {(user?.role || 'Staff').toUpperCase()}
                    </Text>
                  </View>
                  {Boolean(currentCompanyObj?.name) && (
                    <View style={styles.restrictedWorkspacePill}>
                      <Building size={11} color="#2878C7" />
                      <Text style={styles.restrictedWorkspaceText} numberOfLines={1}>
                        {currentCompanyObj?.name}
                      </Text>
                    </View>
                  )}
                </View>

                <Text style={styles.restrictedTitle}>No Dashboard Permission</Text>
                <Text style={styles.restrictedSubtitle}>
                  Your role doesn't currently have read access to Projects, Tasks, Notes,
                  Expenses, Reminders, or Announcements in{' '}
                  <Text style={styles.restrictedHighlight}>
                    {currentCompanyObj?.name || 'this workspace'}
                  </Text>
                  . Contact your administrator to enable module access.
                </Text>

                <View style={styles.restrictedBtnRow}>
                  <TouchableOpacity
                    style={styles.restrictedPrimaryBtn}
                    activeOpacity={0.85}
                    disabled={permLoading || refreshing}
                    onPress={onRefresh}
                  >
                    <RefreshCw size={15} color="#FFFFFF" />
                    <Text style={styles.restrictedPrimaryBtnText}>
                      {permLoading || refreshing ? 'Checking...' : 'Refresh Access'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.restrictedSecondaryBtn}
                    activeOpacity={0.8}
                    onPress={handleOpenNotifications}
                  >
                    <Bell size={15} color="#17365D" />
                    <Text style={styles.restrictedSecondaryBtnText}>
                      Alerts{unreadNotifCount > 0 ? ` (${unreadNotifCount})` : ''}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Available Quick Access */}
              <View style={styles.restrictedQuickSection}>
                <Text style={styles.restrictedQuickHeading}>Available Quick Access</Text>
                <View style={styles.restrictedQuickGrid}>
                  {canReadChat && (
                    <TouchableOpacity
                      style={styles.restrictedQuickCard}
                      activeOpacity={0.8}
                      onPress={() => navigation.navigate('ChatTab')}
                    >
                      <View style={[styles.restrictedQuickIcon, { backgroundColor: '#EFF6FF' }]}>
                        <MessageSquare size={18} color="#2563EB" />
                      </View>
                      <Text style={styles.restrictedQuickTitle}>Team Chat</Text>
                      <Text style={styles.restrictedQuickSub} numberOfLines={1}>
                        Messages & channels
                      </Text>
                    </TouchableOpacity>
                  )}

                  {canReadCalendar && (
                    <TouchableOpacity
                      style={styles.restrictedQuickCard}
                      activeOpacity={0.8}
                      onPress={() => navigation.navigate('CalendarScreen')}
                    >
                      <View style={[styles.restrictedQuickIcon, { backgroundColor: '#ECFDF5' }]}>
                        <Calendar size={18} color="#059669" />
                      </View>
                      <Text style={styles.restrictedQuickTitle}>Calendar</Text>
                      <Text style={styles.restrictedQuickSub} numberOfLines={1}>
                        Schedule & events
                      </Text>
                    </TouchableOpacity>
                  )}

                  {canReadMeetings && (
                    <TouchableOpacity
                      style={styles.restrictedQuickCard}
                      activeOpacity={0.8}
                      onPress={() => navigation.navigate('MeetingsScreen')}
                    >
                      <View style={[styles.restrictedQuickIcon, { backgroundColor: '#F5F3FF' }]}>
                        <Video size={18} color="#7C3AED" />
                      </View>
                      <Text style={styles.restrictedQuickTitle}>Meetings</Text>
                      <Text style={styles.restrictedQuickSub} numberOfLines={1}>
                        Join or review calls
                      </Text>
                    </TouchableOpacity>
                  )}

                  {canReadKb && (
                    <TouchableOpacity
                      style={styles.restrictedQuickCard}
                      activeOpacity={0.8}
                      onPress={() => navigation.navigate('KnowledgeBaseScreen')}
                    >
                      <View style={[styles.restrictedQuickIcon, { backgroundColor: '#FFFBEB' }]}>
                        <BookOpen size={18} color="#D97706" />
                      </View>
                      <Text style={styles.restrictedQuickTitle}>Knowledge Base</Text>
                      <Text style={styles.restrictedQuickSub} numberOfLines={1}>
                        Guides & SOPs
                      </Text>
                    </TouchableOpacity>
                  )}

                  <TouchableOpacity
                    style={styles.restrictedQuickCard}
                    activeOpacity={0.8}
                    onPress={() => navigation.navigate('AddMenuScreen')}
                  >
                    <View style={[styles.restrictedQuickIcon, { backgroundColor: '#F1F5F9' }]}>
                      <LayoutGrid size={18} color="#17365D" />
                    </View>
                    <Text style={styles.restrictedQuickTitle}>All Modules</Text>
                    <Text style={styles.restrictedQuickSub} numberOfLines={1}>
                      Browse allowed tools
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.restrictedQuickCard}
                    activeOpacity={0.8}
                    onPress={() => navigation.navigate('ProfileTab')}
                  >
                    <View style={[styles.restrictedQuickIcon, { backgroundColor: '#EFF6FF' }]}>
                      <UserCheck size={18} color="#17365D" />
                    </View>
                    <Text style={styles.restrictedQuickTitle}>My Profile</Text>
                    <Text style={styles.restrictedQuickSub} numberOfLines={1}>
                      Role & account info
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          ) : null}

          {/* Project Section Title */}
          {canReadProjects && (
            <>
          <View style={styles.projectSectionHeader}>
            <Text style={styles.sectionTitle}>Project</Text>
            <TouchableOpacity
              onPress={goToProjects}
              activeOpacity={0.7}
              style={styles.arrowIconBtn}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <ChevronRight size={22} color="#17365D" strokeWidth={2.4} />
            </TouchableOpacity>
          </View>

          {/* Row 1: 3 Horizontal Project KPI Cards */}
          <View style={styles.statsRow}>
            {/* Card 1: Active Projects */}
            <TouchableOpacity
              style={styles.statCard}
              onPress={goToProjects}
              activeOpacity={0.7}
            >
              <View style={[styles.statIconCircle, styles.statIconBlue]}>
                <FolderKanban size={17} color="#2878C7" strokeWidth={2.2} />
              </View>
              <Text style={styles.statValue}>{activeProjectsCount}</Text>
              <Text style={styles.statLabel} numberOfLines={1}>
                Active Projects
              </Text>
              <Text style={styles.statSubtext} numberOfLines={1}>
                {totalProjectsCount} total
              </Text>
            </TouchableOpacity>

            {/* Card 2: Total Approved Budget */}
            <TouchableOpacity
              style={styles.statCard}
              onPress={goToProjects}
              activeOpacity={0.7}
            >
              <View style={[styles.statIconCircle, styles.statIconPurple]}>
                <PieChart size={17} color="#9333EA" strokeWidth={2.2} />
              </View>
              <Text style={styles.statValue} numberOfLines={1}>
                {formatCurr(totalApproved, currency)}
              </Text>
              <Text style={styles.statLabel} numberOfLines={1}>
                Approved Budget
              </Text>
              <Text style={styles.statSubtext} numberOfLines={1}>
                Spent: {formatCurr(totalActual, currency)}
              </Text>
            </TouchableOpacity>

            {/* Card 3: Upcoming Milestones */}
            <TouchableOpacity
              style={styles.statCard}
              onPress={goToProjects}
              activeOpacity={0.7}
            >
              <View style={[styles.statIconCircle, styles.statIconAmber]}>
                <Flag size={17} color="#D97706" strokeWidth={2.2} />
              </View>
              <Text style={styles.statValue}>{upcomingCount}</Text>
              <Text style={styles.statLabel} numberOfLines={1}>
                Milestones
              </Text>
              <Text style={styles.statSubtext} numberOfLines={1}>
                {upcoming30Count > 0 ? `${upcoming30Count} in 30d` : 'Next 30 days'}
                {overdueCount > 0 ? ` • ${overdueCount} overdue` : ''}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Row 2: Full-width Schedule Health Card */}
          <TouchableOpacity
            style={styles.scheduleHealthCard}
            onPress={goToProjects}
            activeOpacity={0.75}
          >
            <View style={styles.scheduleHealthLeft}>
              <View style={[styles.statIconCircle, styles.statIconGreen, { marginBottom: 0 }]}>
                <Activity size={17} color="#10B981" strokeWidth={2.2} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.scheduleHealthTitle}>Schedule Health</Text>
                <Text style={styles.statSubtext} numberOfLines={1}>
                  Milestone &amp; risk gates
                </Text>
              </View>
            </View>

            <View style={styles.healthRow}>
              <View style={[styles.healthPill, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
                <Text style={[styles.healthText, { color: '#047857' }]}>
                  {health.onTrack} Track
                </Text>
              </View>
              <View style={[styles.healthPill, { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' }]}>
                <Text style={[styles.healthText, { color: '#B45309' }]}>
                  {health.atRisk} Risk
                </Text>
              </View>
              {health.delayed > 0 ? (
                <View style={[styles.healthPill, { backgroundColor: '#FEF2F2', borderColor: '#FECACA' }]}>
                  <Text style={[styles.healthText, { color: '#B91C1C' }]}>
                    {health.delayed} Late
                  </Text>
                </View>
              ) : null}
            </View>
          </TouchableOpacity>
            </>
          )}

        {/* Featured Card: "Task Management" Theme Linear Gradient Card with Task Priority Distribution */}
        {canReadTasks && (
        <View style={styles.taskCardContainer}>
          <Svg style={StyleSheet.absoluteFill}>
            <Defs>
              <LinearGradient id="themeLinearGradient" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor="#0B1B36" />
                <Stop offset="0.5" stopColor="#17365D" />
                <Stop offset="1" stopColor="#2878C7" />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" rx={24} fill="url(#themeLinearGradient)" />
            {/* Ambient decorative glowing paths */}
            <Path
              d="M 160 0 Q 240 70 380 30 L 380 0 Z"
              fill="rgba(40, 120, 199, 0.22)"
            />
            <Path
              d="M 210 210 Q 290 140 380 170 L 380 210 Z"
              fill="rgba(40, 120, 199, 0.16)"
            />
          </Svg>

          <View style={styles.taskCardInner}>
            {/* Top Row: Pill Tag with CheckSquare icon + "Task management", and Arrow button on right */}
            <View style={styles.taskTopRow}>
              <TouchableOpacity
                style={styles.taskTag}
                onPress={goToTasks}
                activeOpacity={0.8}
              >
                <CheckSquare size={13} color="#93C5FD" strokeWidth={2.4} />
                <Text style={styles.taskTagText}>Task management</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.taskActionBtn}
                onPress={goToTasks}
                activeOpacity={0.8}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              >
                <ChevronRight size={18} color="#17365D" strokeWidth={2.8} />
              </TouchableOpacity>
            </View>

            {/* Header & Subtitle */}
            <TouchableOpacity
              style={styles.taskHeaderBlock}
              onPress={goToTasks}
              activeOpacity={0.85}
            >
              <Text style={styles.taskCardTitle}>Task Priority Distribution</Text>
            </TouchableOpacity>

            {/* Priority Distribution: All 4 priorities */}
            <View style={styles.priorityDistributionList}>
              {priorityBreakdown.map((item) => (
                <View key={item.key} style={styles.priorityRowItem}>
                  <View style={styles.priorityLabelRow}>
                    <View style={styles.priorityLabelLeft}>
                      <View
                        style={[
                          styles.priorityIndicatorDot,
                          { backgroundColor: item.color },
                        ]}
                      />
                      <Text style={styles.priorityNameText}>{item.label} Priority</Text>
                    </View>
                    <Text style={styles.priorityCountText}>
                      {item.count}{' '}
                      <Text style={styles.priorityPctText}>({item.pct}%)</Text>
                    </Text>
                  </View>

                  <View style={styles.priorityTrack}>
                    <View
                      style={[
                        styles.priorityFill,
                        {
                          width: `${Math.max(item.pct, item.count > 0 ? 6 : 0)}%`,
                          backgroundColor: item.color,
                        },
                      ]}
                    />
                  </View>
                </View>
              ))}
            </View>
          </View>
        </View>
        )}

        {/* Section: Notes (Max 2 cards) */}
        {canReadNotes && (
        <View style={styles.notesSection}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Notes</Text>
            <TouchableOpacity
              onPress={goToNotes}
              activeOpacity={0.7}
              style={styles.seeMoreBtn}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Text style={styles.seeMoreText}>See more ({notes.length})</Text>
              <ChevronRight size={16} color="#17365D" strokeWidth={2.5} />
            </TouchableOpacity>
          </View>

          {loading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator size="small" color="#2878C7" />
              <Text style={styles.loadingText}>Loading notes...</Text>
            </View>
          ) : notes.length === 0 ? (
            <TouchableOpacity
              style={styles.emptyCard}
              onPress={goToNotes}
              activeOpacity={0.7}
            >
              <FileText size={28} color="#94A3B8" />
              <Text style={styles.emptyTitle}>No notes yet</Text>
              <Text style={styles.emptySubtitle}>
                Tap here to capture your first note or scratchpad idea.
              </Text>
            </TouchableOpacity>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.notesHorizontalRow}
            >
              {notes.slice(0, 2).map((note) => {
                const plainSnippet = stripHtml(note.content);
                const priorityMeta =
                  NOTE_PRIORITIES[note.priority] || NOTE_PRIORITIES.medium;
                const cardBg =
                  note.color && note.color !== '#FFFFFF' ? note.color : '#FFFFFF';
                const isOwner =
                  note.my_permission === 'owner' || note.owner_id === user?.id;

                return (
                  <TouchableOpacity
                    key={note.id}
                    onPress={goToNotes}
                    activeOpacity={0.82}
                    style={[
                      styles.noteCard,
                      { backgroundColor: cardBg },
                      note.is_pinned && styles.noteCardPinned,
                    ]}
                  >
                    <View style={styles.noteCardBody}>
                      {/* Top Row: Priority Badge, Ownership/Sharing Badge, Pin Indicator */}
                      <View style={styles.noteTopRow}>
                        <View style={styles.noteBadgeRow}>
                          <View
                            style={[
                              styles.notePriorityBadge,
                              {
                                backgroundColor: priorityMeta.bg,
                                borderColor: priorityMeta.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.notePriorityBadgeText,
                                { color: priorityMeta.text },
                              ]}
                            >
                              {priorityMeta.label}
                            </Text>
                          </View>

                          {isOwner ? (
                            Number(note.shares_count) > 0 ? (
                              <View style={styles.noteShareBadge}>
                                <Share2 size={10} color="#4338CA" />
                                <Text style={styles.noteShareBadgeText}>
                                  Shared ({note.shares_count})
                                </Text>
                              </View>
                            ) : (
                              <View style={styles.notePrivateBadge}>
                                <Lock size={10} color="#64748B" />
                                <Text style={styles.notePrivateBadgeText}>Private</Text>
                              </View>
                            )
                          ) : (
                            <View style={styles.noteSharedWithMeBadge}>
                              <Users size={10} color="#0369A1" />
                              <Text
                                style={styles.noteSharedWithMeText}
                                numberOfLines={1}
                              >
                                {(note.my_permission || 'view')} • {note.owner_name || 'Shared'}
                              </Text>
                            </View>
                          )}
                        </View>

                        {note.is_pinned && (
                          <View style={styles.notePinBadge}>
                            <Pin size={11} color="#2878C7" fill="#2878C7" />
                          </View>
                        )}
                      </View>

                      {/* Title & Snippet */}
                      <Text style={styles.noteCardTitle} numberOfLines={1}>
                        {note.title}
                      </Text>
                      <Text style={styles.noteCardSnippet} numberOfLines={2}>
                        {plainSnippet || 'No additional text content...'}
                      </Text>

                      {/* Labels / Tags */}
                      {Array.isArray(note.labels) && note.labels.length > 0 && (
                        <View style={styles.noteLabelsRow}>
                          {note.labels.slice(0, 2).map((lbl, idx) => (
                            <View key={idx} style={styles.noteLabelPill}>
                              <Text style={styles.noteLabelText} numberOfLines={1}>
                                #{lbl}
                              </Text>
                            </View>
                          ))}
                          {note.labels.length > 2 && (
                            <Text style={styles.noteLabelMore}>
                              +{note.labels.length - 2}
                            </Text>
                          )}
                        </View>
                      )}
                    </View>

                    {/* Bottom Footer: Checklists, Attachments, Links, Version, Date */}
                    <View style={styles.noteBottomRow}>
                      <View style={styles.noteFooterIndicators}>
                        {Number(note.total_checklists) > 0 && (
                          <View style={styles.checklistMiniPill}>
                            <CheckSquare size={10} color="#15803D" />
                            <Text style={styles.checklistMiniText}>
                              {note.completed_checklists || 0}/{note.total_checklists}
                            </Text>
                          </View>
                        )}
                        {Number(note.attachments_count) > 0 && (
                          <View style={styles.noteMetricChip}>
                            <Paperclip size={10} color="#64748B" />
                            <Text style={styles.noteMetricChipText}>
                              {note.attachments_count}
                            </Text>
                          </View>
                        )}
                        {Number(note.links_count) > 0 && (
                          <View style={styles.noteMetricChip}>
                            <Link2 size={10} color="#2563EB" />
                            <Text style={styles.noteMetricChipText}>
                              {note.links_count}
                            </Text>
                          </View>
                        )}
                        <Text style={styles.noteVersionText}>
                          v{note.version || 1}
                        </Text>
                      </View>

                      <Text style={styles.noteDateText} numberOfLines={1}>
                        {formatDate(note.updated_at || note.created_at)}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}
        </View>
        )}
         {/* Section: Expenses (4 KPI Cards) */}
        {canReadExpenses && (
        <View style={styles.expensesSection}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Expenses</Text>
            <TouchableOpacity
              onPress={goToExpenses}
              activeOpacity={0.7}
              style={styles.arrowIconBtn}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <ChevronRight size={22} color="#17365D" strokeWidth={2.4} />
            </TouchableOpacity>
          </View>

          <View style={styles.expenseKpiGrid}>
            <TouchableOpacity
              style={styles.expenseKpiCard}
              onPress={goToExpenses}
              activeOpacity={0.8}
            >
              <Text style={styles.expenseKpiLbl}>IN REVIEW / PENDING</Text>
              <Text style={styles.expenseKpiVal} numberOfLines={1}>
                {formatExpenseMoney(expenseSummary.pendingTotal, expenseSummary.baseCurr)}
              </Text>
              <Text style={[styles.expenseKpiSub, { color: '#4F46E5' }]}>
                Awaiting manager or finance approval
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.expenseKpiCard}
              onPress={goToExpenses}
              activeOpacity={0.8}
            >
              <Text style={styles.expenseKpiLbl}>APPROVED (UNPAID)</Text>
              <Text style={[styles.expenseKpiVal, { color: '#047857' }]} numberOfLines={1}>
                {formatExpenseMoney(expenseSummary.approvedUnpaid, expenseSummary.baseCurr)}
              </Text>
              <Text style={styles.expenseKpiSub}>Queued for reimbursement payout</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.expenseKpiCard}
              onPress={goToExpenses}
              activeOpacity={0.8}
            >
              <Text style={styles.expenseKpiLbl}>REIMBURSED (PAID)</Text>
              <Text style={[styles.expenseKpiVal, { color: '#0F766E' }]} numberOfLines={1}>
                {formatExpenseMoney(expenseSummary.paidTotal, expenseSummary.baseCurr)}
              </Text>
              <Text style={styles.expenseKpiSub}>Settled to bank / payroll</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.expenseKpiCard}
              onPress={goToExpenses}
              activeOpacity={0.8}
            >
              <Text style={styles.expenseKpiLbl}>MILEAGE &amp; PER-DIEM</Text>
              <View style={styles.expenseAllowPillsWrap}>
                <View
                  style={[
                    styles.expenseAllowChip,
                    expenseAllowances?.allow_mileage
                      ? styles.expenseAllowChipOn
                      : styles.expenseAllowChipOff,
                  ]}
                >
                  <Text
                    style={[
                      styles.expenseAllowChipText,
                      { color: expenseAllowances?.allow_mileage ? '#047857' : '#64748B' },
                    ]}
                    numberOfLines={1}
                  >
                    Mileage:{' '}
                    {expenseAllowances?.allow_mileage
                      ? `${expenseAllowances.mileage_rate_per_unit}/${expenseAllowances.mileage_unit}`
                      : 'Not Approved'}
                  </Text>
                </View>
                <View
                  style={[
                    styles.expenseAllowChip,
                    expenseAllowances?.allow_per_diem
                      ? styles.expenseAllowChipOn
                      : styles.expenseAllowChipOff,
                  ]}
                >
                  <Text
                    style={[
                      styles.expenseAllowChipText,
                      { color: expenseAllowances?.allow_per_diem ? '#047857' : '#64748B' },
                    ]}
                    numberOfLines={1}
                  >
                    Per-Diem:{' '}
                    {expenseAllowances?.allow_per_diem
                      ? `${expenseAllowances.per_diem_daily_rate}/day`
                      : 'Not Approved'}
                  </Text>
                </View>
              </View>
            </TouchableOpacity>
          </View>
        </View>
        )}

        {/* Section: Reminders (4 KPI Cards matching ReminderCenterScreen) */}
        {canReadReminders && (
        <View style={styles.moduleKpiSection}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Reminders</Text>
            <TouchableOpacity
              onPress={goToReminders}
              activeOpacity={0.7}
              style={styles.arrowIconBtn}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <ChevronRight size={22} color="#17365D" strokeWidth={2.4} />
            </TouchableOpacity>
          </View>

          <View style={styles.moduleKpiGrid}>
            <TouchableOpacity
              style={styles.moduleKpiCard}
              onPress={goToReminders}
              activeOpacity={0.8}
            >
              <View style={[styles.moduleKpiIconBox, { backgroundColor: '#FEF2F2' }]}>
                <AlertTriangle size={16} color="#DC2626" />
              </View>
              <View style={styles.moduleKpiTextWrap}>
                <Text style={[styles.moduleKpiValue, { color: '#DC2626' }]}>
                  {Number(reminderMetrics.overdue_count || 0)}
                </Text>
                <Text style={styles.moduleKpiLabel} numberOfLines={1}>
                  Overdue
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.moduleKpiCard}
              onPress={goToReminders}
              activeOpacity={0.8}
            >
              <View style={[styles.moduleKpiIconBox, { backgroundColor: '#EFF6FF' }]}>
                <Clock size={16} color="#2563EB" />
              </View>
              <View style={styles.moduleKpiTextWrap}>
                <Text style={[styles.moduleKpiValue, { color: '#2563EB' }]}>
                  {Number(reminderMetrics.today_count || 0)}
                </Text>
                <Text style={styles.moduleKpiLabel} numberOfLines={1}>
                  Today
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.moduleKpiCard}
              onPress={goToReminders}
              activeOpacity={0.8}
            >
              <View style={[styles.moduleKpiIconBox, { backgroundColor: '#FFFBEB' }]}>
                <Bell size={16} color="#D97706" />
              </View>
              <View style={styles.moduleKpiTextWrap}>
                <Text style={[styles.moduleKpiValue, { color: '#D97706' }]}>
                  {Number(reminderMetrics.snoozed_count || 0)}
                </Text>
                <Text style={styles.moduleKpiLabel} numberOfLines={1}>
                  Snoozed
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.moduleKpiCard}
              onPress={goToReminders}
              activeOpacity={0.8}
            >
              <View style={[styles.moduleKpiIconBox, { backgroundColor: '#ECFDF5' }]}>
                <Calendar size={16} color="#16A34A" />
              </View>
              <View style={styles.moduleKpiTextWrap}>
                <Text style={[styles.moduleKpiValue, { color: '#16A34A' }]}>
                  {Number(reminderMetrics.upcoming_count || 0)}
                </Text>
                <Text style={styles.moduleKpiLabel} numberOfLines={1}>
                  Upcoming
                </Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>
        )}

        {/* Section: Announcements (4 KPI Cards matching AnnouncementsScreen) */}
        {canReadAnnouncements && (
        <View style={styles.moduleKpiSection}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Announcements</Text>
            <TouchableOpacity
              onPress={goToAnnouncements}
              activeOpacity={0.7}
              style={styles.arrowIconBtn}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <ChevronRight size={22} color="#17365D" strokeWidth={2.4} />
            </TouchableOpacity>
          </View>

          <View style={styles.moduleKpiGrid}>
            <TouchableOpacity
              style={styles.moduleKpiCard}
              onPress={goToAnnouncements}
              activeOpacity={0.8}
            >
              <View style={[styles.moduleKpiIconBox, { backgroundColor: '#EFF6FF' }]}>
                <Newspaper size={16} color="#1D4ED8" />
              </View>
              <View style={styles.moduleKpiTextWrap}>
                <Text style={styles.moduleKpiValue}>
                  {Number(announcementStats.total_active || 0)}
                </Text>
                <Text style={styles.moduleKpiLabel} numberOfLines={1}>
                  Active Notices
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.moduleKpiCard}
              onPress={goToAnnouncements}
              activeOpacity={0.8}
            >
              <View style={[styles.moduleKpiIconBox, { backgroundColor: '#FFFBEB' }]}>
                <Pin size={16} color="#B45309" />
              </View>
              <View style={styles.moduleKpiTextWrap}>
                <Text style={styles.moduleKpiValue}>
                  {Number(announcementStats.pinned_count || 0)}
                </Text>
                <Text style={styles.moduleKpiLabel} numberOfLines={1}>
                  Pinned Bulletins
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.moduleKpiCard,
                Number(announcementStats.unacknowledged_count || 0) > 0 &&
                  styles.moduleKpiCardHighlight,
              ]}
              onPress={goToAnnouncements}
              activeOpacity={0.8}
            >
              <View
                style={[
                  styles.moduleKpiIconBox,
                  {
                    backgroundColor:
                      Number(announcementStats.unacknowledged_count || 0) > 0
                        ? '#D97706'
                        : '#F1F5F9',
                  },
                ]}
              >
                <CheckCircle2
                  size={16}
                  color={
                    Number(announcementStats.unacknowledged_count || 0) > 0
                      ? '#FFFFFF'
                      : '#475569'
                  }
                />
              </View>
              <View style={styles.moduleKpiTextWrap}>
                <Text style={styles.moduleKpiValue}>
                  {Number(announcementStats.unacknowledged_count || 0)}
                </Text>
                <Text style={styles.moduleKpiLabel} numberOfLines={1}>
                  Needs Confirmation
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.moduleKpiCard}
              onPress={goToAnnouncements}
              activeOpacity={0.8}
            >
              <View style={[styles.moduleKpiIconBox, { backgroundColor: '#FFF1F2' }]}>
                <AlertTriangle size={16} color="#BE123C" />
              </View>
              <View style={styles.moduleKpiTextWrap}>
                <Text style={styles.moduleKpiValue}>
                  {Number(announcementStats.urgent_count || 0)}
                </Text>
                <Text style={styles.moduleKpiLabel} numberOfLines={1}>
                  Urgent Updates
                </Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>
        )}
        </View>
        </View>
      </ScrollView>

      {/* Select Workspace / Company Modal */}
      <Modal
        visible={isCompanyModalOpen}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setIsCompanyModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setIsCompanyModalOpen(false)}
        >
          <View
            style={[
              styles.dropdownModalBox,
              { paddingBottom: Math.max(insets.bottom + 12, 32) },
            ]}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.dropdownModalHeader}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={styles.dropdownModalTitle}>Select Workspace / Company</Text>
                <Text style={styles.dropdownModalSubtitle}>
                  Choose which company workspace to view on your dashboard
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsCompanyModalOpen(false)}
                style={styles.modalCloseBtn}
              >
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.dropdownScrollBox}
              contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) }}
              nestedScrollEnabled
              showsVerticalScrollIndicator
            >
              {(companies.length > 0 ? companies : (user?.companies || [])).map((c: any) => {
                const isSelected = c.id === currentCompanyId;
                return (
                  <TouchableOpacity
                    key={c.id}
                    style={[
                      styles.companySelectOption,
                      isSelected && styles.companySelectOptionActive,
                    ]}
                    onPress={() => handleSelectCompany(c)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.companySelectLeft}>
                      <View
                        style={[
                          styles.companyIconCircle,
                          isSelected && styles.companyIconCircleActive,
                        ]}
                      >
                        <Building
                          size={15}
                          color={isSelected ? '#FFFFFF' : '#2878C7'}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[
                            styles.companyOptionName,
                            isSelected && styles.companyOptionNameActive,
                          ]}
                        >
                          {c.name}
                        </Text>
                        <Text style={styles.companyOptionSub}>
                          Company ID: #{c.id} {c.email ? `• ${c.email}` : ''}
                        </Text>
                      </View>
                    </View>
                    {isSelected && (
                      <View style={styles.activeCheckPill}>
                        <Check size={12} color="#1D4ED8" strokeWidth={2.5} />
                        <Text style={styles.activeCheckText}>Active</Text>
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Notifications Center Modal */}
      <Modal
        visible={isNotifModalOpen}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setIsNotifModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setIsNotifModalOpen(false)}
        >
          <View
            style={[
              styles.dropdownModalBox,
              { maxHeight: '82%', paddingBottom: Math.max(insets.bottom + 12, 24) },
            ]}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.dropdownModalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                <Text style={styles.dropdownModalTitle}>Notifications</Text>
                {unreadNotifCount > 0 && (
                  <View style={styles.unreadPill}>
                    <Text style={styles.unreadPillText}>{unreadNotifCount} Unread</Text>
                  </View>
                )}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                {unreadNotifCount > 0 && (
                  <TouchableOpacity onPress={handleMarkAllNotifsRead}>
                    <Text style={styles.markAllReadText}>Mark all read</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  onPress={() => setIsNotifModalOpen(false)}
                  style={styles.modalCloseBtn}
                >
                  <X size={18} color="#64748B" />
                </TouchableOpacity>
              </View>
            </View>

            <ScrollView
              style={styles.dropdownScrollBox}
              contentContainerStyle={{ paddingBottom: 12 }}
              nestedScrollEnabled
              showsVerticalScrollIndicator
            >
              {loadingNotifs && notifications.length === 0 ? (
                <View style={styles.notifEmptyWrap}>
                  <ActivityIndicator size="small" color="#2878C7" />
                  <Text style={styles.notifEmptySub}>Loading notifications...</Text>
                </View>
              ) : notifications.length === 0 ? (
                <View style={styles.notifEmptyWrap}>
                  <BellOff size={28} color="#94A3B8" />
                  <Text style={styles.notifEmptyTitle}>You're all caught up</Text>
                  <Text style={styles.notifEmptySub}>
                    Calendar invites, reminders, and shares appear here.
                  </Text>
                </View>
              ) : (
                notifications.map((n) => {
                  const meta = getNotifIconMeta(n.type);
                  const unread = !n.is_read;
                  return (
                    <TouchableOpacity
                      key={n.id}
                      style={[styles.notifItem, unread && styles.notifItemUnread]}
                      onPress={() => handleNotificationPress(n)}
                      activeOpacity={0.75}
                    >
                      <View style={[styles.notifIconWrap, { backgroundColor: meta.bg }]}>
                        {meta.kind === 'video' ? (
                          <Video size={15} color={meta.color} />
                        ) : meta.kind === 'calendar' ? (
                          <Calendar size={15} color={meta.color} />
                        ) : meta.kind === 'share' ? (
                          <Share2 size={15} color={meta.color} />
                        ) : meta.kind === 'bell' ? (
                          <Bell size={15} color={meta.color} />
                        ) : (
                          <Info size={15} color={meta.color} />
                        )}
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={styles.notifTitleRow}>
                          <Text
                            style={[styles.notifTitle, unread && styles.notifTitleUnread]}
                            numberOfLines={1}
                          >
                            {n.title}
                          </Text>
                          {unread && <View style={styles.notifUnreadDot} />}
                        </View>
                        {!!n.message && (
                          <Text style={styles.notifMsg} numberOfLines={2}>
                            {n.message}
                          </Text>
                        )}
                        <Text style={styles.notifTime}>
                          {formatRelativeTime(n.created_at)}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => handleDeleteNotification(n.id)}
                        style={styles.notifDeleteBtn}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Trash2 size={14} color="#94A3B8" />
                      </TouchableOpacity>
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>

            <View style={styles.notifFooterBar}>
              <TouchableOpacity
                onPress={() => {
                  setIsNotifModalOpen(false);
                  navigation.navigate('CalendarScreen');
                }}
              >
                <Text style={styles.notifFooterLink}>Calendar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  setIsNotifModalOpen(false);
                  navigation.navigate('ReminderCenterScreen');
                }}
              >
                <Text style={[styles.notifFooterLink, { color: '#2563EB' }]}>
                  Open Reminder Center
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>
    </ScreenWrapper>
  );
};

const styles = StyleSheet.create({
  screenScroll: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  scrollContent: {
    flexGrow: 1,
    backgroundColor: '#FFFFFF',
  },
  stickyHeaderContainer: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 10,
    zIndex: 10,
  },
  afterHeaderSheet: {
    flex: 1,
    backgroundColor: '#F3F6FD',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    overflow: 'hidden',
  },
  bodyContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 20,
  },
  projectSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  topBrandBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  logoClipWrap: {
    width: 152,
    height: 38,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  logoImage: {
    width: 152,
    height: 152,
    marginTop: 4,
  },
  greetingRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  greetingSubtitle: {
    fontSize: 13,
    color: '#64748B',
    fontWeight: '600',
  },
  greetingTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  notifBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  notifBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#EF4444',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  notifBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  avatarContainer: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#17365D',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    ...Platform.select({
      ios: {
        shadowColor: '#17365D',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.18,
        shadowRadius: 5,
      },
      android: {
        elevation: 3,
      },
    }),
  },
  avatarInitialsText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  statCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: 'flex-start',
    borderWidth: 1,
    borderColor: 'rgba(235, 240, 248, 0.9)',
    ...Platform.select({
      ios: {
        shadowColor: '#6366F1',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.05,
        shadowRadius: 8,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  scheduleHealthCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: 'rgba(235, 240, 248, 0.9)',
    ...Platform.select({
      ios: {
        shadowColor: '#6366F1',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.05,
        shadowRadius: 8,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  scheduleHealthLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  scheduleHealthTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  statIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
  },
  statIconBlue: {
    backgroundColor: '#EFF6FF',
  },
  statIconPurple: {
    backgroundColor: '#FAF5FF',
  },
  statIconAmber: {
    backgroundColor: '#FFFBEB',
  },
  statIconGreen: {
    backgroundColor: '#ECFDF5',
  },
  healthRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 5,
  },
  healthPill: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  healthText: {
    fontSize: 10,
    fontWeight: '800',
  },
  statValue: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.2,
  },
  statLabel: {
    fontSize: 10.5,
    color: '#64748B',
    fontWeight: '600',
    marginTop: 2,
  },
  statSubtext: {
    fontSize: 9.5,
    color: '#94A3B8',
    marginTop: 1,
  },
  taskCardContainer: {
    width: '100%',
    borderRadius: 24,
    overflow: 'hidden',
    marginBottom: 24,
    ...Platform.select({
      ios: {
        shadowColor: '#17365D',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.25,
        shadowRadius: 16,
      },
      android: {
        elevation: 6,
      },
    }),
  },
  taskCardInner: {
    padding: 20,
  },
  taskTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  taskTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    gap: 6,
  },
  taskTagText: {
    fontSize: 12,
    color: '#E0E7FF',
    fontWeight: '700',
  },
  taskActionBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.12,
        shadowRadius: 4,
      },
      android: {
        elevation: 3,
      },
    }),
  },
  taskHeaderBlock: {
    marginBottom: 16,
  },
  taskCardTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.3,
  },
  taskCardSubtitle: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.78)',
    marginTop: 3,
    fontWeight: '400',
  },
  priorityDistributionList: {
    gap: 10,
  },
  priorityRowItem: {
    gap: 5,
  },
  priorityLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  priorityLabelLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  priorityIndicatorDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  priorityNameText: {
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.95)',
  },
  priorityCountText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  priorityPctText: {
    fontSize: 11,
    fontWeight: '500',
    color: 'rgba(255, 255, 255, 0.7)',
  },
  priorityTrack: {
    width: '100%',
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    overflow: 'hidden',
  },
  priorityFill: {
    height: '100%',
    borderRadius: 3,
  },
  notesSection: {
    gap: 12,
    marginBottom: 0,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.2,
  },
  arrowIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.05,
        shadowRadius: 3,
      },
      android: {
        elevation: 1,
      },
    }),
  },
  loadingBox: {
    paddingVertical: 20,
    alignItems: 'center',
    gap: 8,
  },
  loadingText: {
    fontSize: 12,
    color: '#94A3B8',
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 24,
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  emptySubtitle: {
    fontSize: 12,
    color: '#94A3B8',
    textAlign: 'center',
    lineHeight: 17,
  },
  notesHorizontalRow: {
    gap: 10,
    paddingRight: 4,
  },
  noteCard: {
    width: 200,
    height: 180,
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(226, 232, 240, 0.95)',
    justifyContent: 'space-between',
    ...Platform.select({
      ios: {
        shadowColor: '#eaedf0ff',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.06,
        shadowRadius: 6,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  noteCardBody: {
    flex: 1,
    overflow: 'hidden',
  },
  noteCardPinned: {
    borderColor: '#93C5FD',
    borderWidth: 1.5,
  },
  noteTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 4,
    marginBottom: 6,
  },
  noteBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4,
    flex: 1,
  },
  notePriorityBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 5,
    borderWidth: 1,
  },
  notePriorityBadgeText: {
    fontSize: 9.5,
    fontWeight: '700',
  },
  noteShareBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 5,
  },
  noteShareBadgeText: {
    fontSize: 9.5,
    fontWeight: '600',
    color: '#4338CA',
  },
  notePrivateBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 5,
  },
  notePrivateBadgeText: {
    fontSize: 9.5,
    fontWeight: '600',
    color: '#64748B',
  },
  noteSharedWithMeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 5,
    maxWidth: 105,
  },
  noteSharedWithMeText: {
    fontSize: 9.5,
    fontWeight: '600',
    color: '#0369A1',
    textTransform: 'capitalize',
  },
  notePinBadge: {
    padding: 4,
    borderRadius: 6,
    backgroundColor: '#EFF6FF',
  },
  noteCardTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 3,
    letterSpacing: -0.1,
    lineHeight: 17,
  },
  noteCardSnippet: {
    fontSize: 11,
    color: '#5B6573',
    lineHeight: 15,
    marginBottom: 5,
  },
  noteLabelsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },
  noteLabelPill: {
    backgroundColor: 'rgba(226, 232, 240, 0.7)',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  noteLabelText: {
    fontSize: 9.5,
    fontWeight: '600',
    color: '#334155',
  },
  noteLabelMore: {
    fontSize: 9.5,
    color: '#64748B',
    fontWeight: '600',
  },
  noteBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: 'rgba(226, 232, 240, 0.7)',
    gap: 4,
  },
  noteFooterIndicators: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
    flex: 1,
  },
  noteMetricChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 4,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  noteMetricChipText: {
    fontSize: 9.5,
    fontWeight: '600',
    color: '#475569',
  },
  noteVersionText: {
    fontSize: 9.5,
    fontWeight: '600',
    color: '#94A3B8',
  },
  noteDateText: {
    fontSize: 9.5,
    color: '#94A3B8',
    fontWeight: '500',
  },
  checklistMiniPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: '#F0FDF4',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  checklistMiniText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#15803D',
  },
  workspaceBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#DBEAFE',
  },
  workspaceBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    paddingRight: 8,
  },
  workspaceBannerText: {
    fontSize: 12,
    color: '#475569',
  },
  workspaceBannerHighlight: {
    fontWeight: '700',
    color: '#1D4ED8',
  },
  switchCompanyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#DBEAFE',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  switchCompanyText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  dropdownModalBox: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '75%',
    width: '100%',
    paddingBottom: 24,
  },
  dropdownModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  dropdownModalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
  },
  dropdownModalSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  modalCloseBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  dropdownScrollBox: {
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  companySelectOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 10,
    marginVertical: 4,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  companySelectOptionActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2878C7',
  },
  companySelectLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  companyIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#DBEAFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  companyIconCircleActive: {
    backgroundColor: '#2878C7',
  },
  companyOptionName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1E293B',
  },
  companyOptionNameActive: {
    color: '#2878C7',
    fontWeight: '700',
  },
  companyOptionSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  activeCheckPill: {
    backgroundColor: '#DBEAFE',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  activeCheckText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  unreadPill: {
    backgroundColor: '#FFF1F2',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  unreadPillText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#E11D48',
  },
  markAllReadText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563EB',
  },
  notifEmptyWrap: {
    paddingVertical: 32,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 6,
  },
  notifEmptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#334155',
    marginTop: 4,
  },
  notifEmptySub: {
    fontSize: 12,
    color: '#94A3B8',
    textAlign: 'center',
  },
  notifItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 12,
    marginVertical: 3,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  notifItemUnread: {
    backgroundColor: '#EFF6FF',
    borderColor: '#DBEAFE',
  },
  notifIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 2,
  },
  notifTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  notifTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1E293B',
    flex: 1,
  },
  notifTitleUnread: {
    fontWeight: '800',
    color: '#0F172A',
  },
  notifUnreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#2563EB',
  },
  notifMsg: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 2,
    lineHeight: 16,
  },
  notifTime: {
    fontSize: 10,
    color: '#94A3B8',
    marginTop: 4,
    fontWeight: '500',
  },
  notifDeleteBtn: {
    padding: 4,
  },
  notifFooterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  notifFooterLink: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  moduleKpiSection: {
    gap: 12,
    marginBottom: 24,
  },
  moduleKpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  moduleKpiCard: {
    width: '48.4%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 12,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.05,
        shadowRadius: 6,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  moduleKpiCardHighlight: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  moduleKpiIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moduleKpiTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  moduleKpiValue: {
    fontSize: 18,
    fontWeight: '900',
    color: '#0F172A',
  },
  moduleKpiLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
    marginTop: 1,
  },
  seeMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  seeMoreText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#17365D',
  },
  expensesSection: {
    gap: 12,
    marginBottom: 24,
  },
  expenseKpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  expenseKpiCard: {
    width: '48.4%',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    padding: 13,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.05,
        shadowRadius: 6,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  expenseKpiLbl: {
    fontSize: 10,
    fontWeight: '800',
    color: '#94A3B8',
    letterSpacing: 0.4,
  },
  expenseKpiVal: {
    fontSize: 17,
    fontWeight: '900',
    color: '#0F172A',
    marginTop: 4,
  },
  expenseKpiSub: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#64748B',
    marginTop: 4,
  },
  expenseAllowPillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 7,
  },
  expenseAllowChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  expenseAllowChipOn: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
  },
  expenseAllowChipOff: {
    backgroundColor: '#F1F5F9',
    borderColor: '#E2E8F0',
  },
  expenseAllowChipText: {
    fontSize: 10,
    fontWeight: '700',
  },
  restrictedLoadingCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 28,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: 6,
  },
  restrictedLoadingText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  restrictedWrap: {
    gap: 18,
    paddingTop: 2,
    paddingBottom: 12,
  },
  restrictedHeroCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 20,
    paddingVertical: 22,
    alignItems: 'center',
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.06,
        shadowRadius: 10,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  restrictedIconOuter: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#FFF1F2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  restrictedIconInner: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: '#FFE4E6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  restrictedMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  restrictedRolePill: {
    backgroundColor: '#17365D',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  restrictedRoleText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  restrictedWorkspacePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    maxWidth: 180,
  },
  restrictedWorkspaceText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  restrictedTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
    textAlign: 'center',
    marginBottom: 6,
  },
  restrictedSubtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: '#64748B',
    textAlign: 'center',
    marginBottom: 18,
  },
  restrictedHighlight: {
    fontWeight: '700',
    color: '#17365D',
  },
  restrictedBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    width: '100%',
  },
  restrictedPrimaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#17365D',
    paddingVertical: 12,
    borderRadius: 13,
  },
  restrictedPrimaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  restrictedSecondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingVertical: 12,
    borderRadius: 13,
  },
  restrictedSecondaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#17365D',
  },
  restrictedQuickSection: {
    gap: 10,
  },
  restrictedQuickHeading: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
    paddingHorizontal: 2,
  },
  restrictedQuickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  restrictedQuickCard: {
    width: '48.4%',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 13,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 6,
      },
      android: {
        elevation: 1,
      },
    }),
  },
  restrictedQuickIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 9,
  },
  restrictedQuickTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  restrictedQuickSub: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 2,
  },
});
