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
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import {
  Clock,
  Calendar,
  CheckCircle,
  XCircle,
  Send,
  Plus,
  Trash2,
  ChevronLeft,
  ChevronRight,
  X,
  FileCheck,
  CheckCircle2,
  Edit2,
  Briefcase,
  Lock,
  PieChart,
  AlertCircle,
  RefreshCw,
} from 'lucide-react-native';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { AppHeader } from '../../components/common/AppHeader';
import { DateTimePickerField } from '../../components/common/DateTimePickerField';
import {
  getCurrentTimesheet,
  saveTimeEntry,
  deleteTimeEntry,
  submitTimesheet,
  getTimesheetApprovalsQueue,
  approveTimesheet,
  rejectTimesheet,
  getTimesheetReports,
  CurrentTimesheetResponse,
  TimesheetApprovalQueueItem,
  TimesheetReportResponse,
  TimeEntryItem,
} from '../../api/timesheetApi';
import { fetchProjects, ProjectItem } from '../../api/projectApi';
import { fetchTasks, TaskItem } from '../../api/taskApi';
import { theme } from '../../constants/theme';
import { useAuthStore } from '../../store/authStore';
import { usePermissionStore } from '../../store/permissionStore';
import { NoPermissionView } from '../../components/common/NoPermissionView';

// Matches MySQL time_entries.category ENUM and web TimesheetsPage.jsx options
const CATEGORY_OPTIONS = [
  { value: 'DEVELOPMENT', label: 'Development' },
  { value: 'DESIGN', label: 'Design / UI' },
  { value: 'MEETING', label: 'Client / Team Meeting' },
  { value: 'QA', label: 'QA & Testing' },
  { value: 'SUPPORT', label: 'Support & Bug Fixing' },
  { value: 'DOCUMENTATION', label: 'Documentation' },
  { value: 'OTHER', label: 'Other' },
] as const;

const QUEUE_FILTER_OPTIONS = [
  { value: 'SUBMITTED', label: 'Pending' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'ALL', label: 'All' },
] as const;

