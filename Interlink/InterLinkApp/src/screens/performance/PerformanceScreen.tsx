import React, { useState, useEffect, useCallback } from 'react';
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
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import {
  LayoutDashboard,
  Target,
  MessageSquareHeart,
  GraduationCap,
  ClipboardCheck,
  CalendarCog,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  Plus,
  MessageSquare,
  ArrowRight,
  Users,
  ListChecks,
  Sparkles,
  X,
} from 'lucide-react-native';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { AppHeader } from '../../components/common/AppHeader';
import { DateTimePickerField } from '../../components/common/DateTimePickerField';
import { NoPermissionView } from '../../components/common/NoPermissionView';
import {
  GOAL_TYPE_LABELS,
  GOAL_STATUS_LABELS,
  REVIEW_STATUS_LABELS,
  formatPerfLabel,
  GoalProgressBar,
  AnonymityBadgePill,
  PerfOptionSelect,
} from '../../components/performance/PerfUiShared';
import { GoalsAndKpiPanel } from '../../components/performance/GoalsAndKpiPanel';
import { ReviewsAndFeedbackPanel } from '../../components/performance/ReviewsAndFeedbackPanel';
import { GrowthPanel } from '../../components/performance/GrowthPanel';
import { ManagerReviewPanel } from '../../components/performance/ManagerReviewPanel';
import { CycleSetupPanel } from '../../components/performance/CycleSetupPanel';
import { PerformanceReportsPanel } from '../../components/performance/PerformanceReportsPanel';
import {
  getPerformanceDashboard,
  getPerformanceMeta,
  createOneOnOneCheckin,
  updateOneOnOneCheckin,
  PerfMeta,
} from '../../api/performanceApi';
import { theme } from '../../constants/theme';
import { useAuthStore } from '../../store/authStore';
import { usePermissionStore } from '../../store/permissionStore';

type PerfTab = 'overview' | 'goals' | 'reviews' | 'growth' | 'team' | 'cycles' | 'reports';

