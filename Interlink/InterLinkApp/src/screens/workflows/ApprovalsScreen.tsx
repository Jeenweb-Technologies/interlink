import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  Inbox,
  Plus,
  RefreshCw,
  Search,
  Square,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react-native';
import { useAuthStore } from '../../store/authStore';
import { usePermissionStore, isAdminOrSuperRole } from '../../store/permissionStore';
import { NoPermissionView } from '../../components/common/NoPermissionView';
import {
  approveWorkflowTask,
  getWorkflowInbox,
  getWorkflowMeta,
  listWorkflowDelegations,
  rejectWorkflowTask,
  requestChangesWorkflowTask,
  startWorkflowInstance,
  WorkflowDelegation,
  WorkflowInboxItem,
  WorkflowInboxKpis,
  WorkflowMeta,
} from '../../api/workflowApi';
import {
  formatSlaCountdown,
  formatShortDate,
  getSourceEntityMobileTarget,
  PROCESS_TYPE_META,
  ProcessBadge,
  renderNavTabIcon,
  WF_COLORS,
  WORKFLOW_NAV_TABS,
  WorkflowNavTabItem,
  WorkflowSelectField,
  WorkflowStatusBadge,
} from '../../components/workflows/WorkflowUiShared';
import { WorkflowRequestDetailModal } from '../../components/workflows/WorkflowRequestDetailModal';
import { WorkflowDelegationsPanel } from '../../components/workflows/WorkflowDelegationsPanel';
import {
  WorkflowReportsPanel,
  WorkflowTemplatesPanel,
} from '../../components/workflows/WorkflowAdminPanels';
import { WorkflowRuleBuilderPanel } from '../../components/workflows/WorkflowRuleBuilderPanel';
import type { RootStackParamList } from '../../navigation/types';

type NavProp = NativeStackNavigationProp<RootStackParamList>;
type ApprovalsRouteProp = RouteProp<RootStackParamList, 'ApprovalsScreen'>;

const INBOX_TABS = [
  { key: 'pending_my_action', label: 'Waiting on Me' },
  { key: 'delegated_to_me', label: 'Covering for Others' },
  { key: 'escalated', label: 'Overdue' },
  { key: 'my_requests', label: 'My Requests' },
  { key: 'all_pending', label: 'All Open', adminOnly: true },
];

const ADMIN_REQ_CATEGORIES = [
  { value: 'SHIFT_CHANGE', label: 'Shift / Schedule Change' },
  { value: 'DEVICE_EXCEPTION', label: 'Device / Attendance Exception' },
  { value: 'ALLOWANCE_OVERRIDE', label: 'Allowance Override' },
  { value: 'GENERAL_ADMIN', label: 'General Admin Request' },
];