// ── Local Date Helpers (TimeZone Safe, matching frontend TimesheetsPage.jsx) ──
const getTodayDateStr = (): string => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const formatDateStr = (dateInput?: string | Date | null): string => {
  if (!dateInput) return '';
  if (typeof dateInput === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateInput)) return dateInput;
    if (dateInput.includes('T')) {
      const d = new Date(dateInput);
      if (!isNaN(d.getTime())) {
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      }
    }
    return dateInput.slice(0, 10);
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dateInput.getFullYear()}-${pad(dateInput.getMonth() + 1)}-${pad(dateInput.getDate())}`;
};

const formatDisplayDate = (
  dateStr?: string | null,
  options: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }
): string => {
  const ymd = formatDateStr(dateStr);
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return dateStr || '';
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString([], options);
};

const formatCategoryLabel = (cat?: string): string => {
  const match = CATEGORY_OPTIONS.find((c) => c.value === cat);
  return match ? match.label : cat || 'Development';
};

export const TimesheetsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { user } = useAuthStore();
  const { hasPermission, isAdmin: isPermAdmin } = usePermissionStore();
  const isAdmin = user?.role === 'admin' || user?.role === 'super admin' || isPermAdmin;
  const canRead = hasPermission('timesheets', 'read');

  const [activeTab, setActiveTab] = useState<'weekly' | 'approvals' | 'reports'>('weekly');
  const [refreshing, setRefreshing] = useState(false);

  // Weekly Timesheet State
  const [currentWeekDate, setCurrentWeekDate] = useState<string>(getTodayDateStr);
  const [timesheetData, setTimesheetData] = useState<CurrentTimesheetResponse | null>(null);
  const [loadingTimesheet, setLoadingTimesheet] = useState(true);
  const [timesheetError, setTimesheetError] = useState<string | null>(null);
  const [submittingTimesheet, setSubmittingTimesheet] = useState(false);
  const [selectedDayFilter, setSelectedDayFilter] = useState<string | null>(null);

  // Projects & Tasks
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);

  // Log / Edit Time Modal State
  const [isEntryModalOpen, setIsEntryModalOpen] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState<number | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<number | undefined>(undefined);
  const [selectedTaskId, setSelectedTaskId] = useState<number | undefined>(undefined);
  const [workDate, setWorkDate] = useState<string>(getTodayDateStr);
  const [durationHours, setDurationHours] = useState('1');
  const [durationMinutes, setDurationMinutes] = useState('0');
  const [description, setDescription] = useState('');
  const [isBillable, setIsBillable] = useState(true);
  const [category, setCategory] = useState<string>('DEVELOPMENT');
  const [savingEntry, setSavingEntry] = useState(false);

  // Approvals Queue State
  const [queue, setQueue] = useState<TimesheetApprovalQueueItem[]>([]);
  const [loadingQueue, setLoadingQueue] = useState(false);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [queueStatusFilter, setQueueStatusFilter] = useState<'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'ALL'>('SUBMITTED');
  const [rejectModalItem, setRejectModalItem] = useState<TimesheetApprovalQueueItem | null>(null);
  const [rejectionComments, setRejectionComments] = useState('');
  const [actionInProgress, setActionInProgress] = useState(false);

  // Reports State
  const [reportStartDate, setReportStartDate] = useState('');
  const [reportEndDate, setReportEndDate] = useState('');
  const [reportProjectId, setReportProjectId] = useState<string>('');
  const [reportData, setReportData] = useState<TimesheetReportResponse | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  // Safe bottom padding for modals to prevent hiding behind Android gesture pill or bottom bar
  const modalBottomPadding = Math.max(insets.bottom, Platform.OS === 'android' ? 28 : 20) + 12;

  // 1. Fetch Current Week Timesheet
  const fetchTimesheet = useCallback(async (dateStr: string) => {
    try {
      setLoadingTimesheet(true);
      setTimesheetError(null);
      const res = await getCurrentTimesheet({ date: dateStr });
      if (res.success) {
        // Backend returns { success: true, data: { timesheet, entries, approvals } }
        // apiRequest already returns parsed body directly (no axios .data wrapper)
        const rawData = res.data as any;
        const normalized: CurrentTimesheetResponse | null =
          rawData?.timesheet
            ? rawData
            : rawData?.data?.timesheet
              ? rawData.data
              : (res as any)?.timesheet
                ? (res as any)
                : null;
        setTimesheetData(normalized);
        if (!normalized) {
          setTimesheetError('Unexpected timesheet response format.');
        }
      } else {
        setTimesheetError(res.message || 'Failed to load weekly timesheet.');
      }
    } catch (err: any) {
      setTimesheetError(err?.message || 'Failed to load weekly timesheet.');
    } finally {
      setLoadingTimesheet(false);
    }
  }, []);

  // 2. Fetch Projects and Tasks
  const loadProjectsAndTasks = useCallback(async () => {
    try {
      const [projRes, taskRes] = await Promise.all([
        fetchProjects().catch(() => null),
        fetchTasks().catch(() => null),
      ]);
      if (projRes?.success && projRes.data) {
        const pRaw = projRes.data as any;
        const pList = Array.isArray(pRaw) ? pRaw : pRaw?.projects || pRaw?.data || [];
        const normalizedProjects = Array.isArray(pList) ? pList : [];
        setProjects(normalizedProjects);
        if (normalizedProjects.length === 1) {
          setSelectedProjectId((prev) => prev ?? normalizedProjects[0].id);
        }
      }
      if (taskRes?.success && taskRes.data) {
        const tRaw = taskRes.data as any;
        const tList = Array.isArray(tRaw) ? tRaw : tRaw?.tasks || tRaw?.data || [];
        setTasks(Array.isArray(tList) ? tList : []);
      }
    } catch {
      // Ignore secondary lookup error
    }
  }, []);

  // 3. Fetch Approvals Queue
  const fetchQueue = useCallback(async (statusFilter: string) => {
    try {
      setLoadingQueue(true);
      setQueueError(null);
      const res = await getTimesheetApprovalsQueue({ status: statusFilter });
      if (res.success) {
        const qList = (res as any).queue || (res.data as any)?.queue || [];
        setQueue(Array.isArray(qList) ? qList : []);
      } else {
        setQueueError(res.message || 'Failed to load approvals queue.');
      }
    } catch (err: any) {
      setQueueError(err?.message || 'Failed to load approvals queue.');
    } finally {
      setLoadingQueue(false);
    }
  }, []);

  // 4. Fetch Timesheet Reports
  const fetchReports = useCallback(
    async (overrides?: { startDate?: string; endDate?: string; projectId?: string }) => {
      const startDate = overrides?.startDate !== undefined ? overrides.startDate : reportStartDate;
      const endDate = overrides?.endDate !== undefined ? overrides.endDate : reportEndDate;
      const projectId = overrides?.projectId !== undefined ? overrides.projectId : reportProjectId;
      try {
        setLoadingReport(true);
        setReportError(null);
        const res = await getTimesheetReports({
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          projectId: projectId || undefined,
        });
        if (res.success) {
          const rep = (res as any).report || (res.data as any)?.report || null;
          setReportData(rep);
        } else {
          setReportError(res.message || 'Failed to generate timesheet report.');
        }
      } catch (err: any) {
        setReportError(err?.message || 'Failed to generate timesheet report.');
      } finally {
        setLoadingReport(false);
      }
    },
    [reportStartDate, reportEndDate, reportProjectId]
  );

  useEffect(() => {
    if (!canRead) return;
    fetchTimesheet(currentWeekDate);
    loadProjectsAndTasks();
  }, [canRead, currentWeekDate, fetchTimesheet, loadProjectsAndTasks]);

  useEffect(() => {
    if (!canRead) return;
    if (activeTab === 'approvals' && isAdmin) {
      fetchQueue(queueStatusFilter);
    }
    if (activeTab === 'reports') {
      fetchReports();
    }
  }, [canRead, activeTab, isAdmin, queueStatusFilter, fetchQueue, fetchReports]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      if (activeTab === 'weekly') {
        await Promise.all([fetchTimesheet(currentWeekDate), loadProjectsAndTasks()]);
      } else if (activeTab === 'approvals' && isAdmin) {
        await fetchQueue(queueStatusFilter);
      } else if (activeTab === 'reports') {
        await fetchReports();
      }
    } finally {
      setRefreshing(false);
    }
  };

  // Week Shift (Timezone Safe)
  const shiftWeek = (deltaWeeks: number) => {
    const ymd = formatDateStr(currentWeekDate) || getTodayDateStr();
    const [y, m, d] = ymd.split('-').map(Number);
    const next = new Date(y, m - 1, d + deltaWeeks * 7);
    const pad = (n: number) => String(n).padStart(2, '0');
    setCurrentWeekDate(`${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`);
    setSelectedDayFilter(null);
  };

  // 7-Day Week Ribbon Array (Timezone Safe)
  const weekDays = useMemo(() => {
    if (!timesheetData?.timesheet?.period_start_date) return [];
    const dateStr = formatDateStr(timesheetData.timesheet.period_start_date);
    const [year, month, day] = dateStr.split('-').map(Number);
    if (!year || !month || !day) return [];

    const todayStr = getTodayDateStr();
    const pad = (n: number) => String(n).padStart(2, '0');

    return Array.from({ length: 7 }, (_, i) => {
      const current = new Date(year, month - 1, day + i);
      const ymd = `${current.getFullYear()}-${pad(current.getMonth() + 1)}-${pad(current.getDate())}`;
      const dayEntries = (timesheetData.entries || []).filter(
        (e) => formatDateStr(e.work_date) === ymd
      );
      const totalMins = dayEntries.reduce((sum, e) => sum + (Number(e.duration_minutes) || 0), 0);
      return {
        date: ymd,
        dayName: current.toLocaleDateString([], { weekday: 'short' }),
        dayNumber: current.getDate(),
        isToday: ymd === todayStr,
        totalHours: totalMins > 0 ? (totalMins / 60).toFixed(1) : null,
        entryCount: dayEntries.length,
      };
    });
  }, [timesheetData]);

  // Filter tasks based on selected project (also retain currently selected task if editing)
  const availableTasksForProject = useMemo(() => {
    if (!selectedProjectId) return [];
    return tasks.filter(
      (t) =>
        (t.project_id && Number(t.project_id) === Number(selectedProjectId)) ||
        (selectedTaskId && Number(t.id) === Number(selectedTaskId))
    );
  }, [tasks, selectedProjectId, selectedTaskId]);

  // Visible Entries filtered by selected day (if any)
  const visibleEntries = useMemo(() => {
    const all = timesheetData?.entries || [];
    if (!selectedDayFilter) return all;
    return all.filter((e) => formatDateStr(e.work_date) === selectedDayFilter);
  }, [timesheetData, selectedDayFilter]);

  // Computed totals (reads backend timesheet fields with entry-sum fallback)
  const summaryHours = useMemo(() => {
    const ts = timesheetData?.timesheet;
    if (ts && ts.total_hours !== undefined && ts.total_hours !== null) {
      return {
        total: Number(ts.total_hours || 0).toFixed(2),
        billable: Number(ts.billable_hours || 0).toFixed(2),
        nonBillable: Number(ts.non_billable_hours || 0).toFixed(2),
      };
    }
    const entries = timesheetData?.entries || [];
    let totalMins = 0;
    let billableMins = 0;
    entries.forEach((e) => {
      const m = Number(e.duration_minutes || 0);
      totalMins += m;
      if (Boolean(e.is_billable)) billableMins += m;
    });
    return {
      total: (totalMins / 60).toFixed(2),
      billable: (billableMins / 60).toFixed(2),
      nonBillable: ((totalMins - billableMins) / 60).toFixed(2),
    };
  }, [timesheetData]);

  const latestRejectionComment = useMemo(() => {
    const approvals = timesheetData?.approvals || [];
    const rej = approvals.find((a) => a.action === 'REJECT');
    return rej?.comment || timesheetData?.timesheet?.rejection_reason || null;
  }, [timesheetData]);

  // Open Modal: Add or Edit
  const handleOpenEntryModal = (entry?: TimeEntryItem | null, defaultDate?: string) => {
    if (entry) {
      setEditingEntryId(entry.id);
      setSelectedProjectId(entry.project_id);
      setSelectedTaskId(entry.task_id ? Number(entry.task_id) : undefined);
      setWorkDate(formatDateStr(entry.work_date) || getTodayDateStr());
      const totalMins = Number(entry.duration_minutes) || 60;
      setDurationHours(String(Math.floor(totalMins / 60)));
      setDurationMinutes(String(totalMins % 60));
      setDescription(entry.description || '');
      setIsBillable(Boolean(entry.is_billable));
      setCategory(entry.category || 'DEVELOPMENT');
    } else {
      setEditingEntryId(null);
      setSelectedProjectId(projects.length === 1 ? projects[0].id : projects[0]?.id);
      setSelectedTaskId(undefined);
      setWorkDate(defaultDate || selectedDayFilter || getTodayDateStr());
      setDurationHours('1');
      setDurationMinutes('0');
      setDescription('');
      setIsBillable(true);
      setCategory('DEVELOPMENT');
    }
    setIsEntryModalOpen(true);
  };

  // Handle Save Time Entry (Insert or Update)
  const handleSaveEntry = async () => {
    if (!selectedProjectId) {
      Alert.alert('Required', 'Please select a project.');
      return;
    }
    if (!timesheetData?.timesheet?.id) {
      Alert.alert('Not Ready', 'Timesheet data is not loaded yet.');
      return;
    }
    const hours = parseInt(durationHours || '0', 10) || 0;
    const mins = parseInt(durationMinutes || '0', 10) || 0;
    const totalMinutes = hours * 60 + mins;

    if (totalMinutes <= 0) {
      Alert.alert('Invalid Duration', 'Please enter a duration greater than 0 minutes.');
      return;
    }
    if (!description.trim()) {
      Alert.alert('Required', 'Please enter a description of work.');
      return;
    }

    try {
      setSavingEntry(true);
      const res = await saveTimeEntry({
        id: editingEntryId || undefined,
        timesheet_id: timesheetData.timesheet.id,
        project_id: selectedProjectId,
        task_id: selectedTaskId || null,
        work_date: workDate,
        duration_minutes: totalMinutes,
        description: description.trim(),
        is_billable: isBillable,
        category,
      });

      if (res.success) {
        Alert.alert('Success', editingEntryId ? 'Time entry updated!' : 'Time entry logged successfully!');
        setIsEntryModalOpen(false);
        setDescription('');
        fetchTimesheet(currentWeekDate);
      } else {
        Alert.alert('Notice', res.message || 'Failed to save time entry.');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Save failed');
    } finally {
      setSavingEntry(false);
    }
  };

  // Handle Delete Entry
  const handleDeleteEntry = (id: number) => {
    Alert.alert('Delete Time Entry', 'Are you sure you want to delete this time entry?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            const res = await deleteTimeEntry(id);
            if (res.success) {
              fetchTimesheet(currentWeekDate);
            } else {
              Alert.alert('Notice', res.message || 'Could not delete entry.');
            }
          } catch {
            Alert.alert('Error', 'Could not delete entry.');
          }
        },
      },
    ]);
  };

  // Handle Submit Weekly Timesheet
  const handleSubmitTimesheet = async () => {
    if (!timesheetData?.timesheet?.id) {
      Alert.alert('Error', 'Timesheet not initialized.');
      return;
    }
    if (Number(summaryHours.total) <= 0) {
      Alert.alert('Cannot Submit', 'You cannot submit a timesheet with 0 hours logged.');
      return;
    }

    Alert.alert(
      'Submit Timesheet',
      'Submit this weekly timesheet for manager approval? You will not be able to edit entries while under review.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Submit Now',
          onPress: async () => {
            try {
              setSubmittingTimesheet(true);
              const res = await submitTimesheet(timesheetData.timesheet.id);
              if (res.success) {
                Alert.alert('Submitted', 'Timesheet submitted for review!');
                fetchTimesheet(currentWeekDate);
              } else {
                Alert.alert('Notice', res.message || 'Submission failed');
              }
            } catch (err: any) {
              Alert.alert('Error', err?.message || 'Submission error');
            } finally {
              setSubmittingTimesheet(false);
            }
          },
        },
      ]
    );
  };

  // Handle Approve Timesheet
  const handleApprove = async (id: number) => {
    try {
      setActionInProgress(true);
      const res = await approveTimesheet(id, { comment: 'Approved by manager' });
      if (res.success) {
        Alert.alert('Approved', 'Timesheet approved and locked.');
        fetchQueue(queueStatusFilter);
      } else {
        Alert.alert('Notice', res.message || 'Approval failed');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not approve');
    } finally {
      setActionInProgress(false);
    }
  };

  // Handle Reject Timesheet
  const handleConfirmReject = async () => {
    if (!rejectModalItem) return;
    if (!rejectionComments.trim()) {
      Alert.alert('Required', 'Please provide a reason for rejection.');
      return;
    }

    try {
      setActionInProgress(true);
      const res = await rejectTimesheet(rejectModalItem.id, { comment: rejectionComments.trim() });
      if (res.success) {
        Alert.alert('Rejected', 'Timesheet rejected and returned for revision.');
        setRejectModalItem(null);
        setRejectionComments('');
        fetchQueue(queueStatusFilter);
      } else {
        Alert.alert('Notice', res.message || 'Rejection failed');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Rejection error');
    } finally {
      setActionInProgress(false);
    }
  };

  if (!canRead) {
    return (
      <NoPermissionView
        moduleName="Timesheets"
        headerTitle="Timesheets"
        onBackPress={() => navigation.goBack()}
      />
    );
  }

  const status = timesheetData?.timesheet?.status || 'DRAFT';
  const isDraft = status === 'DRAFT';
  const isSubmitted = status === 'SUBMITTED';
  const isApproved = status === 'APPROVED';
  const isRejected = status === 'REJECTED';
  const isTimesheetLocked =
    Boolean(timesheetData?.timesheet?.is_locked) ||
    status === 'SUBMITTED' ||
    status === 'APPROVED';

  return (
    <ScreenWrapper dark={false} edges={['left', 'right']} statusBarStyle="light-content">
      {/* Curved Theme Header */}
      <AppHeader
        title="Timesheets"
        onBackPress={() => navigation.goBack()}
        showBack
        backgroundColor={theme.colors.primary}
        curveRadius={65}
      />

      {/* Primary Sub Tabs Header (Matches Web: Weekly / Approvals [Admin] / Reports) */}
      <View style={styles.tabsHeader}>
        <TouchableOpacity
          style={[styles.tabButton, activeTab === 'weekly' && styles.tabButtonActive]}
          onPress={() => setActiveTab('weekly')}
          activeOpacity={0.8}
        >
          <Calendar size={13} color={activeTab === 'weekly' ? '#FFFFFF' : '#64748B'} />
          <Text
            style={[styles.tabText, activeTab === 'weekly' && styles.tabTextActive]}
            numberOfLines={1}
          >
            Weekly
          </Text>
        </TouchableOpacity>

        {isAdmin && (
          <TouchableOpacity
            style={[styles.tabButton, activeTab === 'approvals' && styles.tabButtonActive]}
            onPress={() => setActiveTab('approvals')}
            activeOpacity={0.8}
          >
            <FileCheck size={13} color={activeTab === 'approvals' ? '#FFFFFF' : '#64748B'} />
            <Text
              style={[styles.tabText, activeTab === 'approvals' && styles.tabTextActive]}
              numberOfLines={1}
            >
              Approvals
            </Text>
            {queue.length > 0 && activeTab !== 'approvals' && (
              <View style={styles.tabBadge}>
                <Text style={styles.tabBadgeText}>{queue.length}</Text>
              </View>
            )}
          </TouchableOpacity>
        )}

        <TouchableOpacity
          style={[styles.tabButton, activeTab === 'reports' && styles.tabButtonActive]}
          onPress={() => setActiveTab('reports')}
          activeOpacity={0.8}
        >
          <PieChart size={13} color={activeTab === 'reports' ? '#FFFFFF' : '#64748B'} />
          <Text
            style={[styles.tabText, activeTab === 'reports' && styles.tabTextActive]}
            numberOfLines={1}
          >
            Reports
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.mainScroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 24) + 60 },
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
        {/* ========================================================================= */}
        {/* 1. WEEKLY TIMESHEET TAB */}
        {/* ========================================================================= */}
        {activeTab === 'weekly' && (
          <View style={styles.tabContentWrap}>
            {/* Week Selector Card */}
            <View style={styles.weekSelectorCard}>
              <TouchableOpacity
                style={styles.weekNavBtn}
                onPress={() => shiftWeek(-1)}
                activeOpacity={0.7}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <ChevronLeft size={18} color="#17365D" />
              </TouchableOpacity>

              <View style={styles.weekDateCenter}>
                <Text style={styles.weekPeriodCaption}>Timesheet Period</Text>
                <Text style={styles.weekDateRange}>
                  {timesheetData?.timesheet?.period_start_date
                    ? `${formatDisplayDate(timesheetData.timesheet.period_start_date, {
                        month: 'short',
                        day: 'numeric',
                      })} — ${formatDisplayDate(timesheetData.timesheet.period_end_date, {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}`
                    : formatDisplayDate(currentWeekDate, {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                </Text>
                <View style={styles.weekBadgesRow}>
                  <View
                    style={[
                      styles.statusBadge,
                      isDraft && styles.badgeGray,
                      isSubmitted && styles.badgeBlue,
                      isApproved && styles.badgeGreen,
                      isRejected && styles.badgeRed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusBadgeText,
                        isDraft && styles.textGray,
                        isSubmitted && styles.textBlue,
                        isApproved && styles.textGreen,
                        isRejected && styles.textRed,
                      ]}
                    >
                      {status}
                    </Text>
                  </View>

                  <TouchableOpacity
                    style={styles.thisWeekPill}
                    onPress={() => {
                      setSelectedDayFilter(null);
                      setCurrentWeekDate(getTodayDateStr());
                    }}
                    activeOpacity={0.75}
                  >
                    <Text style={styles.thisWeekPillText}>This Week</Text>
                  </TouchableOpacity>
                </View>
              </View>

              <TouchableOpacity
                style={styles.weekNavBtn}
                onPress={() => shiftWeek(1)}
                activeOpacity={0.7}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <ChevronRight size={18} color="#17365D" />
              </TouchableOpacity>
            </View>

            {/* Error Banner if API call failed */}
            {timesheetError && (
              <View style={styles.errorBanner}>
                <View style={styles.errorBannerLeft}>
                  <AlertCircle size={16} color="#DC2626" />
                  <Text style={styles.errorBannerText}>{timesheetError}</Text>
                </View>
                <TouchableOpacity
                  style={styles.retryBtn}
                  onPress={() => fetchTimesheet(currentWeekDate)}
                >
                  <RefreshCw size={12} color="#DC2626" />
                  <Text style={styles.retryBtnText}>Retry</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Revision Requested Banner (when REJECTED) */}
            {isRejected && (
              <View style={styles.revisionBanner}>
                <Text style={styles.revisionTitle}>
                  Revision requested by manager. Please adjust and resubmit.
                </Text>
                {latestRejectionComment ? (
                  <Text style={styles.revisionComment}>Reason: {latestRejectionComment}</Text>
                ) : null}
              </View>
            )}

            {/* 7-Day Interactive Week Ribbon */}
            {weekDays.length > 0 && (
              <View style={styles.weekRibbonCard}>
                <View style={styles.weekRibbonHeader}>
                  <Text style={styles.weekRibbonTitle}>Weekly Breakdown</Text>
                  {selectedDayFilter && (
                    <TouchableOpacity
                      onPress={() => setSelectedDayFilter(null)}
                      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    >
                      <Text style={styles.clearFilterText}>Show All Days</Text>
                    </TouchableOpacity>
                  )}
                </View>
                <View style={styles.weekRibbonDaysRow}>
                  {weekDays.map((d) => {
                    const isSelected = selectedDayFilter === d.date;
                    return (
                      <TouchableOpacity
                        key={d.date}
                        style={[
                          styles.dayPill,
                          d.isToday && styles.dayPillToday,
                          isSelected && styles.dayPillSelected,
                        ]}
                        onPress={() => setSelectedDayFilter(isSelected ? null : d.date)}
                        activeOpacity={0.8}
                      >
                        <Text
                          style={[
                            styles.dayPillName,
                            isSelected && styles.dayPillTextSelected,
                          ]}
                        >
                          {d.dayName}
                        </Text>
                        <Text
                          style={[
                            styles.dayPillNumber,
                            isSelected && styles.dayPillTextSelected,
                          ]}
                        >
                          {d.dayNumber}
                        </Text>
                        {d.totalHours ? (
                          <View
                            style={[
                              styles.dayHoursChip,
                              isSelected && styles.dayHoursChipSelected,
                            ]}
                          >
                            <Text
                              style={[
                                styles.dayHoursText,
                                isSelected && styles.dayHoursTextSelected,
                              ]}
                            >
                              {d.totalHours}h
                            </Text>
                          </View>
                        ) : (
                          <View style={styles.dayEmptyDot} />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            {/* Total Hours Summary Cards */}
            <View style={styles.hoursGrid}>
              <View style={styles.hourCard}>
                <Text style={styles.hourCardLabel}>Total Logged</Text>
                <Text style={styles.hourCardVal}>{summaryHours.total} hrs</Text>
              </View>

              <View style={styles.hourCard}>
                <Text style={styles.hourCardLabel}>Billable</Text>
                <Text style={[styles.hourCardVal, styles.textEmerald]}>
                  {summaryHours.billable} hrs
                </Text>
              </View>

              <View style={styles.hourCard}>
                <Text style={styles.hourCardLabel}>Non-Billable</Text>
                <Text style={[styles.hourCardVal, styles.textSlate]}>
                  {summaryHours.nonBillable} hrs
                </Text>
              </View>
            </View>

            {/* Quick Action Button: Log Time or Locked Period Indicator */}
            {!isTimesheetLocked ? (
              <TouchableOpacity
                style={styles.logTimeBtn}
                onPress={() => handleOpenEntryModal(null)}
                activeOpacity={0.85}
              >
                <Plus size={16} color="#FFFFFF" />
                <Text style={styles.logTimeBtnText}>Log Time</Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.lockedBanner}>
                <Lock size={14} color="#64748B" />
                <Text style={styles.lockedBannerText}>
                  Locked Period ({status === 'APPROVED' ? 'Approved & Locked' : 'Under Review'})
                </Text>
              </View>
            )}

            {/* Entries List Header */}
            <View style={styles.entriesListHeader}>
              <Text style={styles.entriesListTitle}>
                Entries for This Timesheet ({visibleEntries.length}
                {selectedDayFilter
                  ? ` • ${formatDisplayDate(selectedDayFilter, { month: 'short', day: 'numeric' })}`
                  : ''}
                )
              </Text>
              {selectedDayFilter && (
                <TouchableOpacity onPress={() => setSelectedDayFilter(null)}>
                  <Text style={styles.clearFilterSmall}>Clear Filter</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Time Entries List */}
            {loadingTimesheet ? (
              <View style={styles.loadingContainer}>
                <ActivityIndicator size="large" color={theme.colors.primary} />
                <Text style={styles.loadingText}>Loading timesheet entries...</Text>
              </View>
            ) : visibleEntries.length === 0 ? (
              <View style={styles.emptyCard}>
                <Clock size={32} color="#94A3B8" />
                <Text style={styles.emptyTitle}>No Entries Found</Text>
                <Text style={styles.emptySubtitle}>
                  {selectedDayFilter
                    ? 'No time entries logged for this specific day.'
                    : 'No time entries logged for this period yet. Tap "Log Time" to add hours worked.'}
                </Text>
                {!isTimesheetLocked && (
                  <TouchableOpacity
                    style={styles.emptyAddBtn}
                    onPress={() => handleOpenEntryModal(null, selectedDayFilter || undefined)}
                  >
                    <Plus size={14} color="#FFFFFF" />
                    <Text style={styles.emptyAddBtnText}>Add First Entry</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              visibleEntries.map((entry) => {
                const projLabel =
                  entry.project_title || entry.project_name || `Project #${entry.project_id}`;
                const taskLabel = entry.task_title || entry.task_name;
                const mins = Number(entry.duration_minutes || 0);
                const hrsDisplay =
                  entry.duration_hours !== undefined && entry.duration_hours !== null
                    ? `${Number(entry.duration_hours).toFixed(2)} hrs`
                    : `${Math.floor(mins / 60)}h ${mins % 60}m`;

                return (
                  <View key={entry.id} style={styles.entryCard}>
                    <View style={styles.entryTopRow}>
                      <View style={styles.entryTitleCol}>
                        <View style={styles.projectRow}>
                          <Briefcase size={13} color="#2563EB" />
                          <Text style={styles.entryProjectText} numberOfLines={1}>
                            {entry.project_code ? `[${entry.project_code}] ` : ''}
                            {projLabel}
                          </Text>
                        </View>
                        {taskLabel ? (
                          <View style={styles.taskTagBox}>
                            <Text style={styles.entryTaskText} numberOfLines={1}>
                              {taskLabel}
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      <View style={styles.entryHoursPill}>
                        <Text style={styles.entryHoursText}>{hrsDisplay}</Text>
                      </View>
                    </View>

                    {entry.description ? (
                      <Text style={styles.entryDescText} numberOfLines={3}>
                        {entry.description}
                      </Text>
                    ) : null}

                    <View style={styles.entryFooterRow}>
                      <View style={styles.entryMetaGroup}>
                        <View style={styles.entryCatChip}>
                          <Text style={styles.entryCatText}>
                            {formatCategoryLabel(entry.category)}
                          </Text>
                        </View>
                        {Boolean(entry.is_billable) ? (
                          <View style={styles.billableChip}>
                            <Text style={styles.billableChipText}>Billable</Text>
                          </View>
                        ) : (
                          <View style={styles.nonBillableChip}>
                            <Text style={styles.nonBillableChipText}>Non-Billable</Text>
                          </View>
                        )}
                        <Text style={styles.entryDateText}>
                          {formatDisplayDate(entry.work_date)}
                        </Text>
                      </View>

                      {!isTimesheetLocked && (
                        <View style={styles.entryActionsWrap}>
                          <TouchableOpacity
                            style={styles.entryEditBtn}
                            onPress={() => handleOpenEntryModal(entry)}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          >
                            <Edit2 size={14} color="#2563EB" />
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.entryDeleteBtn}
                            onPress={() => handleDeleteEntry(entry.id)}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          >
                            <Trash2 size={14} color="#EF4444" />
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  </View>
                );
              })
            )}

            {/* Submit Timesheet Button */}
            {!isTimesheetLocked && (timesheetData?.entries?.length || 0) > 0 && (
              <TouchableOpacity
                style={[styles.submitWeeklyBtn, submittingTimesheet && styles.btnDisabled]}
                onPress={handleSubmitTimesheet}
                disabled={submittingTimesheet}
                activeOpacity={0.85}
              >
                {submittingTimesheet ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Send size={15} color="#FFFFFF" />
                    <Text style={styles.submitWeeklyText}>
                      {isRejected ? 'Resubmit Weekly Timesheet' : 'Submit Timesheet'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* ========================================================================= */}
        {/* 2. APPROVALS QUEUE TAB (Admin Only) */}
        {/* ========================================================================= */}
        {activeTab === 'approvals' && isAdmin && (
          <View style={styles.tabContentWrap}>
            {/* Filter Pills Row */}
            <View style={styles.filterPillsRow}>
              {QUEUE_FILTER_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={opt.value}
                  style={[
                    styles.filterPill,
                    queueStatusFilter === opt.value && styles.filterPillActive,
                  ]}
                  onPress={() => setQueueStatusFilter(opt.value)}
                >
                  <Text
                    style={[
                      styles.filterPillText,
                      queueStatusFilter === opt.value && styles.filterPillTextActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.sectionHeaderTitle}>
              Timesheet Approval Queue ({queue.length})
            </Text>

            {queueError && (
              <View style={styles.errorBanner}>
                <View style={styles.errorBannerLeft}>
                  <AlertCircle size={16} color="#DC2626" />
                  <Text style={styles.errorBannerText}>{queueError}</Text>
                </View>
                <TouchableOpacity
                  style={styles.retryBtn}
                  onPress={() => fetchQueue(queueStatusFilter)}
                >
                  <RefreshCw size={12} color="#DC2626" />
                  <Text style={styles.retryBtnText}>Retry</Text>
                </TouchableOpacity>
              </View>
            )}

            {loadingQueue ? (
              <View style={styles.loadingContainer}>
                <ActivityIndicator size="large" color={theme.colors.primary} />
                <Text style={styles.loadingText}>Loading approval queue...</Text>
              </View>
            ) : queue.length === 0 ? (
              <View style={styles.emptyCard}>
                <CheckCircle2 size={32} color="#10B981" />
                <Text style={styles.emptyTitle}>No Timesheets Found</Text>
                <Text style={styles.emptySubtitle}>
                  No timesheets in the queue matching status "{queueStatusFilter}".
                </Text>
              </View>
            ) : (
              queue.map((item) => {
                const totalHrs =
                  item.total_hours !== undefined && item.total_hours !== null
                    ? Number(item.total_hours).toFixed(2)
                    : ((Number(item.total_minutes) || 0) / 60).toFixed(2);
                const billableHrs =
                  item.billable_hours !== undefined && item.billable_hours !== null
                    ? Number(item.billable_hours).toFixed(2)
                    : ((Number(item.billable_minutes) || 0) / 60).toFixed(2);

                return (
                  <View key={item.id} style={styles.queueCard}>
                    <View style={styles.queueHeader}>
                      <View style={styles.queueUserWrap}>
                        <View style={styles.queueAvatar}>
                          <Text style={styles.queueAvatarText}>
                            {(item.user_name || 'U').charAt(0).toUpperCase()}
                          </Text>
                        </View>
                        <View style={styles.queueInfoCol}>
                          <Text style={styles.queueUserName} numberOfLines={1}>
                            {item.user_name || `User #${item.user_id}`}
                          </Text>
                          <Text style={styles.queueDeptText} numberOfLines={1}>
                            {item.department_name || 'General'}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.queueTotalPill}>
                        <Text style={styles.queueTotalText}>{totalHrs} hrs</Text>
                      </View>
                    </View>

                    <View style={styles.queueMetaRow}>
                      <Text style={styles.queuePeriodText}>
                        Period:{' '}
                        {formatDisplayDate(item.period_start_date, {
                          month: 'short',
                          day: 'numeric',
                        })}{' '}
                        —{' '}
                        {formatDisplayDate(item.period_end_date, {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </Text>
                      <Text style={styles.queueBillableText}>Billable: {billableHrs} hrs</Text>
                    </View>

                    <View style={styles.queueStatusRow}>
                      <View
                        style={[
                          styles.statusBadge,
                          item.status === 'SUBMITTED'
                            ? styles.badgeBlue
                            : item.status === 'APPROVED'
                              ? styles.badgeGreen
                              : styles.badgeRed,
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusBadgeText,
                            item.status === 'SUBMITTED'
                              ? styles.textBlue
                              : item.status === 'APPROVED'
                                ? styles.textGreen
                                : styles.textRed,
                          ]}
                        >
                          {item.status}
                        </Text>
                      </View>
                      {item.status !== 'SUBMITTED' && (
                        <Text style={styles.queueLockedText}>Locked</Text>
                      )}
                    </View>

                    {item.status === 'SUBMITTED' && (
                      <View style={styles.queueActionsRow}>
                        <TouchableOpacity
                          style={[styles.rejectBtn, actionInProgress && styles.btnDisabled]}
                          onPress={() => {
                            setRejectModalItem(item);
                            setRejectionComments('');
                          }}
                          disabled={actionInProgress}
                          activeOpacity={0.8}
                        >
                          <XCircle size={15} color="#DC2626" />
                          <Text style={styles.rejectBtnText}>Reject</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[styles.approveBtn, actionInProgress && styles.btnDisabled]}
                          onPress={() => handleApprove(item.id)}
                          disabled={actionInProgress}
                          activeOpacity={0.8}
                        >
                          <CheckCircle size={15} color="#FFFFFF" />
                          <Text style={styles.approveBtnText}>Approve</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </View>
        )}

        {/* ========================================================================= */}
        {/* 3. TIMESHEET REPORTS TAB (Matches Web TimesheetsPage.jsx Tab 3) */}
        {/* ========================================================================= */}
        {activeTab === 'reports' && (
          <View style={styles.tabContentWrap}>
            {/* Filter Card */}
            <View style={styles.reportFilterCard}>
              <Text style={styles.sectionHeaderTitle}>Report Filters</Text>

              <View style={styles.reportDatesRow}>
                <View style={styles.reportDateCol}>
                  <Text style={styles.reportFilterLabel}>Start Date</Text>
                  <DateTimePickerField
                    mode="date"
                    value={reportStartDate}
                    onChange={setReportStartDate}
                    placeholder="Select start date"
                  />
                </View>
                <View style={styles.reportDateCol}>
                  <Text style={styles.reportFilterLabel}>End Date</Text>
                  <DateTimePickerField
                    mode="date"
                    value={reportEndDate}
                    onChange={setReportEndDate}
                    placeholder="Select end date"
                  />
                </View>
              </View>

              <Text style={styles.reportFilterLabel}>Project</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                <TouchableOpacity
                  style={[styles.pickChip, reportProjectId === '' && styles.pickChipActive]}
                  onPress={() => setReportProjectId('')}
                >
                  <Text
                    style={[
                      styles.pickChipText,
                      reportProjectId === '' && styles.pickChipTextActive,
                    ]}
                  >
                    All Projects
                  </Text>
                </TouchableOpacity>
                {projects.map((p) => {
                  const pid = String(p.id);
                  const active = reportProjectId === pid;
                  return (
                    <TouchableOpacity
                      key={p.id}
                      style={[styles.pickChip, active && styles.pickChipActive]}
                      onPress={() => setReportProjectId(pid)}
                    >
                      <Text style={[styles.pickChipText, active && styles.pickChipTextActive]}>
                        {p.code ? `[${p.code}] ${p.name}` : p.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <View style={styles.reportFilterActions}>
                <TouchableOpacity
                  style={styles.clearReportBtn}
                  onPress={() => {
                    setReportStartDate('');
                    setReportEndDate('');
                    setReportProjectId('');
                    fetchReports({ startDate: '', endDate: '', projectId: '' });
                  }}
                >
                  <Text style={styles.clearReportBtnText}>Reset</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.applyReportBtn}
                  onPress={() => fetchReports()}
                  activeOpacity={0.85}
                >
                  <Text style={styles.applyReportBtnText}>Apply Filters</Text>
                </TouchableOpacity>
              </View>
            </View>

            {reportError && (
              <View style={styles.errorBanner}>
                <View style={styles.errorBannerLeft}>
                  <AlertCircle size={16} color="#DC2626" />
                  <Text style={styles.errorBannerText}>{reportError}</Text>
                </View>
                <TouchableOpacity style={styles.retryBtn} onPress={() => fetchReports()}>
                  <RefreshCw size={12} color="#DC2626" />
                  <Text style={styles.retryBtnText}>Retry</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* 4 Summary Metrics Cards */}
            <View style={styles.reportMetricsGrid}>
              <View style={styles.reportMetricCard}>
                <Text style={styles.reportMetricLabel}>Total Hours Logged</Text>
                <Text style={styles.reportMetricValue}>
                  {reportData?.summary?.totalHours || '0.0'} hrs
                </Text>
              </View>
              <View style={styles.reportMetricCard}>
                <Text style={styles.reportMetricLabel}>Billable Hours</Text>
                <Text style={[styles.reportMetricValue, styles.textEmerald]}>
                  {reportData?.summary?.billableHours || '0.0'} hrs
                </Text>
              </View>
              <View style={styles.reportMetricCard}>
                <Text style={styles.reportMetricLabel}>Non-Billable Hours</Text>
                <Text style={[styles.reportMetricValue, styles.textSlate]}>
                  {reportData?.summary?.nonBillableHours || '0.0'} hrs
                </Text>
              </View>
              <View style={styles.reportMetricCard}>
                <Text style={styles.reportMetricLabel}>Billable Ratio</Text>
                <Text style={[styles.reportMetricValue, styles.textIndigo]}>
                  {reportData?.summary?.billablePercentage || 0}%
                </Text>
              </View>
            </View>

            <Text style={styles.sectionHeaderTitle}>
              Detailed Time Entries ({reportData?.entries?.length || 0})
            </Text>

            {loadingReport ? (
              <View style={styles.loadingContainer}>
                <ActivityIndicator size="large" color={theme.colors.primary} />
                <Text style={styles.loadingText}>Generating timesheet report...</Text>
              </View>
            ) : !reportData?.entries || reportData.entries.length === 0 ? (
              <View style={styles.emptyCard}>
                <PieChart size={32} color="#94A3B8" />
                <Text style={styles.emptyTitle}>No Entries Found</Text>
                <Text style={styles.emptySubtitle}>
                  No entries found for the selected criteria.
                </Text>
              </View>
            ) : (
              reportData.entries.map((r) => (
                <View key={r.id} style={styles.entryCard}>
                  <View style={styles.entryTopRow}>
                    <View style={styles.entryTitleCol}>
                      <View style={styles.projectRow}>
                        <Briefcase size={13} color="#2563EB" />
                        <Text style={styles.entryProjectText} numberOfLines={1}>
                          {r.project_code ? `[${r.project_code}] ` : ''}
                          {r.project_title || 'Unassigned'}
                        </Text>
                      </View>
                      <Text style={styles.reportEmployeeText} numberOfLines={1}>
                        {r.user_name || 'Employee'}
                        {r.department_name ? ` • ${r.department_name}` : ''}
                      </Text>
                    </View>

                    <View style={styles.entryHoursPill}>
                      <Text style={styles.entryHoursText}>
                        {Number(r.duration_hours || 0).toFixed(2)}h
                      </Text>
                    </View>
                  </View>

                  {r.description ? (
                    <Text style={styles.entryDescText} numberOfLines={3}>
                      {r.description}
                    </Text>
                  ) : null}

                  <View style={styles.entryFooterRow}>
                    <View style={styles.entryMetaGroup}>
                      <View style={styles.entryCatChip}>
                        <Text style={styles.entryCatText}>
                          {formatCategoryLabel(r.category)}
                        </Text>
                      </View>
                      {Boolean(r.is_billable) ? (
                        <View style={styles.billableChip}>
                          <Text style={styles.billableChipText}>Billable: Yes</Text>
                        </View>
                      ) : (
                        <View style={styles.nonBillableChip}>
                          <Text style={styles.nonBillableChipText}>Billable: No</Text>
                        </View>
                      )}
                      <Text style={styles.entryDateText}>
                        {formatDisplayDate(r.work_date, {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </Text>
                    </View>
                  </View>
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>

      {/* ─────────────────────────────────────────────────────────────
          MODAL: LOG / EDIT TIME ENTRY
      ───────────────────────────────────────────────────────────── */}
      <Modal
        visible={isEntryModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIsEntryModalOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableOpacity
            style={styles.modalBackdropTouchable}
            activeOpacity={1}
            onPress={() => setIsEntryModalOpen(false)}
          />

          <View style={[styles.modalCard, { paddingBottom: modalBottomPadding }]}>
            <View style={styles.modalDragHandle} />

            {/* Header */}
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderTitleWrap}>
                <Text style={styles.modalTitle}>
                  {editingEntryId ? 'Edit Time Entry' : 'Log New Time Entry'}
                </Text>
                <Text style={styles.modalSubtitle}>
                  {editingEntryId
                    ? 'Update hours and project notes'
                    : 'Record hours worked mapped to projects and tasks'}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsEntryModalOpen(false)}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                style={styles.modalCloseBtn}
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.modalBody}
              contentContainerStyle={styles.modalBodyContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* Project Picker */}
              <Text style={styles.inputLabel}>
                Project <Text style={styles.requiredAsterisk}>*</Text>
              </Text>
              {projects.length === 0 ? (
                <Text style={styles.emptyInlineNote}>No active projects available.</Text>
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chipRow}
                >
                  {projects.map((p) => (
                    <TouchableOpacity
                      key={p.id}
                      style={[
                        styles.pickChip,
                        selectedProjectId === p.id && styles.pickChipActive,
                      ]}
                      onPress={() => {
                        setSelectedProjectId(p.id);
                        setSelectedTaskId(undefined);
                      }}
                    >
                      <Text
                        style={[
                          styles.pickChipText,
                          selectedProjectId === p.id && styles.pickChipTextActive,
                        ]}
                      >
                        {p.code ? `[${p.code}] ${p.name}` : p.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}

              {/* Linked Task Picker */}
              <Text style={styles.inputLabel}>Linked Task</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                <TouchableOpacity
                  style={[
                    styles.pickChip,
                    selectedTaskId === undefined && styles.pickChipActive,
                  ]}
                  onPress={() => setSelectedTaskId(undefined)}
                >
                  <Text
                    style={[
                      styles.pickChipText,
                      selectedTaskId === undefined && styles.pickChipTextActive,
                    ]}
                  >
                    General / No specific task
                  </Text>
                </TouchableOpacity>
                {availableTasksForProject.map((t) => (
                  <TouchableOpacity
                    key={t.id}
                    style={[
                      styles.pickChip,
                      selectedTaskId === t.id && styles.pickChipActive,
                    ]}
                    onPress={() => setSelectedTaskId(t.id)}
                  >
                    <Text
                      style={[
                        styles.pickChipText,
                        selectedTaskId === t.id && styles.pickChipTextActive,
                      ]}
                    >
                      {t.task_code ? `[${t.task_code}] ${t.title}` : t.title}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {/* Work Date */}
              <View style={styles.fieldHeaderRow}>
                <Text style={styles.inputLabel}>
                  Work Date <Text style={styles.requiredAsterisk}>*</Text>
                </Text>
                <TouchableOpacity onPress={() => setWorkDate(getTodayDateStr())}>
                  <Text style={styles.shortcutText}>Set Today</Text>
                </TouchableOpacity>
              </View>
              <DateTimePickerField
                mode="date"
                value={workDate}
                onChange={setWorkDate}
                placeholder="YYYY-MM-DD"
              />

              {/* Duration Hours & Minutes */}
              <Text style={styles.inputLabel}>
                Duration <Text style={styles.requiredAsterisk}>*</Text>
              </Text>
              <View style={styles.durationInputRow}>
                <View style={styles.durationInputCol}>
                  <TextInput
                    style={styles.textInputCenter}
                    keyboardType="numeric"
                    value={durationHours}
                    onChangeText={setDurationHours}
                    placeholder="1"
                    placeholderTextColor="#94A3B8"
                  />
                  <Text style={styles.durationUnitCaption}>Hours</Text>
                </View>
                <View style={styles.durationInputCol}>
                  <TextInput
                    style={styles.textInputCenter}
                    keyboardType="numeric"
                    value={durationMinutes}
                    onChangeText={setDurationMinutes}
                    placeholder="0"
                    placeholderTextColor="#94A3B8"
                  />
                  <Text style={styles.durationUnitCaption}>Mins</Text>
                </View>
              </View>

              {/* Category */}
              <Text style={styles.inputLabel}>Category</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                {CATEGORY_OPTIONS.map((cat) => (
                  <TouchableOpacity
                    key={cat.value}
                    style={[
                      styles.pickChip,
                      category === cat.value && styles.pickChipActive,
                    ]}
                    onPress={() => setCategory(cat.value)}
                  >
                    <Text
                      style={[
                        styles.pickChipText,
                        category === cat.value && styles.pickChipTextActive,
                      ]}
                    >
                      {cat.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {/* Description (Required by backend) */}
              <Text style={styles.inputLabel}>
                Description of Work <Text style={styles.requiredAsterisk}>*</Text>
              </Text>
              <TextInput
                style={[styles.textInput, styles.textArea]}
                value={description}
                onChangeText={setDescription}
                placeholder="Describe specific features delivered, bug fixes, or deliverables completed..."
                placeholderTextColor="#94A3B8"
                multiline
                numberOfLines={3}
              />

              {/* Billable Toggle */}
              <TouchableOpacity
                style={styles.toggleRow}
                onPress={() => setIsBillable(!isBillable)}
                activeOpacity={0.8}
              >
                <View>
                  <Text style={styles.toggleLabel}>Billable to Client</Text>
                  <Text style={styles.toggleSubtitle}>
                    {isBillable
                      ? 'Included in client invoices'
                      : 'Internal / Non-chargeable work'}
                  </Text>
                </View>
                <View style={[styles.toggleSwitch, isBillable && styles.toggleSwitchActive]}>
                  <View style={[styles.toggleThumb, isBillable && styles.toggleThumbActive]} />
                </View>
              </TouchableOpacity>
            </ScrollView>

            {/* Modal Action Buttons Footer */}
            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setIsEntryModalOpen(false)}
                activeOpacity={0.7}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.modalSubmitBtn, savingEntry && styles.btnDisabled]}
                onPress={handleSaveEntry}
                disabled={savingEntry}
                activeOpacity={0.85}
              >
                {savingEntry ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalSubmitText}>
                    {editingEntryId ? 'Update Entry' : 'Save Time Entry'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ─────────────────────────────────────────────────────────────
          MODAL: REJECT TIMESHEET (MANAGER DECISION)
      ───────────────────────────────────────────────────────────── */}
      <Modal
        visible={Boolean(rejectModalItem)}
        transparent
        animationType="fade"
        onRequestClose={() => setRejectModalItem(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlayCenter}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableOpacity
            style={styles.modalBackdropTouchable}
            activeOpacity={1}
            onPress={() => setRejectModalItem(null)}
          />

          <View style={[styles.modalCardCenter, { paddingBottom: modalBottomPadding }]}>
            <Text style={styles.rejectModalTitle}>Reject Timesheet</Text>
            {rejectModalItem && (
              <View style={styles.rejectSummaryBox}>
                <Text style={styles.rejectSummaryLine}>
                  Employee: <Text style={styles.rejectSummaryBold}>{rejectModalItem.user_name}</Text>
                </Text>
                <Text style={styles.rejectSummaryLine}>
                  Total Hours:{' '}
                  <Text style={styles.rejectSummaryBold}>
                    {rejectModalItem.total_hours || '0.00'} hrs
                  </Text>
                </Text>
              </View>
            )}
            <Text style={styles.rejectModalSubtitle}>Rejection Reason *</Text>
            <TextInput
              style={[styles.textInput, styles.textArea, styles.mt8]}
              placeholder="Explain why this timesheet requires revision (e.g. Missing task details on Tuesday)..."
              placeholderTextColor="#94A3B8"
              multiline
              numberOfLines={3}
              value={rejectionComments}
              onChangeText={setRejectionComments}
            />
            <View style={styles.rejectModalFooter}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setRejectModalItem(null)}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.rejectConfirmBtn, actionInProgress && styles.btnDisabled]}
                onPress={handleConfirmReject}
                disabled={actionInProgress}
              >
                {actionInProgress ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.rejectConfirmText}>Reject & Return</Text>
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
  tabsHeader: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    marginHorizontal: 16,
    marginTop: 10,
    borderRadius: 16,
    padding: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.08,
        shadowRadius: 8,
      },
      android: {
        elevation: 4,
      },
    }),
  },
  tabButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: 12,
    gap: 5,
  },
  tabButtonActive: {
    backgroundColor: '#17365D',
  },
  tabText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.semibold,
    color: '#64748B',
  },
  tabTextActive: {
    color: '#FFFFFF',
    fontWeight: theme.typography.weights.bold,
  },
  tabBadge: {
    backgroundColor: '#EF4444',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 8,
  },
  tabBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: 'bold',
  },
  mainScroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  tabContentWrap: {
    gap: 14,
  },

  /* Error & Revision Banners */
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  errorBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 8,
  },
  errorBannerText: {
    fontSize: 12,
    color: '#B91C1C',
    flex: 1,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#FEE2E2',
  },
  retryBtnText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.bold,
    color: '#DC2626',
  },
  revisionBanner: {
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  revisionTitle: {
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
    color: '#BE123C',
  },
  revisionComment: {
    fontSize: 11,
    color: '#9F1239',
  },

  /* Week Selector Card */
  weekSelectorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 4,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  weekNavBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekDateCenter: {
    alignItems: 'center',
    flex: 1,
    paddingHorizontal: 6,
  },
  weekPeriodCaption: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    textTransform: 'uppercase',
    color: '#94A3B8',
    letterSpacing: 0.5,
  },
  weekDateRange: {
    fontSize: 14,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
    marginTop: 2,
  },
  weekBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  thisWeekPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: '#EFF6FF',
  },
  thisWeekPillText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#0056CF',
  },
  badgeGray: { backgroundColor: '#F1F5F9' },
  badgeBlue: { backgroundColor: '#EFF6FF' },
  badgeGreen: { backgroundColor: '#ECFDF5' },
  badgeRed: { backgroundColor: '#FEF2F2' },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
  },
  textGray: { color: '#64748B' },
  textBlue: { color: '#2563EB' },
  textGreen: { color: '#047857' },
  textRed: { color: '#DC2626' },

  /* 7-Day Week Ribbon Card */
  weekRibbonCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  weekRibbonHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  weekRibbonTitle: {
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
    color: '#334155',
    textTransform: 'uppercase',
  },
  clearFilterText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.semibold,
    color: '#2563EB',
  },
  weekRibbonDaysRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
  },
  dayPill: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  dayPillToday: {
    borderColor: '#2563EB',
    backgroundColor: '#EFF6FF',
  },
  dayPillSelected: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  dayPillName: {
    fontSize: 10,
    color: '#64748B',
    fontWeight: theme.typography.weights.semibold,
  },
  dayPillNumber: {
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
    marginTop: 2,
  },
  dayPillTextSelected: {
    color: '#FFFFFF',
  },
  dayHoursChip: {
    marginTop: 4,
    backgroundColor: '#E0E7FF',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 6,
  },
  dayHoursChipSelected: {
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
  dayHoursText: {
    fontSize: 9,
    fontWeight: theme.typography.weights.bold,
    color: '#2563EB',
  },
  dayHoursTextSelected: {
    color: '#FFFFFF',
  },
  dayEmptyDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    marginTop: 6,
  },

  /* Hours Grid */
  hoursGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  hourCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  hourCardLabel: {
    fontSize: 10,
    color: '#64748B',
    marginBottom: 2,
    fontWeight: theme.typography.weights.semibold,
  },
  hourCardVal: {
    fontSize: 15,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  textEmerald: { color: '#059669' },
  textSlate: { color: '#64748B' },
  textIndigo: { color: '#4338CA' },

  /* Log Time Action Button / Locked Indicator */
  logTimeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2878C7',
    paddingVertical: 13,
    borderRadius: 14,
    gap: 6,
    ...Platform.select({
      ios: {
        shadowColor: '#2878C7',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.25,
        shadowRadius: 8,
      },
      android: {
        elevation: 3,
      },
    }),
  },
  logTimeBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: theme.typography.weights.bold,
  },
  lockedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingVertical: 11,
  },
  lockedBannerText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
    color: '#475569',
  },

  /* Entries List */
  entriesListHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  entriesListTitle: {
    fontSize: 14,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  clearFilterSmall: {
    fontSize: 11,
    color: '#2563EB',
    fontWeight: '600',
  },
  entryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
  },
  entryTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  entryTitleCol: {
    flex: 1,
    gap: 3,
  },
  projectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  entryProjectText: {
    fontSize: 14,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
    flex: 1,
  },
  taskTagBox: {
    alignSelf: 'flex-start',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    marginTop: 2,
  },
  entryTaskText: {
    fontSize: 11,
    color: '#475569',
    fontWeight: '500',
  },
  entryHoursPill: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#DBEAFE',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  entryHoursText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
    color: '#2563EB',
  },
  entryDescText: {
    fontSize: 12,
    color: '#475569',
    lineHeight: 17,
  },
  entryFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  entryMetaGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  entryCatChip: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  entryCatText: {
    fontSize: 9,
    fontWeight: theme.typography.weights.bold,
    color: '#475569',
  },
  billableChip: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  billableChipText: {
    fontSize: 9,
    fontWeight: theme.typography.weights.bold,
    color: '#047857',
  },
  nonBillableChip: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  nonBillableChipText: {
    fontSize: 9,
    fontWeight: theme.typography.weights.bold,
    color: '#64748B',
  },
  entryDateText: {
    fontSize: 10,
    color: '#94A3B8',
  },
  entryActionsWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  entryEditBtn: {
    padding: 4,
  },
  entryDeleteBtn: {
    padding: 4,
  },

  /* Submit Weekly Timesheet */
  submitWeeklyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#059669',
    paddingVertical: 14,
    borderRadius: 14,
    gap: 8,
    marginTop: 8,
  },
  submitWeeklyText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: theme.typography.weights.bold,
  },
  btnDisabled: {
    opacity: 0.6,
  },

  /* Approvals Queue Filter & Cards */
  filterPillsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  filterPill: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  filterPillActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  filterPillText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.semibold,
    color: '#64748B',
  },
  filterPillTextActive: {
    color: '#FFFFFF',
    fontWeight: theme.typography.weights.bold,
  },
  sectionHeaderTitle: {
    fontSize: 14,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  queueCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
  },
  queueHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  queueUserWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    marginRight: 8,
  },
  queueAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  queueAvatarText: {
    fontSize: 14,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },
  queueInfoCol: {
    flex: 1,
  },
  queueUserName: {
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  queueDeptText: {
    fontSize: 11,
    color: '#64748B',
  },
  queueTotalPill: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  queueTotalText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
    color: '#2563EB',
  },
  queueMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  queuePeriodText: {
    fontSize: 11,
    color: '#64748B',
  },
  queueBillableText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.bold,
    color: '#059669',
  },
  queueStatusRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  queueLockedText: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: theme.typography.weights.semibold,
  },
  queueActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  rejectBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    gap: 6,
  },
  rejectBtnText: {
    color: '#DC2626',
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
  },
  approveBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#059669',
    gap: 6,
  },
  approveBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
  },

  /* Reports Tab */
  reportFilterCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
  },
  reportDatesRow: {
    flexDirection: 'row',
    gap: 10,
  },
  reportDateCol: {
    flex: 1,
  },
  reportFilterLabel: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#64748B',
    textTransform: 'uppercase',
    marginBottom: 4,
    marginTop: 4,
  },
  reportFilterActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 6,
  },
  clearReportBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  clearReportBtnText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.semibold,
    color: '#475569',
  },
  applyReportBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#2878C7',
  },
  applyReportBtnText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },
  reportMetricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  reportMetricCard: {
    width: '48%',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  reportMetricLabel: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#64748B',
    textTransform: 'uppercase',
  },
  reportMetricValue: {
    fontSize: 18,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
    marginTop: 4,
  },
  reportEmployeeText: {
    fontSize: 11,
    color: '#64748B',
    marginLeft: 19,
  },

  /* Empty & Loading */
  loadingContainer: {
    paddingVertical: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 8,
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
    marginTop: 8,
  },
  emptySubtitle: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 4,
  },
  emptyInlineNote: {
    fontSize: 12,
    color: '#94A3B8',
    fontStyle: 'italic',
    marginBottom: 8,
  },
  emptyAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2878C7',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    marginTop: 12,
    gap: 6,
  },
  emptyAddBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
  },

  /* MODAL STYLES */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  modalBackdropTouchable: {
    flex: 1,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '90%',
  },
  modalDragHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginTop: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  modalHeaderTitleWrap: {
    flex: 1,
    marginRight: 12,
  },
  modalCloseBtn: {
    padding: 4,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  modalSubtitle: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  modalBody: {
    maxHeight: 440,
  },
  modalBodyContent: {
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: theme.typography.weights.bold,
    color: '#334155',
    marginBottom: 6,
    marginTop: 8,
    textTransform: 'uppercase',
  },
  requiredAsterisk: {
    color: '#EF4444',
  },
  fieldHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
    marginTop: 8,
  },
  shortcutText: {
    fontSize: 11,
    color: '#2563EB',
    fontWeight: theme.typography.weights.semibold,
  },
  chipRow: {
    gap: 8,
    paddingVertical: 4,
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
  textInputCenter: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
    textAlign: 'center',
  },
  durationUnitCaption: {
    fontSize: 10,
    color: '#94A3B8',
    textAlign: 'center',
    marginTop: 3,
  },
  durationInputRow: {
    flexDirection: 'row',
    gap: 12,
  },
  durationInputCol: {
    flex: 1,
  },
  textArea: {
    height: 76,
    textAlignVertical: 'top',
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    marginTop: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  toggleLabel: {
    fontSize: 13,
    fontWeight: theme.typography.weights.semibold,
    color: '#0F172A',
  },
  toggleSubtitle: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  toggleSwitch: {
    width: 44,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#CBD5E1',
    padding: 2,
    justifyContent: 'center',
  },
  toggleSwitchActive: {
    backgroundColor: '#059669',
  },
  toggleThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
  },
  toggleThumbActive: {
    alignSelf: 'flex-end',
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingHorizontal: 20,
    paddingTop: 12,
    gap: 10,
    backgroundColor: '#FFFFFF',
  },
  modalCancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 12,
  },
  modalCancelText: {
    fontSize: 13,
    color: '#64748B',
    fontWeight: theme.typography.weights.semibold,
  },
  modalSubmitBtn: {
    backgroundColor: '#2878C7',
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 12,
  },
  modalSubmitText: {
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },

  /* Rejection Center Modal */
  modalOverlayCenter: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  modalCardCenter: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    width: '100%',
    maxWidth: 380,
  },
  rejectModalTitle: {
    fontSize: 16,
    fontWeight: theme.typography.weights.bold,
    color: '#DC2626',
  },
  rejectSummaryBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
    gap: 2,
  },
  rejectSummaryLine: {
    fontSize: 12,
    color: '#64748B',
  },
  rejectSummaryBold: {
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  rejectModalSubtitle: {
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
    color: '#334155',
    marginTop: 10,
  },
  mt8: {
    marginTop: 8,
  },
  rejectModalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 16,
    gap: 10,
  },
  rejectConfirmBtn: {
    backgroundColor: '#DC2626',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
  },
  rejectConfirmText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
  },
});