export const PerformanceScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { user } = useAuthStore();
  const { hasPermission, isAdmin: isPermAdmin } = usePermissionStore();

  const role = (user?.role || '').toLowerCase();
  const isAdmin =
    role === 'admin' ||
    role === 'super admin' ||
    role === 'super_admin' ||
    role === 'developer' ||
    isPermAdmin;

  const canRead = hasPermission('performance', 'read');
  const canReviews = hasPermission('performance_reviews', 'read');
  const canAdmin = hasPermission('performance_admin', 'read');
  const canReports = hasPermission('performance_reports', 'read');

  const [activeTab, setActiveTab] = useState<PerfTab>('overview');
  const [refreshing, setRefreshing] = useState(false);

  // Cross-tab deep links
  const [reviewsSubHub, setReviewsSubHub] = useState<'self' | 'feedback'>('self');
  const [selectedSelfReviewId, setSelectedSelfReviewId] = useState<string | undefined>(undefined);
  const [growthSubHub, setGrowthSubHub] = useState<'skills' | 'plans'>('skills');
  const [growthUserId, setGrowthUserId] = useState<string | undefined>(undefined);

  // Overview Dashboard + Metadata
  const [loading, setLoading] = useState(true);
  const [dashboard, setDashboard] = useState<any>(null);
  const [meta, setMeta] = useState<PerfMeta | null>(null);

  // 1:1 Check-in Modal
  const [showCheckinModal, setShowCheckinModal] = useState(false);
  const [checkinForm, setCheckinForm] = useState({
    employee_id: '',
    scheduled_date: '',
    scheduled_time: '10:00',
    talking_point: '',
  });

  const loadAll = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    try {
      const [dashRes, metaRes] = await Promise.all([
        getPerformanceDashboard(),
        getPerformanceMeta(),
      ]);
      if (dashRes.success) setDashboard(dashRes.data);
      if (metaRes.success && metaRes.data) setMeta(metaRes.data);
    } catch {
      Alert.alert('Error', 'Failed to load performance dashboard.');
    } finally {
      setLoading(false);
    }
  }, [canRead]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadAll();
    setRefreshing(false);
  };

  const handleCreateCheckin = async () => {
    if (!checkinForm.scheduled_date) {
      Alert.alert('Required', 'Please select a date and time.');
      return;
    }
    const timePart = checkinForm.scheduled_time || '10:00';
    const scheduledAt = `${checkinForm.scheduled_date}T${timePart}`;
    try {
      const res = await createOneOnOneCheckin({
        employee_id: checkinForm.employee_id
          ? Number(checkinForm.employee_id)
          : meta?.currentUserId,
        scheduled_at: scheduledAt,
        employee_talking_points_json: checkinForm.talking_point
          ? [checkinForm.talking_point]
          : [],
      });
      if (res.success) {
        Alert.alert('Scheduled', '1:1 check-in scheduled.');
        setShowCheckinModal(false);
        setCheckinForm({
          employee_id: '',
          scheduled_date: '',
          scheduled_time: '10:00',
          talking_point: '',
        });
        loadAll();
      } else {
        Alert.alert('Notice', res.message || 'Failed to schedule 1:1 check-in.');
      }
    } catch {
      Alert.alert('Error', 'Failed to schedule 1:1 check-in.');
    }
  };

  const handleCompleteCheckin = async (ci: any) => {
    try {
      const res = await updateOneOnOneCheckin(ci.id, { status: 'COMPLETED' });
      if (res.success) {
        Alert.alert('Updated', '1:1 check-in marked completed.');
        loadAll();
      } else {
        Alert.alert('Notice', res.message || 'Failed to update check-in.');
      }
    } catch {
      Alert.alert('Error', 'Failed to update check-in.');
    }
  };

  if (!canRead) {
    return (
      <NoPermissionView
        moduleName="Performance & OKRs"
        headerTitle="Performance & OKRs"
        onBackPress={() => navigation.goBack()}
      />
    );
  }

  const activeCycle = dashboard?.activeCycles?.[0] || null;
  const latestMyReview = dashboard?.myReviews?.[0] || null;

  const actionItems: Array<{
    id: string;
    title: string;
    subtitle: string;
    cta: string;
    bg: string;
    border: string;
    textColor: string;
    onPress: () => void;
  }> = [];

  if (latestMyReview && ['NOT_STARTED', 'SELF_IN_PROGRESS'].includes(latestMyReview.status)) {
    actionItems.push({
      id: 'self-review',
      title: `Complete your self-assessment for ${latestMyReview.cycle_name}`,
      subtitle: latestMyReview.self_review_deadline
        ? `Due by ${String(latestMyReview.self_review_deadline).slice(0, 10)}`
        : 'Pending your reflection and submission',
      cta: latestMyReview.status === 'SELF_IN_PROGRESS' ? 'Resume Review' : 'Start Review',
      bg: '#EFF6FF',
      border: '#BFDBFE',
      textColor: '#17365D',
      onPress: () => {
        setReviewsSubHub('self');
        setSelectedSelfReviewId(String(latestMyReview.id));
        setActiveTab('reviews');
      },
    });
  }

  if ((dashboard?.pendingPeerRequests?.length || 0) > 0) {
    actionItems.push({
      id: 'peer-requests',
      title: `Reply to ${dashboard.pendingPeerRequests.length} peer feedback request${dashboard.pendingPeerRequests.length > 1 ? 's' : ''}`,
      subtitle: 'Share constructive 360° feedback with your colleagues',
      cta: 'Give Feedback',
      bg: '#F0F9FF',
      border: '#BAE6FD',
      textColor: '#17365D',
      onPress: () => {
        setReviewsSubHub('feedback');
        setActiveTab('reviews');
      },
    });
  }

  if (
    (dashboard?.teamReviewQueue?.length || 0) > 0 &&
    (meta?.permissions?.isAdmin || meta?.permissions?.performance_reviews?.read || canReviews)
  ) {
    actionItems.push({
      id: 'team-reviews',
      title: `Evaluate ${dashboard.teamReviewQueue.length} direct report${dashboard.teamReviewQueue.length > 1 ? 's' : ''}`,
      subtitle: 'Team appraisals are waiting for your manager review',
      cta: 'Review Team',
      bg: '#EEF2FF',
      border: '#C7D2FE',
      textColor: '#17365D',
      onPress: () => setActiveTab('team'),
    });
  }

  const goalsNeedingUpdate = (dashboard?.myGoals || []).filter(
    (g: any) =>
      g.status === 'AT_RISK' || g.status === 'BEHIND' || Number(g.progress_pct || 0) < 100
  );
  if (goalsNeedingUpdate.length > 0) {
    actionItems.push({
      id: 'goals-update',
      title: `Update progress on ${goalsNeedingUpdate.length} active goal${goalsNeedingUpdate.length > 1 ? 's' : ''}`,
      subtitle:
        (dashboard?.goalsSummary?.atRisk || 0) > 0
          ? `${dashboard.goalsSummary.atRisk} goal(s) marked Needs Attention`
          : 'Keep your progress sliders up to date',
      cta: 'Update Goals',
      bg: '#FFFBEB',
      border: '#FDE68A',
      textColor: '#78350F',
      onPress: () => setActiveTab('goals'),
    });
  }

  const nextCheckin = (dashboard?.checkins || []).find(
    (c: any) => c.status === 'SCHEDULED'
  );
  if (nextCheckin) {
    actionItems.push({
      id: 'next-checkin',
      title: `Upcoming 1:1 with ${Number(nextCheckin.employee_id) === Number(meta?.currentUserId) ? nextCheckin.manager_name : nextCheckin.employee_name}`,
      subtitle: `Scheduled for ${String(nextCheckin.scheduled_at).slice(0, 16).replace('T', ' ')}`,
      cta: 'Mark Done',
      bg: '#F8FAFC',
      border: '#E2E8F0',
      textColor: '#17212F',
      onPress: () => handleCompleteCheckin(nextCheckin),
    });
  }

  const rawSubNavTabs: Array<{
    key: PerfTab;
    label: string;
    Icon: any;
    screenId: string;
    visible: boolean;
  }> = [
    { key: 'overview', label: 'Overview', Icon: LayoutDashboard, screenId: 'PERF-01', visible: true },
    { key: 'goals', label: 'Goals', Icon: Target, screenId: 'PERF-02', visible: true },
    {
      key: 'reviews',
      label: 'Reviews & Feedback',
      Icon: MessageSquareHeart,
      screenId: 'PERF-03',
      visible: true,
    },
    { key: 'growth', label: 'Growth', Icon: GraduationCap, screenId: 'PERF-09', visible: true },
    { key: 'team', label: 'My Team', Icon: ClipboardCheck, screenId: 'PERF-07', visible: canReviews },
    { key: 'cycles', label: 'Cycle Setup', Icon: CalendarCog, screenId: 'PERF-06', visible: canAdmin },
    { key: 'reports', label: 'Reports', Icon: BarChart3, screenId: 'PERF-04', visible: canReports },
  ];
  const subNavTabs = rawSubNavTabs.filter((t) => t.visible);

  const currentScreenId = subNavTabs.find((t) => t.key === activeTab)?.screenId || 'PERF-01';
  const modalBottom = Math.max(insets.bottom, Platform.OS === 'android' ? 20 : 16);

  return (
    <ScreenWrapper dark={false} edges={['left', 'right']} statusBarStyle="light-content">
      <AppHeader
        title="Performance & OKRs"
        onBackPress={() => navigation.goBack()}
        showBack
        backgroundColor={theme.colors.primary}
        curveRadius={65}
        rightElement={
          <TouchableOpacity
            style={styles.headerAddBtn}
            onPress={() => setShowCheckinModal(true)}
            activeOpacity={0.8}
          >
            <Plus size={18} color="#FFFFFF" />
          </TouchableOpacity>
        }
      />

      {/* PerformanceSubNav matching web component */}
      <View style={styles.subNavCard}>
        <View style={styles.subNavHeaderRow}>
          <View style={styles.screenIdBadge}>
            <Text style={styles.screenIdText}>{currentScreenId}</Text>
          </View>
          <Text style={styles.subNavTitle}>PERFORMANCE MANAGEMENT</Text>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.subNavRow}
        >
          {subNavTabs.map((t) => {
            const IconComp = t.Icon;
            const active = activeTab === t.key;
            return (
              <TouchableOpacity
                key={t.key}
                style={[styles.subNavPill, active && styles.subNavPillActive]}
                onPress={() => setActiveTab(t.key)}
              >
                <IconComp size={13} color={active ? '#FFFFFF' : '#2878C7'} />
                <Text style={[styles.subNavText, active && styles.subNavTextActive]}>
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView
        style={styles.mainScroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 24) + 36 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={['#17365D']}
          />
        }
      >
        {activeTab === 'overview' && (
          <View style={styles.tabBody}>
            <View style={styles.overviewHeader}>
              <Text style={styles.pageH2}>Performance Dashboard</Text>
              <View style={styles.overviewActions}>
                <TouchableOpacity
                  style={styles.skyBtn}
                  onPress={() => setShowCheckinModal(true)}
                >
                  <Plus size={14} color="#FFFFFF" />
                  <Text style={styles.whiteBtnText}>Schedule 1:1 Check-in</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.navyBtn}
                  onPress={() => setActiveTab('goals')}
                >
                  <Target size={14} color="#FFFFFF" />
                  <Text style={styles.whiteBtnText}>Manage OKRs</Text>
                </TouchableOpacity>
              </View>
            </View>

            {loading ? (
              <ActivityIndicator size="large" color="#17365D" style={{ marginVertical: 28 }} />
            ) : (
              <>
                {/* Action-First Checklist */}
                <View style={styles.card}>
                  <View style={styles.rowCenterGap8}>
                    <ListChecks size={16} color="#2878C7" />
                    <Text style={styles.cardHeading}>
                      What's Waiting for You ({actionItems.length})
                    </Text>
                  </View>

                  {actionItems.length === 0 ? (
                    <View style={styles.caughtUpBox}>
                      <Sparkles size={15} color="#059669" />
                      <Text style={styles.caughtUpText}>
                        You're all caught up! No pending reviews, feedback requests, or overdue
                        check-ins right now.
                      </Text>
                    </View>
                  ) : (
                    actionItems.map((item) => (
                      <View
                        key={item.id}
                        style={[
                          styles.actionItemCard,
                          { backgroundColor: item.bg, borderColor: item.border },
                        ]}
                      >
                        <View style={styles.flex1}>
                          <Text
                            style={[styles.actionItemTitle, { color: item.textColor }]}
                            numberOfLines={2}
                          >
                            {item.title}
                          </Text>
                          <Text
                            style={[styles.actionItemSub, { color: item.textColor }]}
                            numberOfLines={2}
                          >
                            {item.subtitle}
                          </Text>
                        </View>
                        <TouchableOpacity style={styles.actionCtaBtn} onPress={item.onPress}>
                          <Text style={styles.actionCtaText}>{item.cta}</Text>
                        </TouchableOpacity>
                      </View>
                    ))
                  )}
                </View>

                {/* 4 Summary KPI Cards */}
                <View style={styles.kpiGrid}>
                  <View style={styles.kpiCard}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.kpiLbl}>Goal Attainment</Text>
                      <Target size={15} color="#2878C7" />
                    </View>
                    <View style={styles.kpiValRow}>
                      <Text style={styles.kpiVal}>{dashboard?.overallGoalProgress ?? 0}%</Text>
                      <Text style={styles.kpiSub}>
                        across {dashboard?.goalsSummary?.total ?? 0} active
                      </Text>
                    </View>
                    <View style={styles.rowGap10}>
                      <Text style={[styles.miniStat, { color: '#059669' }]}>
                        {dashboard?.goalsSummary?.onTrack ?? 0} On Track
                      </Text>
                      <Text style={[styles.miniStat, { color: '#D97706' }]}>
                        {dashboard?.goalsSummary?.atRisk ?? 0} At Risk
                      </Text>
                    </View>
                  </View>

                  <View style={styles.kpiCard}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.kpiLbl}>Active Review Cycle</Text>
                      <Calendar size={15} color="#2878C7" />
                    </View>
                    <Text style={styles.cycleNameTxt} numberOfLines={1}>
                      {activeCycle ? activeCycle.name : 'No Active Cycle'}
                    </Text>
                    <Text style={styles.kpiSub}>
                      {latestMyReview
                        ? `Status: ${formatPerfLabel(REVIEW_STATUS_LABELS, latestMyReview.status)}`
                        : activeCycle
                          ? `Ends ${String(activeCycle.end_date).slice(0, 10)}`
                          : 'Awaiting HR launch'}
                    </Text>
                    {latestMyReview && (
                      <TouchableOpacity
                        style={styles.kpiLinkRow}
                        onPress={() => {
                          setReviewsSubHub('self');
                          setSelectedSelfReviewId(String(latestMyReview.id));
                          setActiveTab('reviews');
                        }}
                      >
                        <Text style={styles.kpiLinkText}>Open Self-Assessment</Text>
                        <ArrowRight size={12} color="#2878C7" />
                      </TouchableOpacity>
                    )}
                  </View>

                  <View style={styles.kpiCard}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.kpiLbl}>Pending Peer Requests</Text>
                      <MessageSquare size={15} color="#2878C7" />
                    </View>
                    <Text style={styles.kpiVal}>
                      {dashboard?.pendingPeerRequests?.length ?? 0}
                    </Text>
                    <Text style={styles.kpiSub}>360° reviews awaiting input</Text>
                    <TouchableOpacity
                      style={styles.kpiLinkRow}
                      onPress={() => {
                        setReviewsSubHub('feedback');
                        setActiveTab('reviews');
                      }}
                    >
                      <Text style={styles.kpiLinkText}>Go to Peer Feedback</Text>
                      <ArrowRight size={12} color="#2878C7" />
                    </TouchableOpacity>
                  </View>

                  <View style={styles.kpiCard}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.kpiLbl}>Manager Review Queue</Text>
                      <Users size={15} color="#2878C7" />
                    </View>
                    <Text style={styles.kpiVal}>
                      {dashboard?.teamReviewQueue?.length ?? 0}
                    </Text>
                    <Text style={styles.kpiSub}>direct reports pending</Text>
                    {canReviews && (
                      <TouchableOpacity
                        style={styles.kpiLinkRow}
                        onPress={() => setActiveTab('team')}
                      >
                        <Text style={styles.kpiLinkText}>Review Team</Text>
                        <ArrowRight size={12} color="#2878C7" />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>

                {/* My Active Goals & OKRs */}
                <View style={styles.card}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.cardHeading}>My Active Goals &amp; OKRs</Text>
                    <TouchableOpacity onPress={() => setActiveTab('goals')}>
                      <Text style={styles.linkBlue}>View Full Tree →</Text>
                    </TouchableOpacity>
                  </View>
                  {!dashboard?.myGoals || dashboard.myGoals.length === 0 ? (
                    <Text style={styles.emptySectionText}>
                      No goals assigned yet. Create your first OKR or adopt a KPI from the library.
                    </Text>
                  ) : (
                    dashboard.myGoals.map((g: any) => (
                      <View key={g.id} style={styles.goalPreviewBox}>
                        <View style={styles.rowBetween}>
                          <View style={styles.goalBadge}>
                            <Text style={styles.goalBadgeText}>
                              {formatPerfLabel(GOAL_TYPE_LABELS, g.goal_type)}
                            </Text>
                          </View>
                          <Text style={styles.goalMetaSmall}>
                            {g.period_label} · {g.current_value}/{g.target_value} {g.metric_unit}
                          </Text>
                        </View>
                        <Text style={styles.goalPreviewTitle}>{g.title}</Text>
                        <GoalProgressBar
                          value={g.progress_pct}
                          label={`Status: ${formatPerfLabel(GOAL_STATUS_LABELS, g.status)}`}
                        />
                      </View>
                    ))
                  )}
                </View>

                {/* 1:1 Check-ins */}
                <View style={styles.card}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.cardHeading}>1:1 Check-ins</Text>
                    <TouchableOpacity onPress={() => setShowCheckinModal(true)}>
                      <Text style={styles.linkBlue}>+ New</Text>
                    </TouchableOpacity>
                  </View>
                  {!dashboard?.checkins || dashboard.checkins.length === 0 ? (
                    <Text style={styles.emptySectionText}>
                      No 1:1 check-ins scheduled yet.
                    </Text>
                  ) : (
                    dashboard.checkins.map((ci: any) => (
                      <View key={ci.id} style={styles.checkinRow}>
                        <View style={styles.flex1}>
                          <Text style={styles.checkinNames}>
                            {ci.employee_name} ↔ {ci.manager_name}
                          </Text>
                          <View style={styles.rowCenterGap4}>
                            <Clock size={11} color="#5B6573" />
                            <Text style={styles.checkinTime}>
                              {String(ci.scheduled_at).slice(0, 16).replace('T', ' ')}
                            </Text>
                          </View>
                          {Array.isArray(ci.employee_talking_points_json) &&
                            ci.employee_talking_points_json[0] && (
                              <Text style={styles.talkingPoint}>
                                "{ci.employee_talking_points_json[0]}"
                              </Text>
                            )}
                        </View>
                        {ci.status === 'SCHEDULED' ? (
                          <TouchableOpacity
                            style={styles.completeChip}
                            onPress={() => handleCompleteCheckin(ci)}
                          >
                            <Text style={styles.completeChipText}>Complete</Text>
                          </TouchableOpacity>
                        ) : (
                          <CheckCircle2 size={17} color="#059669" />
                        )}
                      </View>
                    ))
                  )}
                </View>

                {/* Recent Feedback */}
                <View style={styles.card}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.cardHeading}>Recent Feedback</Text>
                    <TouchableOpacity
                      onPress={() => {
                        setReviewsSubHub('feedback');
                        setActiveTab('reviews');
                      }}
                    >
                      <Text style={styles.linkBlue}>History →</Text>
                    </TouchableOpacity>
                  </View>
                  {dashboard?.withheldFeedbackCount > 0 && (
                    <View style={styles.withheldBox}>
                      <Text style={styles.withheldText}>
                        {dashboard.withheldFeedbackCount} peer response(s) are held until cycle
                        disclosure / minimum anonymity threshold is reached.
                      </Text>
                    </View>
                  )}
                  {!dashboard?.recentFeedback || dashboard.recentFeedback.length === 0 ? (
                    <Text style={styles.emptySectionText}>No disclosed feedback yet.</Text>
                  ) : (
                    dashboard.recentFeedback.map((fb: any) => (
                      <View key={fb.id} style={styles.fbPreviewCard}>
                        <View style={styles.rowBetween}>
                          <Text style={styles.checkinNames}>{fb.author_name}</Text>
                          <AnonymityBadgePill mode={fb.anonymity_mode} />
                        </View>
                        {fb.strengths ? <Text style={styles.fbBody}>{fb.strengths}</Text> : null}
                      </View>
                    ))
                  )}
                </View>
              </>
            )}
          </View>
        )}

        {activeTab === 'goals' && <GoalsAndKpiPanel meta={meta} onChanged={loadAll} />}
        {activeTab === 'reviews' && (
          <ReviewsAndFeedbackPanel
            meta={meta}
            initialSubHub={reviewsSubHub}
            initialReviewId={selectedSelfReviewId}
            onChanged={loadAll}
          />
        )}
        {activeTab === 'growth' && (
          <GrowthPanel
            meta={meta}
            initialSubHub={growthSubHub}
            initialUserId={growthUserId}
          />
        )}
        {activeTab === 'team' && canReviews && (
          <ManagerReviewPanel
            onOpenEmployeeGrowth={(subHub, uid) => {
              setGrowthSubHub(subHub);
              setGrowthUserId(uid);
              setActiveTab('growth');
            }}
            onChanged={loadAll}
          />
        )}
        {activeTab === 'cycles' && canAdmin && <CycleSetupPanel onChanged={loadAll} />}
        {activeTab === 'reports' && canReports && <PerformanceReportsPanel meta={meta} />}
      </ScrollView>

      {/* Schedule 1:1 Check-in Modal */}
      <Modal
        visible={showCheckinModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowCheckinModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalSheet, { paddingBottom: modalBottom }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Schedule 1:1 Performance Check-in</Text>
              <TouchableOpacity onPress={() => setShowCheckinModal(false)}>
                <X size={18} color="#5B6573" />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
              {(meta?.permissions?.isAdmin || (meta?.managedUserIds?.length || 0) > 0) && (
                <>
                  <Text style={styles.fldLbl}>Employee</Text>
                  <PerfOptionSelect
                    value={checkinForm.employee_id}
                    options={[
                      { value: '', label: 'Myself' },
                      ...(meta?.users || []).map((u) => ({ value: String(u.id), label: u.name })),
                    ]}
                    title="Select Employee"
                    searchable
                    onChange={(v) => setCheckinForm({ ...checkinForm, employee_id: v })}
                  />
                </>
              )}

              <Text style={styles.fldLbl}>Date &amp; Time *</Text>
              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <DateTimePickerField
                    mode="date"
                    value={checkinForm.scheduled_date}
                    onChange={(v) => setCheckinForm({ ...checkinForm, scheduled_date: v })}
                    placeholder="Date"
                  />
                </View>
                <View style={styles.flex1}>
                  <DateTimePickerField
                    mode="time"
                    value={checkinForm.scheduled_time}
                    onChange={(v) => setCheckinForm({ ...checkinForm, scheduled_time: v })}
                    placeholder="Time"
                  />
                </View>
              </View>

              <Text style={styles.fldLbl}>Talking Point / Agenda</Text>
              <TextInput
                style={[styles.textInput, styles.textArea]}
                multiline
                value={checkinForm.talking_point}
                onChangeText={(v) => setCheckinForm({ ...checkinForm, talking_point: v })}
                placeholder="Key blockers, OKR wins, or coaching topic..."
                placeholderTextColor="#94A3B8"
              />

              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => setShowCheckinModal(false)}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.navyBtn} onPress={handleCreateCheckin}>
                  <Text style={styles.whiteBtnText}>Save Check-in</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </ScreenWrapper>
  );
};

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  twoCol: { flexDirection: 'row', gap: 10 },
  rowGap10: { flexDirection: 'row', gap: 10, marginTop: 6 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowCenterGap4: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  rowCenterGap8: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerAddBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  subNavCard: {
    marginHorizontal: 14,
    marginTop: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 9,
  },
  subNavHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  screenIdBadge: {
    backgroundColor: '#17365D',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
  },
  screenIdText: { fontSize: 10.5, fontWeight: '800', color: '#FFFFFF', letterSpacing: 0.5 },
  subNavTitle: { fontSize: 11, fontWeight: '700', color: '#5B6573', letterSpacing: 0.6 },
  subNavRow: { gap: 6 },
  subNavPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
  },
  subNavPillActive: { backgroundColor: '#17365D' },
  subNavText: { fontSize: 11.5, fontWeight: '700', color: '#5B6573' },
  subNavTextActive: { color: '#FFFFFF' },
  mainScroll: { flex: 1, backgroundColor: '#F6F8FB' },
  scrollContent: { padding: 14 },
  tabBody: { gap: 12 },
  overviewHeader: { gap: 8 },
  pageH2: { fontSize: 18, fontWeight: '800', color: '#17212F' },
  overviewActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  skyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#2878C7',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 9,
  },
  navyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#17365D',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 9,
  },
  whiteBtnText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  cardHeading: { fontSize: 14, fontWeight: '800', color: '#17212F' },
  caughtUpBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  caughtUpText: { fontSize: 12, fontWeight: '600', color: '#065F46', flex: 1 },
  actionItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 11,
    borderRadius: 10,
    borderWidth: 1,
  },
  actionItemTitle: { fontSize: 12, fontWeight: '800' },
  actionItemSub: { fontSize: 11, opacity: 0.85, marginTop: 2 },
  actionCtaBtn: {
    backgroundColor: '#17365D',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  actionCtaText: { fontSize: 11, fontWeight: '700', color: '#FFFFFF' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpiCard: {
    width: '48.4%',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 13,
    gap: 4,
  },
  kpiLbl: { fontSize: 11.5, fontWeight: '700', color: '#5B6573', flex: 1 },
  kpiValRow: { flexDirection: 'row', alignItems: 'baseline', gap: 5, flexWrap: 'wrap' },
  kpiVal: { fontSize: 20, fontWeight: '800', color: '#17212F' },
  kpiSub: { fontSize: 11, color: '#5B6573' },
  miniStat: { fontSize: 11, fontWeight: '700' },
  cycleNameTxt: { fontSize: 13.5, fontWeight: '800', color: '#17212F', marginTop: 2 },
  kpiLinkRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  kpiLinkText: { fontSize: 11.5, fontWeight: '700', color: '#2878C7' },
  linkBlue: { fontSize: 12, fontWeight: '700', color: '#2878C7' },
  emptySectionText: { fontSize: 12, color: '#5B6573', textAlign: 'center', paddingVertical: 14 },
  goalPreviewBox: {
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 11,
    gap: 6,
  },
  goalBadge: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  goalBadgeText: { fontSize: 10, fontWeight: '800', color: '#17365D' },
  goalMetaSmall: { fontSize: 11, fontWeight: '600', color: '#5B6573' },
  goalPreviewTitle: { fontSize: 13.5, fontWeight: '700', color: '#17212F' },
  checkinRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  checkinNames: { fontSize: 12.5, fontWeight: '700', color: '#17212F' },
  checkinTime: { fontSize: 11, color: '#5B6573' },
  talkingPoint: { fontSize: 11, color: '#5B6573', fontStyle: 'italic', marginTop: 2 },
  completeChip: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  completeChipText: { fontSize: 10.5, fontWeight: '700', color: '#047857' },
  withheldBox: {
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: 9,
    padding: 9,
  },
  withheldText: { fontSize: 11, color: '#17365D', lineHeight: 16 },
  fbPreviewCard: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
    gap: 5,
  },
  fbBody: { fontSize: 12, color: '#17212F' },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  modalTitle: { fontSize: 15, fontWeight: '800', color: '#17212F', flex: 1 },
  modalBody: { padding: 16, gap: 8 },
  fldLbl: { fontSize: 12, fontWeight: '700', color: '#17212F', marginTop: 4 },
  textInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 13,
    color: '#17212F',
  },
  textArea: { minHeight: 74, textAlignVertical: 'top' },
  modalFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, paddingTop: 8 },
  cancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  cancelBtnText: { fontSize: 12, fontWeight: '700', color: '#5B6573' },
});