export const ApprovalsScreen: React.FC = () => {
  const navigation = useNavigation<NavProp>();
  const route = useRoute<ApprovalsRouteProp>();
  const { user } = useAuthStore();
  const { isAdmin: isPermAdmin, hasPermission } = usePermissionStore();

  const isAdmin = Boolean(isPermAdmin || isAdminOrSuperRole(user?.role));
  const canReadWorkflows = hasPermission('workflows', 'read');

  const initialTabParam = route.params?.initialTab as
    | WorkflowNavTabItem['key']
    | undefined;
  const initialRequestId = route.params?.initialRequestId || null;

  const [activeNav, setActiveNav] = useState<WorkflowNavTabItem['key']>(
    initialTabParam || 'inbox'
  );
  const [meta, setMeta] = useState<WorkflowMeta>({
    allowedProcessTypes: [],
    users: [],
    departments: [],
    userTypes: [],
  });

  // Inbox state
  const [inboxTab, setInboxTab] = useState('pending_my_action');
  const [processFilter, setProcessFilter] = useState('');
  const [search, setSearch] = useState('');
  const [inboxError, setInboxError] = useState<string | null>(null);
  const [kpis, setKpis] = useState<WorkflowInboxKpis>({
    pending_my_action: 0,
    delegated_to_me: 0,
    escalated: 0,
    my_requests: 0,
  });
  const [items, setItems] = useState<WorkflowInboxItem[]>([]);
  const [activeBackups, setActiveBackups] = useState<WorkflowDelegation[]>([]);
  const [loadingInbox, setLoadingInbox] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Selection for bulk approve
  const [selectedTaskIds, setSelectedTaskIds] = useState<
    Array<{ instanceId: number; taskId: number }>
  >([]);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Modals
  const [detailInstanceId, setDetailInstanceId] = useState<number | null>(
    initialRequestId
  );
  const [previewItem, setPreviewItem] = useState<WorkflowInboxItem | null>(
    null
  );
  const [declineModal, setDeclineModal] = useState<{
    item: WorkflowInboxItem;
    mode: 'REJECT' | 'REQUEST_CHANGES';
    comment: string;
  } | null>(null);
  const [newReqVisible, setNewReqVisible] = useState(false);
  const [newReq, setNewReq] = useState({
    title: '',
    category: 'SHIFT_CHANGE',
    amount: '',
    description: '',
  });
  const [submittingNew, setSubmittingNew] = useState(false);

  // Cloned definition jump from Templates -> Rule Builder
  const [designerDefId, setDesignerDefId] = useState<number | null>(null);

  const loadMeta = useCallback(async () => {
    try {
      const [metaRes, delRes] = await Promise.all([
        getWorkflowMeta(),
        listWorkflowDelegations(),
      ]);
      const payload = metaRes.data || metaRes;
      if (payload) {
        setMeta({
          allowedProcessTypes: payload.allowedProcessTypes || [],
          permissions: payload.permissions,
          users: payload.users || [],
          departments: payload.departments || [],
          userTypes: payload.userTypes || [],
        });
      }
      const dels: WorkflowDelegation[] =
        delRes.delegations || delRes.data?.delegations || [];
      const now = Date.now();
      setActiveBackups(
        dels.filter(
          (d) =>
            new Date(d.start_at).getTime() <= now &&
            new Date(d.end_at).getTime() >= now
        )
      );
    } catch {
      // silent fallback
    }
  }, []);

  const loadInbox = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingInbox(true);
      setInboxError(null);
      try {
        const res = await getWorkflowInbox({
          tab: inboxTab,
          process_type: processFilter || undefined,
          search: search.trim() || undefined,
        });
        if (res.success === false) {
          setInboxError(res.message || 'Failed to load approvals.');
          setItems([]);
          return;
        }
        setKpis(
          res.kpis ||
            res.data?.kpis || {
              pending_my_action: 0,
              delegated_to_me: 0,
              escalated: 0,
              my_requests: 0,
            }
        );
        setItems(res.items || res.data?.items || []);
        setSelectedTaskIds([]);
      } catch (err: any) {
        setInboxError(err?.message || 'Failed to load approvals.');
      } finally {
        setLoadingInbox(false);
        setRefreshing(false);
      }
    },
    [inboxTab, processFilter, search]
  );

  useEffect(() => {
    if (!canReadWorkflows) return;
    loadMeta();
  }, [loadMeta, canReadWorkflows]);

  useEffect(() => {
    if (!canReadWorkflows) return;
    if (activeNav === 'inbox') {
      loadInbox();
    }
  }, [activeNav, loadInbox, canReadWorkflows]);

  const handleQuickApprove = async (item: WorkflowInboxItem) => {
    if (!item.task_id) return;
    try {
      const res = await approveWorkflowTask(item.id, item.task_id, {
        comment: 'Approved',
      });
      if (res.success === false) {
        Alert.alert('Approve Failed', res.message || 'Could not approve.');
      } else {
        setPreviewItem(null);
        await loadInbox(true);
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to approve request.');
    }
  };

  const handleConfirmDeclineOrReturn = async () => {
    if (!declineModal) return;
    const { item, mode, comment } = declineModal;
    if (!item.task_id) return;
    if (!comment.trim()) {
      Alert.alert('Reason Required', 'Please explain why you are returning or declining.');
      return;
    }
    try {
      const res =
        mode === 'REQUEST_CHANGES'
          ? await requestChangesWorkflowTask(item.id, item.task_id, {
              comment: comment.trim(),
            })
          : await rejectWorkflowTask(item.id, item.task_id, {
              comment: comment.trim(),
            });
      if (res.success === false) {
        Alert.alert('Failed', res.message || 'Action failed.');
      } else {
        setDeclineModal(null);
        setPreviewItem(null);
        await loadInbox(true);
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to submit decision.');
    }
  };

  const toggleSelectTask = (item: WorkflowInboxItem) => {
    if (!item.task_id) return;
    setSelectedTaskIds((prev) => {
      const exists = prev.some(
        (x) => x.instanceId === item.id && x.taskId === item.task_id
      );
      if (exists) {
        return prev.filter(
          (x) => !(x.instanceId === item.id && x.taskId === item.task_id)
        );
      }
      return [...prev, { instanceId: item.id, taskId: item.task_id! }];
    });
  };

  const handleBulkApprove = async () => {
    if (selectedTaskIds.length === 0) return;
    setBulkBusy(true);
    let ok = 0;
    let fail = 0;
    for (const entry of selectedTaskIds) {
      try {
        const res = await approveWorkflowTask(entry.instanceId, entry.taskId, {
          comment: 'Bulk approved',
        });
        if (res.success !== false) ok += 1;
        else fail += 1;
      } catch {
        fail += 1;
      }
    }
    setBulkBusy(false);
    Alert.alert(
      'Bulk Approve Complete',
      fail > 0 ? `${ok} approved, ${fail} failed.` : `${ok} request(s) approved.`
    );
    await loadInbox(true);
  };

  const handleCreateAdminRequest = async () => {
    if (!newReq.title.trim()) {
      Alert.alert('Title Required', 'Please enter a request title.');
      return;
    }
    setSubmittingNew(true);
    try {
      const payload: Record<string, any> = {
        subtype: newReq.category,
        reason: newReq.description.trim() || null,
      };
      const numericAmount =
        newReq.amount && !Number.isNaN(Number(newReq.amount))
          ? Number(newReq.amount)
          : undefined;
      const res = await startWorkflowInstance({
        process_type: 'ADMIN_REQUEST',
        title: newReq.title.trim(),
        ...(numericAmount !== undefined ? { amount: numericAmount } : {}),
        payload,
      });
      if (res.success === false) {
        Alert.alert('Error', res.message || 'Could not submit request.');
      } else {
        setNewReqVisible(false);
        setNewReq({
          title: '',
          category: 'SHIFT_CHANGE',
          amount: '',
          description: '',
        });
        Alert.alert('Submitted', 'Your administrative request has been sent for approval.');
        setInboxTab('my_requests');
        await loadInbox(true);
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to submit request.');
    } finally {
      setSubmittingNew(false);
    }
  };

  const visibleNavTabs = WORKFLOW_NAV_TABS.filter(
    (t) => !t.adminOnly || isAdmin
  );

  const isActionableTab = inboxTab !== 'my_requests';

  const visibleInboxTabs = INBOX_TABS.filter((t) => !t.adminOnly || isAdmin);

  const actingAsBackup = activeBackups.filter(
    (b) => user?.id && Number(b.delegatee_id) === Number(user.id)
  );

  if (!canReadWorkflows) {
    return (
      <NoPermissionView
        moduleName="Approvals & Workflows"
        headerTitle="Approvals"
        onBackPress={() => navigation.goBack()}
      />
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Navy Top Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.iconBtn}
        >
          <ArrowLeft size={20} color="#FFFFFF" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Approvals</Text>
          <Text style={styles.headerSub}>
            Central requests, decisions & routing rules
          </Text>
        </View>
        {activeNav === 'inbox' ? (
          <TouchableOpacity
            onPress={() => setNewReqVisible(true)}
            style={styles.newReqHeaderBtn}
          >
            <Plus size={14} color={WF_COLORS.navy} />
            <Text style={styles.newReqHeaderText}>New</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          onPress={() => {
            if (activeNav === 'inbox') loadInbox();
            else loadMeta();
          }}
          style={styles.iconBtn}
        >
          <RefreshCw size={17} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      {/* Main Module Navigation Strip */}
      <View style={styles.navStripWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.navStrip}
        >
          {visibleNavTabs.map((tab) => {
            const active = activeNav === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                onPress={() => setActiveNav(tab.key)}
                style={[styles.navPill, active && styles.navPillActive]}
              >
                {renderNavTabIcon(
                  tab.key,
                  active ? '#FFFFFF' : WF_COLORS.muted
                )}
                <Text
                  style={[
                    styles.navPillText,
                    active && { color: '#FFFFFF' },
                  ]}
                >
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Body Scroll */}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.bodyContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          activeNav === 'inbox' ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadInbox(true);
              }}
              tintColor={WF_COLORS.sky}
            />
          ) : undefined
        }
      >
        {activeNav === 'inbox' ? (
          <>
            {/* Active Out-of-Office Backup Banner */}
            {actingAsBackup.length > 0 ? (
              <View style={styles.backupBanner}>
                <UserCheck size={16} color="#1D4ED8" />
                <Text style={styles.backupBannerText}>
                  You are currently acting as Out-of-Office backup for{' '}
                  {actingAsBackup
                    .map((b) => b.delegator_name || `User #${b.delegator_id}`)
                    .join(', ')}
                  .
                </Text>
              </View>
            ) : null}

            {/* 4 Interactive KPI Cards */}
            <View style={styles.kpiGrid}>
              <TouchableOpacity
                onPress={() => setInboxTab('pending_my_action')}
                style={[
                  styles.kpiCard,
                  inboxTab === 'pending_my_action' && styles.kpiCardActive,
                ]}
              >
                <Text style={styles.kpiLabel}>WAITING ON ME</Text>
                <Text style={[styles.kpiVal, { color: WF_COLORS.sky }]}>
                  {kpis.pending_my_action}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setInboxTab('delegated_to_me')}
                style={[
                  styles.kpiCard,
                  inboxTab === 'delegated_to_me' && styles.kpiCardActive,
                ]}
              >
                <Text style={styles.kpiLabel}>COVERING FOR OTHERS</Text>
                <Text style={[styles.kpiVal, { color: '#4338CA' }]}>
                  {kpis.delegated_to_me}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setInboxTab('escalated')}
                style={[
                  styles.kpiCard,
                  inboxTab === 'escalated' && styles.kpiCardActive,
                ]}
              >
                <Text style={styles.kpiLabel}>OVERDUE</Text>
                <Text style={[styles.kpiVal, { color: '#C2410C' }]}>
                  {kpis.escalated}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setInboxTab('my_requests')}
                style={[
                  styles.kpiCard,
                  inboxTab === 'my_requests' && styles.kpiCardActive,
                ]}
              >
                <Text style={styles.kpiLabel}>MY REQUESTS</Text>
                <Text style={[styles.kpiVal, { color: '#047857' }]}>
                  {kpis.my_requests}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Inbox Queue Tabs */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6 }}
            >
              {visibleInboxTabs.map((t) => {
                const active = inboxTab === t.key;
                return (
                  <TouchableOpacity
                    key={t.key}
                    onPress={() => setInboxTab(t.key)}
                    style={[
                      styles.queueTab,
                      active && styles.queueTabActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.queueTabText,
                        active && { color: WF_COLORS.navy },
                      ]}
                    >
                      {t.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* Search & Process Category Chips */}
            <View style={styles.searchWrap}>
              <Search size={15} color="#94A3B8" />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search requests by code, title, or person..."
                placeholderTextColor="#94A3B8"
                style={styles.searchInput}
              />
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6 }}
            >
              {[
                { key: '', label: 'All Types' },
                ...Object.values(PROCESS_TYPE_META).map((m) => ({
                  key: m.key,
                  label: m.shortLabel,
                })),
              ].map((cat) => {
                const active = processFilter === cat.key;
                return (
                  <TouchableOpacity
                    key={cat.key || 'all'}
                    onPress={() => setProcessFilter(cat.key)}
                    style={[
                      styles.catChip,
                      active && styles.catChipActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.catChipText,
                        active && { color: '#FFFFFF' },
                      ]}
                    >
                      {cat.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* Bulk Approve Bar */}
            {selectedTaskIds.length > 0 ? (
              <View style={styles.bulkBar}>
                <Text style={styles.bulkBarText}>
                  {selectedTaskIds.length} request(s) selected
                </Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity
                    onPress={() => setSelectedTaskIds([])}
                    style={styles.bulkClearBtn}
                  >
                    <Text style={styles.bulkClearText}>Clear</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    disabled={bulkBusy}
                    onPress={handleBulkApprove}
                    style={styles.bulkApproveBtn}
                  >
                    <Check size={14} color="#FFFFFF" />
                    <Text style={styles.bulkApproveText}>
                      {bulkBusy ? 'Approving...' : 'Approve All'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : null}

            {/* Request Cards List */}
            {loadingInbox ? (
              <View style={styles.loaderBox}>
                <ActivityIndicator size="large" color={WF_COLORS.sky} />
                <Text style={styles.loaderText}>Loading approval queue...</Text>
              </View>
            ) : inboxError ? (
              <View style={styles.emptyCard}>
                <AlertTriangle size={32} color="#E11D48" />
                <Text style={styles.emptyTitle}>Could Not Load Approvals</Text>
                <Text style={styles.emptySub}>{inboxError}</Text>
                <TouchableOpacity
                  onPress={() => loadInbox()}
                  style={[styles.quickApproveBtn, { marginTop: 6, backgroundColor: WF_COLORS.navy, paddingHorizontal: 16, paddingVertical: 9 }]}
                >
                  <RefreshCw size={13} color="#FFFFFF" />
                  <Text style={styles.quickApproveText}>Retry</Text>
                </TouchableOpacity>
              </View>
            ) : items.length === 0 ? (
              <View style={styles.emptyCard}>
                <Inbox size={32} color="#94A3B8" />
                <Text style={styles.emptyTitle}>Nothing Here Right Now</Text>
                <Text style={styles.emptySub}>
                  {inboxTab === 'pending_my_action'
                    ? 'All caught up! No pending requests require your action.'
                    : 'No requests found matching the current filter.'}
                </Text>
                {inboxTab === 'pending_my_action' &&
                (kpis.my_requests > 0 || isAdmin) ? (
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                    {kpis.my_requests > 0 ? (
                      <TouchableOpacity
                        onPress={() => setInboxTab('my_requests')}
                        style={[styles.sourceChipBtn, { backgroundColor: '#EFF6FF', paddingHorizontal: 12, paddingVertical: 8 }]}
                      >
                        <Text style={styles.sourceChipText}>
                          View My Requests ({kpis.my_requests})
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                    {isAdmin ? (
                      <TouchableOpacity
                        onPress={() => setInboxTab('all_pending')}
                        style={[styles.sourceChipBtn, { paddingHorizontal: 12, paddingVertical: 8 }]}
                      >
                        <Text style={styles.sourceChipText}>View All Open</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                {items.map((item) => {
                  const canAct =
                    isActionableTab &&
                    Boolean(item.task_id) &&
                    Number(item.requester_id) !== Number(user?.id);
                  const checked = selectedTaskIds.some(
                    (x) =>
                      x.instanceId === item.id && x.taskId === item.task_id
                  );
                  const sla = formatSlaCountdown(
                    item.step_sla_due_at || item.sla_due_at
                  );
                  const sourceTarget = getSourceEntityMobileTarget(
                    item.source_entity_type
                  );
                  const itemCode = item.instance_code || item.request_code || `#${item.id}`;
                  const itemTitle = item.request_title || item.title || '';
                  const itemStep = item.active_step_name || item.current_step_name;
                  const itemAmount = item.request_amount ?? item.amount;
                  const itemQty = item.request_quantity ?? item.hours;

                  return (
                    <View key={`${item.id}_${item.task_id || 0}`} style={styles.itemCard}>
                      <View style={styles.itemTopRow}>
                        {canAct ? (
                          <TouchableOpacity
                            onPress={() => toggleSelectTask(item)}
                            style={{ paddingRight: 4 }}
                          >
                            {checked ? (
                              <CheckSquare size={18} color={WF_COLORS.sky} />
                            ) : (
                              <Square size={18} color="#94A3B8" />
                            )}
                          </TouchableOpacity>
                        ) : null}

                        <Text style={styles.codePill}>{itemCode}</Text>
                        <WorkflowStatusBadge status={item.status} />
                        <ProcessBadge type={item.process_type} compact />
                      </View>

                      <TouchableOpacity
                        onPress={() => setDetailInstanceId(item.id)}
                        activeOpacity={0.7}
                      >
                        <Text style={styles.itemTitle}>{itemTitle}</Text>
                      </TouchableOpacity>

                      <View style={styles.itemMetaWrap}>
                        <Text style={styles.itemMetaText}>
                          By {item.requester_name || '—'}
                          {item.department_name
                            ? ` • ${item.department_name}`
                            : ''}
                        </Text>
                        {itemStep ? (
                          <Text style={styles.itemStepText}>
                            Stage: {itemStep}
                          </Text>
                        ) : null}
                      </View>

                      <View style={styles.itemChipsRow}>
                        {itemAmount != null ? (
                          <View style={styles.metricTag}>
                            <Text style={styles.metricTagText}>
                              {item.currency || 'INR'}{' '}
                              {Number(itemAmount).toLocaleString()}
                            </Text>
                          </View>
                        ) : null}
                        {itemQty != null ? (
                          <View style={styles.metricTag}>
                            <Text style={styles.metricTagText}>
                              {itemQty} {item.currency || 'hrs'}
                            </Text>
                          </View>
                        ) : null}
                        {item.delegated_from_name ? (
                          <View style={styles.backupTag}>
                            <Text style={styles.backupTagText}>
                              Backup for {item.delegated_from_name}
                            </Text>
                          </View>
                        ) : null}
                        {sla ? (
                          <View
                            style={[
                              styles.slaTag,
                              sla.overdue && { backgroundColor: '#FFF1F2' },
                            ]}
                          >
                            <Clock
                              size={11}
                              color={sla.overdue ? '#BE123C' : '#0369A1'}
                            />
                            <Text
                              style={[
                                styles.slaTagText,
                                sla.overdue && { color: '#BE123C' },
                              ]}
                            >
                              {sla.text}
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      <View style={styles.itemFooterRow}>
                        {canAct ? (
                          <View style={styles.quickActionRow}>
                            <TouchableOpacity
                              onPress={() => handleQuickApprove(item)}
                              style={styles.quickApproveBtn}
                            >
                              <CheckCircle2 size={13} color="#FFFFFF" />
                              <Text style={styles.quickApproveText}>
                                Approve
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() =>
                                setDeclineModal({
                                  item,
                                  mode: 'REJECT',
                                  comment: '',
                                })
                              }
                              style={styles.quickDeclineBtn}
                            >
                              <XCircle size={13} color="#BE123C" />
                              <Text style={styles.quickDeclineText}>
                                Decline / Return
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => setPreviewItem(item)}
                              style={styles.iconGhostBtn}
                            >
                              <Eye size={14} color={WF_COLORS.navy} />
                            </TouchableOpacity>
                          </View>
                        ) : (
                          <View style={styles.quickActionRow}>
                            {sourceTarget ? (
                              <TouchableOpacity
                                onPress={() =>
                                  navigation.navigate(sourceTarget.screen as any)
                                }
                                style={styles.sourceChipBtn}
                              >
                                <ExternalLink size={12} color={WF_COLORS.navy} />
                                <Text style={styles.sourceChipText}>
                                  {sourceTarget.label}
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        )}

                        <TouchableOpacity
                          onPress={() => setDetailInstanceId(item.id)}
                          style={styles.detailsBtn}
                        >
                          <Text style={styles.detailsBtnText}>Details</Text>
                          <ChevronRight size={14} color={WF_COLORS.sky} />
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </>
        ) : null}

        {activeNav === 'delegations' ? (
          <WorkflowDelegationsPanel
            isAdmin={isAdmin}
            users={meta.users}
            userTypes={meta.userTypes}
            currentUserId={user?.id ? Number(user.id) : undefined}
          />
        ) : null}

        {activeNav === 'templates' && isAdmin ? (
          <WorkflowTemplatesPanel
            onClonedToDesigner={(defId) => {
              setDesignerDefId(defId);
              setActiveNav('designer');
            }}
          />
        ) : null}

        {activeNav === 'designer' && isAdmin ? (
          <WorkflowRuleBuilderPanel
            users={meta.users}
            departments={meta.departments}
            userTypes={meta.userTypes}
            initialDefinitionId={designerDefId}
            onConsumeInitialId={() => setDesignerDefId(null)}
          />
        ) : null}

        {activeNav === 'reports' && isAdmin ? (
          <WorkflowReportsPanel
            onOpenDetail={(id) => setDetailInstanceId(id)}
          />
        ) : null}
      </ScrollView>

      {/* Request Detail Modal */}
      <WorkflowRequestDetailModal
        visible={detailInstanceId !== null}
        instanceId={detailInstanceId}
        users={meta.users}
        onClose={() => setDetailInstanceId(null)}
        onUpdated={() => {
          if (activeNav === 'inbox') loadInbox(true);
        }}
        onNavigateSource={(screen) => navigation.navigate(screen as any)}
      />

      {/* Quick Preview Modal */}
      <Modal
        visible={previewItem !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewItem(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Quick Request Preview</Text>
              <TouchableOpacity
                onPress={() => setPreviewItem(null)}
                style={styles.closeIconBtn}
              >
                <X size={18} color={WF_COLORS.muted} />
              </TouchableOpacity>
            </View>
            {previewItem ? (
              <View style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                  <Text style={styles.codePill}>
                    {previewItem.instance_code || previewItem.request_code}
                  </Text>
                  <ProcessBadge type={previewItem.process_type} />
                  <WorkflowStatusBadge status={previewItem.status} />
                </View>
                <Text style={styles.previewTitle}>
                  {previewItem.request_title || previewItem.title}
                </Text>
                <Text style={styles.previewMeta}>
                  Requester: {previewItem.requester_name || '—'} •{' '}
                  {previewItem.department_name || 'General'}
                </Text>
                <Text style={styles.previewMeta}>
                  Submitted:{' '}
                  {formatShortDate(
                    previewItem.started_at ||
                      previewItem.submitted_at ||
                      previewItem.created_at
                  )}
                </Text>
                {(previewItem.request_amount ?? previewItem.amount) != null ? (
                  <Text style={styles.previewHighlight}>
                    Amount: {previewItem.currency || 'INR'}{' '}
                    {Number(
                      previewItem.request_amount ?? previewItem.amount
                    ).toLocaleString()}
                  </Text>
                ) : null}
                {(previewItem.request_quantity ?? previewItem.hours) != null ? (
                  <Text style={styles.previewHighlight}>
                    Hours / Qty:{' '}
                    {previewItem.request_quantity ?? previewItem.hours}{' '}
                    {previewItem.currency || 'hrs'}
                  </Text>
                ) : null}

                <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                  {isActionableTab &&
                  Boolean(previewItem.task_id) &&
                  Number(previewItem.requester_id) !== Number(user?.id) ? (
                    <TouchableOpacity
                      onPress={() => handleQuickApprove(previewItem)}
                      style={[styles.quickApproveBtn, { flex: 1, paddingVertical: 11 }]}
                    >
                      <CheckCircle2 size={14} color="#FFFFFF" />
                      <Text style={styles.quickApproveText}>Approve Now</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    onPress={() => {
                      const target = previewItem;
                      setPreviewItem(null);
                      setDetailInstanceId(target.id);
                    }}
                    style={[styles.sourceChipBtn, { flex: 1, justifyContent: 'center', paddingVertical: 11 }]}
                  >
                    <Text style={styles.sourceChipText}>Full Timeline</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Decline / Return Modal */}
      <Modal
        visible={declineModal !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setDeclineModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Decline or Return Request</Text>
              <TouchableOpacity
                onPress={() => setDeclineModal(null)}
                style={styles.closeIconBtn}
              >
                <X size={18} color={WF_COLORS.muted} />
              </TouchableOpacity>
            </View>
            {declineModal ? (
              <View style={{ gap: 10 }}>
                <Text style={styles.previewMeta}>
                  {declineModal.item.instance_code ||
                    declineModal.item.request_code}{' '}
                  — {declineModal.item.request_title || declineModal.item.title}
                </Text>

                <View style={styles.modeSegment}>
                  <TouchableOpacity
                    onPress={() =>
                      setDeclineModal((prev) =>
                        prev ? { ...prev, mode: 'REQUEST_CHANGES' } : null
                      )
                    }
                    style={[
                      styles.modeOpt,
                      declineModal.mode === 'REQUEST_CHANGES' &&
                        styles.modeOptWarn,
                    ]}
                  >
                    <Text
                      style={[
                        styles.modeOptText,
                        declineModal.mode === 'REQUEST_CHANGES' && {
                          color: '#B45309',
                        },
                      ]}
                    >
                      Return for Edit
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() =>
                      setDeclineModal((prev) =>
                        prev ? { ...prev, mode: 'REJECT' } : null
                      )
                    }
                    style={[
                      styles.modeOpt,
                      declineModal.mode === 'REJECT' && styles.modeOptDanger,
                    ]}
                  >
                    <Text
                      style={[
                        styles.modeOptText,
                        declineModal.mode === 'REJECT' && { color: '#BE123C' },
                      ]}
                    >
                      Decline Permanently
                    </Text>
                  </TouchableOpacity>
                </View>

                <TextInput
                  value={declineModal.comment}
                  onChangeText={(txt) =>
                    setDeclineModal((prev) =>
                      prev ? { ...prev, comment: txt } : null
                    )
                  }
                  placeholder="Enter reason or requested changes (required)..."
                  placeholderTextColor="#94A3B8"
                  multiline
                  numberOfLines={3}
                  style={styles.textArea}
                />

                <TouchableOpacity
                  onPress={handleConfirmDeclineOrReturn}
                  style={[
                    styles.submitModalBtn,
                    {
                      backgroundColor:
                        declineModal.mode === 'REQUEST_CHANGES'
                          ? '#D97706'
                          : '#E11D48',
                    },
                  ]}
                >
                  <Text style={styles.submitModalText}>
                    {declineModal.mode === 'REQUEST_CHANGES'
                      ? 'Return Request for Edit'
                      : 'Decline Request'}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* New Administrative Request Modal */}
      <Modal
        visible={newReqVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setNewReqVisible(false)}
      >
        <SafeAreaView style={styles.sheetContainer} edges={['top', 'bottom']}>
          <View style={styles.sheetHeader}>
            <Text style={styles.modalTitle}>New Administrative Request</Text>
            <TouchableOpacity
              onPress={() => setNewReqVisible(false)}
              style={styles.closeIconBtn}
            >
              <X size={18} color={WF_COLORS.muted} />
            </TouchableOpacity>
          </View>
          <ScrollView
            contentContainerStyle={{ padding: 16 }}
            keyboardShouldPersistTaps="handled"
          >
            <WorkflowSelectField
              label="Request Category *"
              value={newReq.category}
              options={ADMIN_REQ_CATEGORIES}
              searchable={false}
              onChange={(v) => setNewReq((p) => ({ ...p, category: v }))}
            />

            <Text style={styles.fieldLabel}>Request Title *</Text>
            <TextInput
              value={newReq.title}
              onChangeText={(v) => setNewReq((p) => ({ ...p, title: v }))}
              placeholder="e.g., Shift change for Friday client deployment"
              placeholderTextColor="#94A3B8"
              style={styles.input}
            />

            <Text style={styles.fieldLabel}>Amount (Optional)</Text>
            <TextInput
              value={newReq.amount}
              onChangeText={(v) => setNewReq((p) => ({ ...p, amount: v }))}
              keyboardType="numeric"
              placeholder="e.g., 1500"
              placeholderTextColor="#94A3B8"
              style={styles.input}
            />

            <Text style={styles.fieldLabel}>Details & Justification</Text>
            <TextInput
              value={newReq.description}
              onChangeText={(v) => setNewReq((p) => ({ ...p, description: v }))}
              placeholder="Provide any context for your approver..."
              placeholderTextColor="#94A3B8"
              multiline
              numberOfLines={4}
              style={[styles.input, { minHeight: 90, textAlignVertical: 'top' }]}
            />

            <TouchableOpacity
              disabled={submittingNew}
              onPress={handleCreateAdminRequest}
              style={styles.submitModalBtn}
            >
              <Text style={styles.submitModalText}>
                {submittingNew ? 'Submitting...' : 'Submit for Approval'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: WF_COLORS.bg,
  },
  header: {
    backgroundColor: WF_COLORS.navy,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  iconBtn: {
    padding: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
  },
  headerSub: {
    color: '#CBD5E1',
    fontSize: 11,
  },
  newReqHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  newReqHeaderText: {
    color: WF_COLORS.navy,
    fontSize: 12,
    fontWeight: '800',
  },
  navStripWrap: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: WF_COLORS.border,
  },
  navStrip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  navPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#F1F5F9',
  },
  navPillActive: {
    backgroundColor: WF_COLORS.navy,
  },
  navPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: WF_COLORS.muted,
  },
  bodyContent: {
    padding: 14,
    paddingBottom: 36,
    gap: 12,
  },
  backupBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 12,
    padding: 11,
  },
  backupBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#1E3A8A',
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  kpiCard: {
    width: '48.7%',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    padding: 12,
  },
  kpiCardActive: {
    borderColor: WF_COLORS.sky,
    backgroundColor: '#F8FBFF',
  },
  kpiLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: WF_COLORS.muted,
    marginBottom: 4,
  },
  kpiVal: {
    fontSize: 22,
    fontWeight: '800',
    color: WF_COLORS.text,
  },
  queueTab: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#E2E8F0',
  },
  queueTabActive: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: WF_COLORS.sky,
  },
  queueTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: WF_COLORS.muted,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: WF_COLORS.text,
    paddingVertical: 10,
  },
  catChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: WF_COLORS.border,
  },
  catChipActive: {
    backgroundColor: WF_COLORS.sky,
    borderColor: WF_COLORS.sky,
  },
  catChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: WF_COLORS.muted,
  },
  bulkBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: WF_COLORS.navy,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  bulkBarText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  bulkClearBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  bulkClearText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  bulkApproveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#059669',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
  },
  bulkApproveText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  loaderBox: {
    paddingVertical: 40,
    alignItems: 'center',
    gap: 8,
  },
  loaderText: {
    fontSize: 12,
    color: WF_COLORS.muted,
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    padding: 32,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: WF_COLORS.text,
  },
  emptySub: {
    fontSize: 12,
    color: WF_COLORS.muted,
    textAlign: 'center',
  },
  itemCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    padding: 13,
    gap: 8,
  },
  itemTopRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  codePill: {
    fontSize: 11,
    fontWeight: '800',
    color: WF_COLORS.navy,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: WF_COLORS.text,
  },
  itemMetaWrap: {
    gap: 2,
  },
  itemMetaText: {
    fontSize: 12,
    color: WF_COLORS.muted,
    fontWeight: '600',
  },
  itemStepText: {
    fontSize: 11,
    color: WF_COLORS.navy,
    fontWeight: '700',
  },
  itemChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  metricTag: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
  },
  metricTagText: {
    fontSize: 11,
    fontWeight: '800',
    color: WF_COLORS.navy,
  },
  backupTag: {
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
  },
  backupTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4338CA',
  },
  slaTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
  },
  slaTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0369A1',
  },
  itemFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 8,
  },
  quickActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  quickApproveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#059669',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
  },
  quickApproveText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  quickDeclineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 9,
  },
  quickDeclineText: {
    color: '#BE123C',
    fontSize: 11,
    fontWeight: '700',
  },
  iconGhostBtn: {
    padding: 7,
    borderRadius: 9,
    backgroundColor: '#F1F5F9',
  },
  sourceChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
  },
  sourceChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: WF_COLORS.navy,
  },
  detailsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 4,
  },
  detailsBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: WF_COLORS.sky,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: WF_COLORS.border,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: WF_COLORS.text,
  },
  closeIconBtn: {
    padding: 6,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  previewTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: WF_COLORS.text,
  },
  previewMeta: {
    fontSize: 12,
    color: WF_COLORS.muted,
  },
  previewHighlight: {
    fontSize: 13,
    fontWeight: '800',
    color: WF_COLORS.navy,
  },
  modeSegment: {
    flexDirection: 'row',
    gap: 8,
  },
  modeOpt: {
    flex: 1,
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
  },
  modeOptWarn: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  modeOptDanger: {
    backgroundColor: '#FFF1F2',
    borderColor: '#FECDD3',
  },
  modeOptText: {
    fontSize: 12,
    fontWeight: '700',
    color: WF_COLORS.muted,
  },
  textArea: {
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    borderRadius: 12,
    padding: 10,
    fontSize: 13,
    color: WF_COLORS.text,
    minHeight: 80,
    textAlignVertical: 'top',
    backgroundColor: '#F8FAFC',
  },
  submitModalBtn: {
    backgroundColor: WF_COLORS.sky,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 6,
  },
  submitModalText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  sheetContainer: {
    flex: 1,
    backgroundColor: WF_COLORS.bg,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: WF_COLORS.border,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: WF_COLORS.text,
    marginBottom: 5,
  },
  input: {
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: WF_COLORS.text,
    backgroundColor: '#FFFFFF',
    marginBottom: 12,
  },
});
