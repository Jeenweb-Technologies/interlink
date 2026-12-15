import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Modal,
  Alert,
  Platform,
  RefreshControl,
  Linking,
  Switch,
  KeyboardAvoidingView,
  Dimensions,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Clock,
  Plus,
  X,
  MapPin,
  Video,
  CheckCircle2,
  ListSortDescending,
  CalendarDays,
  Check,
  Trash2,
  Edit2,
  Users,
  FolderKanban,
  CheckSquare,
  Bell,
  Sparkles,
  ExternalLink,
  Repeat,
  Search,
  TriangleExclamationPoint,
  Building,
  Globe,
  Share2,
  ChevronUp,
} from 'lucide-react-native';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { AppHeader } from '../../components/common/AppHeader';
import { NoPermissionView } from '../../components/common/NoPermissionView';
import { DateTimePickerField } from '../../components/common/DateTimePickerField';
import { theme } from '../../constants/theme';
import { useAuthStore } from '../../store/authStore';
import { usePermissionStore } from '../../store/permissionStore';
import {
  getCalendarFeed,
  getCalendars,
  createCalendar,
  deleteCalendar,
  getCalendarShares,
  addCalendarShare,
  removeCalendarShare,
  createCalendarEvent,
  updateCalendarEvent,
  deleteCalendarEvent,
  respondRSVP,
  getEventById,
  checkCalendarAvailability,
  CalendarItem,
  CalendarShareItem,
  CalendarFeedItem,
  CreateEventPayload,
  AttendeeItem,
  AvailabilityResult,
  AvailabilitySuggestedSlot,
} from '../../api/calendarApi';
import { fetchTaskMetadataApi, TaskMetadata } from '../../api/taskApi';
import {
  fetchCompanies,
  fetchDepartments,
  switchCompanyApi,
  CompanyItem,
  DepartmentItem,
} from '../../api/masterApi';
import {
  DEFAULT_CALENDAR_TIMEZONE,
  COMMON_CALENDAR_TIMEZONES,
  loadSavedCalendarTimezone,
  saveCalendarTimezone,
  formatDateStrInTz,
  formatTimeInputInTz,
  formatTimeDisplayInTz,
} from '../../utils/calendarTimezone';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const REMINDER_OPTIONS = [
  { value: '', label: 'No reminder' },
  { value: '0', label: 'At event time' },
  { value: '5', label: '5 mins before' },
  { value: '15', label: '15 mins before' },
  { value: '30', label: '30 mins before' },
  { value: '60', label: '1 hour before' },
  { value: '1440', label: '1 day before' },
];

const RSVP_STATUS_LABEL: Record<string, { label: string; bg: string; text: string }> = {
  accepted: { label: 'Accepted', bg: '#DCFCE7', text: '#15803D' },
  tentative: { label: 'Tentative', bg: '#FEF3C7', text: '#B45309' },
  declined: { label: 'Declined', bg: '#FFE4E6', text: '#BE123C' },
  needs_action: { label: 'Pending', bg: '#F1F5F9', text: '#64748B' },
};

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

type CalendarViewMode = 'month' | 'agenda' | 'day';

interface FilterOption {
  key: string;
  label: string;
  color: string;
  icon: React.ComponentType<{ size?: number; color?: string }>;
}

const MODULE_FILTERS: FilterOption[] = [
  { key: 'all', label: 'All', color: '#17365D', icon: ListSortDescending },
  { key: 'events', label: 'Events', color: '#6366F1', icon: CalendarDays },
  { key: 'meetings', label: 'Meetings', color: '#0284C7', icon: Video },
  { key: 'tasks', label: 'Tasks', color: '#10B981', icon: CheckSquare },
  { key: 'projects', label: 'Projects', color: '#8B5CF6', icon: FolderKanban },
  { key: 'reminders', label: 'Reminders', color: '#F43F5E', icon: Bell },
];

const PRESET_COLORS = [
  '#2878C7', // Blue
  '#6366F1', // Indigo
  '#10B981', // Emerald
  '#F59E0B', // Amber
  '#EF4444', // Red
  '#8B5CF6', // Purple
  '#EC4899', // Pink
  '#06B6D4', // Cyan
];

const CATEGORIES = [
  { id: 'general', label: 'General', color: '#2878C7' },
  { id: 'meeting', label: 'Meeting', color: '#0284C7' },
  { id: 'call', label: 'Call', color: '#6366F1' },
  { id: 'work', label: 'Work', color: '#10B981' },
  { id: 'review', label: 'Review', color: '#F59E0B' },
  { id: 'deadline', label: 'Deadline', color: '#EF4444' },
];

const RECURRENCE_OPTIONS = [
  { id: 'none', label: 'Does not repeat' },
  { id: 'DAILY', label: 'Daily (Every day)' },
  { id: 'WEEKLY', label: 'Weekly (Every week)' },
  { id: 'MONTHLY', label: 'Monthly (Every month)' },
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const SHARE_PERMISSION_OPTIONS: Array<{
  value: 'free_busy_only' | 'view_details' | 'edit' | 'admin';
  label: string;
  shortLabel: string;
  bg: string;
  text: string;
}> = [
  { value: 'free_busy_only', label: 'Free/Busy Only', shortLabel: 'Free/Busy', bg: '#F1F5F9', text: '#475569' },
  { value: 'view_details', label: 'View Details', shortLabel: 'View', bg: '#E0F2FE', text: '#0369A1' },
  { value: 'edit', label: 'Can Edit', shortLabel: 'Can Edit', bg: '#ECFDF5', text: '#047857' },
  { value: 'admin', label: 'Full Admin', shortLabel: 'Admin', bg: '#EEF2FF', text: '#4338CA' },
];

// Format date to YYYY-MM-DD in local or target timezone
const toDateStr = (date: Date, tz?: string): string => {
  if (tz) return formatDateStrInTz(date, tz);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

// Safe date key extraction (YYYY-MM-DD) respecting timezone for timed items
const extractDateKey = (
  isoStr?: string | null,
  tz?: string,
  isAllDay?: boolean
): string => {
  if (!isoStr) return '';
  if (isAllDay || (!isoStr.includes('T') && isoStr.length <= 10)) {
    return isoStr.slice(0, 10);
  }
  if (tz) {
    const tzDate = formatDateStrInTz(isoStr, tz);
    if (tzDate) return tzDate;
  }
  if (isoStr.length >= 10 && isoStr.includes('-')) {
    return isoStr.slice(0, 10);
  }
  try {
    const d = new Date(isoStr);
    return toDateStr(d);
  } catch {
    return '';
  }
};

// Format time from ISO respecting timezone
const formatTimeStr = (isoStr?: string | null, tz?: string): string => {
  if (!isoStr) return '';
  if (tz) return formatTimeDisplayInTz(isoStr, tz);
  try {
    const d = new Date(isoStr);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};

export const CalendarScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();
  const {
    user,
    activeCompanyId,
    activeCompany,
    switchCompany: storeSwitchCompany,
  } = useAuthStore();
  const { hasPermission } = usePermissionStore();
  const canReadCalendar = hasPermission('calendar', 'read');

  // Active Workspace / Company Selection State
  const [companies, setCompanies] = useState<CompanyItem[]>([]);
  const [isCompanyModalOpen, setIsCompanyModalOpen] = useState(false);
  const [currentCompanyId, setCurrentCompanyId] = useState<number>(
    activeCompanyId || user?.company_id || 1
  );

  useEffect(() => {
    if (activeCompanyId && activeCompanyId !== currentCompanyId) {
      setCurrentCompanyId(activeCompanyId);
    }
  }, [activeCompanyId, currentCompanyId]);

  const currentCompanyObj = useMemo(() => {
    return (
      companies.find((c) => c.id === currentCompanyId) ||
      user?.companies?.find((c) => c.id === currentCompanyId) ||
      activeCompany ||
      null
    );
  }, [companies, currentCompanyId, user?.companies, activeCompany]);

  // Route initial params
  const initialOpenCreate = route.params?.openCreateEvent;
  const routeInitialDate = route.params?.initialDate;

  // Timezone State
  const [timezone, setTimezone] = useState<string>(DEFAULT_CALENDAR_TIMEZONE);
  const [isTimezoneModalOpen, setIsTimezoneModalOpen] = useState(false);

  const timezoneOptions = useMemo(() => {
    if (COMMON_CALENDAR_TIMEZONES.some((opt) => opt.value === timezone)) {
      return COMMON_CALENDAR_TIMEZONES;
    }
    return [...COMMON_CALENDAR_TIMEZONES, { value: timezone, label: timezone }];
  }, [timezone]);

  const activeTimezoneLabel = useMemo(() => {
    return timezoneOptions.find((t) => t.value === timezone)?.label || timezone;
  }, [timezoneOptions, timezone]);

  // Active navigation date & view
  const [currentDate, setCurrentDate] = useState<Date>(
    routeInitialDate ? new Date(routeInitialDate) : new Date()
  );
  const [selectedDateStr, setSelectedDateStr] = useState<string>(
    routeInitialDate || toDateStr(new Date(), DEFAULT_CALENDAR_TIMEZONE)
  );
  const [viewMode, setViewMode] = useState<CalendarViewMode>('month');

  // Filters
  const [activeFilter, setActiveFilter] = useState<string>('all');

  // Data state
  const [feedItems, setFeedItems] = useState<CalendarFeedItem[]>([]);
  const [calendars, setCalendars] = useState<CalendarItem[]>([]);
  const [selectedCalendarIds, setSelectedCalendarIds] = useState<number[]>([]);
  const [calendarsLoaded, setCalendarsLoaded] = useState(false);
  const [myCalendarsExpanded, setMyCalendarsExpanded] = useState(true);
  const lastCalWorkspaceRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Share Calendar Modal State
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [calendarToShare, setCalendarToShare] = useState<CalendarItem | null>(null);
  const [calendarShares, setCalendarShares] = useState<CalendarShareItem[]>([]);
  const [loadingShares, setLoadingShares] = useState(false);
  const [shareTargetType, setShareTargetType] = useState<'user' | 'department'>('user');
  const [shareSelectedUserIds, setShareSelectedUserIds] = useState<number[]>([]);
  const [shareDepartmentId, setShareDepartmentId] = useState<number | ''>('');
  const [sharePermissionLevel, setSharePermissionLevel] = useState<
    'free_busy_only' | 'view_details' | 'edit' | 'admin'
  >('free_busy_only');
  const [shareUserSearch, setShareUserSearch] = useState('');
  const [submittingShare, setSubmittingShare] = useState(false);
  const [departmentsList, setDepartmentsList] = useState<DepartmentItem[]>([]);

  // Modals
  const [isEventEditorOpen, setIsEventEditorOpen] = useState(Boolean(initialOpenCreate));
  const [editingEvent, setEditingEvent] = useState<CalendarFeedItem | null>(null);
  const [selectedDetailEvent, setSelectedDetailEvent] = useState<CalendarFeedItem | null>(null);
  const [isAddCalendarOpen, setIsAddCalendarOpen] = useState(false);

  // Event Form State
  const [eventTitle, setEventTitle] = useState('');
  const [eventDescription, setEventDescription] = useState('');
  const [eventLocation, setEventLocation] = useState('');
  const [eventMeetingUrl, setEventMeetingUrl] = useState('');
  const [hasMeeting, setHasMeeting] = useState(false);
  const [eventIsAllDay, setEventIsAllDay] = useState(false);
  const [eventStartDate, setEventStartDate] = useState(selectedDateStr);
  const [eventStartTime, setEventStartTime] = useState('09:00');
  const [eventEndDate, setEventEndDate] = useState(selectedDateStr);
  const [eventEndTime, setEventEndTime] = useState('10:00');
  const [eventCategory, setEventCategory] = useState('general');
  const [eventColor, setEventColor] = useState('#2878C7');
  const [eventCalendarId, setEventCalendarId] = useState<number | undefined>(undefined);
  const [eventRecurrence, setEventRecurrence] = useState<'none' | 'DAILY' | 'WEEKLY' | 'MONTHLY'>('none');
  const [reminderMinutesBefore, setReminderMinutesBefore] = useState<string>('15');
  const [eventAttendees, setEventAttendees] = useState<AttendeeItem[]>([]);
  const [participantUsers, setParticipantUsers] = useState<TaskMetadata['users']>([]);
  const [participantDropdownOpen, setParticipantDropdownOpen] = useState(false);
  const [participantSearch, setParticipantSearch] = useState('');
  const [checkingAvailability, setCheckingAvailability] = useState(false);
  const [availabilityResult, setAvailabilityResult] = useState<AvailabilityResult | null>(null);
  const [savingEvent, setSavingEvent] = useState(false);

  // Dropdown states in Create New Event modal
  const [isCalendarDropdownOpen, setIsCalendarDropdownOpen] = useState(false);
  const [isRecurrenceDropdownOpen, setIsRecurrenceDropdownOpen] = useState(false);
  const [isReminderDropdownOpen, setIsReminderDropdownOpen] = useState(false);

  // Inline Add Calendar inside Calendar Dropdown
  const [showInlineAddCalendar, setShowInlineAddCalendar] = useState(false);
  const [inlineCalendarName, setInlineCalendarName] = useState('');
  const [inlineCalendarColor, setInlineCalendarColor] = useState('#2878C7');
  const [inlineCreatingCalendar, setInlineCreatingCalendar] = useState(false);

  // Add Calendar Form State
  const [newCalendarName, setNewCalendarName] = useState('');
  const [newCalendarColor, setNewCalendarColor] = useState('#2878C7');
  const [creatingCalendar, setCreatingCalendar] = useState(false);

  // Compute start and end date for current month range (with 8 days buffer)
  const queryDateRange = useMemo(() => {
    const y = currentDate.getFullYear();
    const m = currentDate.getMonth();
    const firstDay = new Date(y, m, 1);
    const lastDay = new Date(y, m + 1, 0);

    const start = new Date(firstDay.getTime() - 8 * 24 * 60 * 60 * 1000);
    const end = new Date(lastDay.getTime() + 8 * 24 * 60 * 60 * 1000);

    return {
      startDate: formatDateStrInTz(start, timezone),
      endDate: formatDateStrInTz(end, timezone),
    };
  }, [currentDate, timezone]);

  // Load saved timezone preference on mount
  useEffect(() => {
    loadSavedCalendarTimezone().then((tz) => {
      setTimezone(tz);
      if (!routeInitialDate) {
        setSelectedDateStr(formatDateStrInTz(new Date(), tz));
      }
    });
  }, [routeInitialDate]);

  // Load Calendars
  const loadCalendars = useCallback(async () => {
    try {
      const res = await getCalendars();
      if (res.success && Array.isArray(res.data)) {
        const list = res.data;
        setCalendars(list);
        if (lastCalWorkspaceRef.current !== currentCompanyId) {
          lastCalWorkspaceRef.current = currentCompanyId;
          setSelectedCalendarIds(list.map((c) => c.id));
        } else {
          setSelectedCalendarIds((prev) => {
            const validPrev = prev.filter((id) => list.some((c) => c.id === id));
            const newIds = list
              .filter((c) => !prev.includes(c.id))
              .map((c) => c.id);
            if (prev.length === 0 && !calendarsLoaded) {
              return list.map((c) => c.id);
            }
            return validPrev.length === 0 && newIds.length === 0 ? [] : [...validPrev, ...newIds.filter((id) => !validPrev.includes(id))];
          });
        }
        setCalendarsLoaded(true);

        if (list.length > 0) {
          const existsInWorkspace = list.some((c) => c.id === eventCalendarId);
          if (!eventCalendarId || !existsInWorkspace) {
            const def = list.find((c) => Boolean(c.is_default)) || list[0];
            setEventCalendarId(def.id);
          }
        } else {
          setEventCalendarId(undefined);
        }
      }
    } catch (err) {
      console.error('Error fetching calendars:', err);
    } finally {
      setCalendarsLoaded(true);
    }
  }, [eventCalendarId, currentCompanyId, calendarsLoaded]);

  // Load Feed
  const loadFeed = useCallback(async () => {
    if (!calendarsLoaded) return;
    try {
      setLoading(true);
      const res = await getCalendarFeed({
        startDate: queryDateRange.startDate,
        endDate: queryDateRange.endDate,
        includeEvents: activeFilter === 'all' || activeFilter === 'events',
        includeMeetings: activeFilter === 'all' || activeFilter === 'meetings',
        includeTasks: activeFilter === 'all' || activeFilter === 'tasks',
        includeProjects: activeFilter === 'all' || activeFilter === 'projects',
        includeReminders: activeFilter === 'all' || activeFilter === 'reminders',
        calendarIds: selectedCalendarIds.join(','),
      });

      if (res.success && Array.isArray(res.data)) {
        setFeedItems(res.data);
      } else {
        setFeedItems([]);
      }
    } catch (err) {
      console.error('Error fetching calendar feed:', err);
      setFeedItems([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [queryDateRange, activeFilter, currentCompanyId, calendarsLoaded, selectedCalendarIds]);

  useEffect(() => {
    if (!canReadCalendar) return;
    fetchCompanies()
      .then((compRes) => {
        if (compRes?.success && Array.isArray((compRes as any).companies)) {
          setCompanies((compRes as any).companies);
        } else if (compRes?.success && Array.isArray((compRes as any).data)) {
          setCompanies((compRes as any).data);
        } else if (Array.isArray(compRes)) {
          setCompanies(compRes as any);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!canReadCalendar) return;
    loadCalendars();
    fetchTaskMetadataApi(currentCompanyId)
      .then((res) => {
        if (res.success && Array.isArray(res.data?.users)) {
          setParticipantUsers(res.data.users);
        }
        const metaDepts = (res.data as any)?.departments;
        if (Array.isArray(metaDepts) && metaDepts.length > 0) {
          setDepartmentsList(metaDepts);
        } else {
          fetchDepartments(false, currentCompanyId)
            .then((dRes) => {
              if (dRes.success && Array.isArray(dRes.data)) {
                setDepartmentsList(dRes.data);
              }
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
  }, [loadCalendars, currentCompanyId, canReadCalendar]);

  useEffect(() => {
    if (!canReadCalendar) return;
    loadFeed();
  }, [loadFeed, canReadCalendar]);

  const onRefresh = () => {
    setRefreshing(true);
    loadCalendars();
    loadFeed();
  };

  const handleSelectCompany = async (comp: CompanyItem) => {
    try {
      setIsCompanyModalOpen(false);
      await switchCompanyApi(comp.id).catch(() => null);
      await storeSwitchCompany(comp.id).catch(() => null);
      setCurrentCompanyId(comp.id);
    } catch (err) {
      console.error('Failed to switch workspace in calendar screen:', err);
    }
  };

  // Month navigation
  const handlePrevMonth = () => {
    const d = new Date(currentDate);
    d.setMonth(d.getMonth() - 1);
    setCurrentDate(d);
  };

  const handleNextMonth = () => {
    const d = new Date(currentDate);
    d.setMonth(d.getMonth() + 1);
    setCurrentDate(d);
  };

  const handleGoToday = () => {
    const today = new Date();
    setCurrentDate(today);
    setSelectedDateStr(formatDateStrInTz(today, timezone));
  };

  const handleSelectTimezone = async (tz: string) => {
    setTimezone(tz);
    setIsTimezoneModalOpen(false);
    await saveCalendarTimezone(tz);
  };

  const toggleCalendarSelection = (calId: number) => {
    setSelectedCalendarIds((prev) =>
      prev.includes(calId) ? prev.filter((id) => id !== calId) : [...prev, calId]
    );
  };

  const ownedCalendars = useMemo(
    () => calendars.filter((c) => !user?.id || Number(c.owner_id) === Number(user.id)),
    [calendars, user?.id]
  );

  const sharedCalendars = useMemo(
    () => calendars.filter((c) => Boolean(user?.id) && Number(c.owner_id) !== Number(user?.id)),
    [calendars, user?.id]
  );

  const handleDeleteCalendar = (cal: CalendarItem) => {
    Alert.alert(
      'Delete Calendar',
      `Delete calendar "${cal.name}"? Events inside it will also be removed.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await deleteCalendar(cal.id);
              if (res.success) {
                setCalendars((prev) => prev.filter((item) => item.id !== cal.id));
                setSelectedCalendarIds((prev) => prev.filter((id) => id !== cal.id));
                Alert.alert('Deleted', 'Calendar deleted');
              } else {
                Alert.alert('Error', res.message || 'Failed to delete calendar');
              }
            } catch (err: any) {
              Alert.alert('Error', err?.message || 'Failed to delete calendar');
            }
          },
        },
      ]
    );
  };

  const handleOpenShareModal = async (cal: CalendarItem) => {
    setCalendarToShare(cal);
    setShareTargetType('user');
    setShareSelectedUserIds([]);
    setShareDepartmentId('');
    setSharePermissionLevel('free_busy_only');
    setShareUserSearch('');
    setIsShareModalOpen(true);
    setLoadingShares(true);
    try {
      const res = await getCalendarShares(cal.id);
      if (res.success && Array.isArray(res.data)) {
        setCalendarShares(res.data);
      } else {
        setCalendarShares([]);
      }
    } catch {
      setCalendarShares([]);
      Alert.alert('Error', 'Failed to load calendar shares');
    } finally {
      setLoadingShares(false);
    }
  };

  const handleAddCalendarShares = async () => {
    if (!calendarToShare) return;
    if (shareTargetType === 'user') {
      if (shareSelectedUserIds.length === 0) {
        Alert.alert('Required', 'Please select at least one colleague.');
        return;
      }
      setSubmittingShare(true);
      try {
        await Promise.all(
          shareSelectedUserIds.map((uid) =>
            addCalendarShare(calendarToShare.id, {
              sharedWithUserId: uid,
              permissionLevel: sharePermissionLevel,
            })
          )
        );
        setShareSelectedUserIds([]);
        const res = await getCalendarShares(calendarToShare.id);
        setCalendarShares(res.success && Array.isArray(res.data) ? res.data : []);
        Alert.alert(
          'Shared',
          shareSelectedUserIds.length === 1
            ? 'Calendar shared with colleague!'
            : `Calendar shared with ${shareSelectedUserIds.length} colleagues!`
        );
      } catch (err: any) {
        Alert.alert('Error', err?.message || 'Failed to share calendar');
      } finally {
        setSubmittingShare(false);
      }
    } else {
      if (!shareDepartmentId) {
        Alert.alert('Required', 'Please select a department.');
        return;
      }
      setSubmittingShare(true);
      try {
        await addCalendarShare(calendarToShare.id, {
          sharedWithDepartmentId: Number(shareDepartmentId),
          permissionLevel: sharePermissionLevel,
        });
        setShareDepartmentId('');
        const res = await getCalendarShares(calendarToShare.id);
        setCalendarShares(res.success && Array.isArray(res.data) ? res.data : []);
        Alert.alert('Shared', 'Calendar shared with department!');
      } catch (err: any) {
        Alert.alert('Error', err?.message || 'Failed to share calendar');
      } finally {
        setSubmittingShare(false);
      }
    }
  };

  const handleChangeSharePermission = async (
    share: CalendarShareItem,
    nextPerm: 'free_busy_only' | 'view_details' | 'edit' | 'admin'
  ) => {
    if (!calendarToShare) return;
    try {
      const res = await addCalendarShare(calendarToShare.id, {
        sharedWithUserId: share.shared_with_user_id || null,
        sharedWithDepartmentId: share.shared_with_department_id || null,
        permissionLevel: nextPerm,
      });
      if (res.success) {
        setCalendarShares((prev) =>
          prev.map((s) => (s.id === share.id ? { ...s, permission_level: nextPerm } : s))
        );
      }
    } catch {
      Alert.alert('Error', 'Failed to update permission');
    }
  };

  const handleRevokeShare = async (shareId: number) => {
    if (!calendarToShare) return;
    try {
      const res = await removeCalendarShare(calendarToShare.id, shareId);
      if (res.success) {
        setCalendarShares((prev) => prev.filter((s) => s.id !== shareId));
      } else {
        Alert.alert('Error', res.message || 'Failed to revoke share');
      }
    } catch {
      Alert.alert('Error', 'Failed to revoke share');
    }
  };

  // Month Grid Calculation
  const monthGridData = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

    const firstDayIndex = new Date(year, month, 1).getDay(); // 0 is Sun
    const totalDaysInMonth = new Date(year, month + 1, 0).getDate();
    const prevMonthDays = new Date(year, month, 0).getDate();

    const cells: Array<{
      dateStr: string;
      dayNumber: number;
      isCurrentMonth: boolean;
      isToday: boolean;
      isSelected: boolean;
      items: CalendarFeedItem[];
    }> = [];

    const todayStr = formatDateStrInTz(new Date(), timezone);

    // Previous month padding
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const dayNum = prevMonthDays - i;
      const prevDate = new Date(year, month - 1, dayNum);
      const dStr = toDateStr(prevDate);
      cells.push({
        dateStr: dStr,
        dayNumber: dayNum,
        isCurrentMonth: false,
        isToday: dStr === todayStr,
        isSelected: dStr === selectedDateStr,
        items: feedItems.filter(
          (item) => extractDateKey(item.startTime, timezone, item.isAllDay) === dStr
        ),
      });
    }

    // Current month days
    for (let d = 1; d <= totalDaysInMonth; d++) {
      const curDate = new Date(year, month, d);
      const dStr = toDateStr(curDate);
      cells.push({
        dateStr: dStr,
        dayNumber: d,
        isCurrentMonth: true,
        isToday: dStr === todayStr,
        isSelected: dStr === selectedDateStr,
        items: feedItems.filter(
          (item) => extractDateKey(item.startTime, timezone, item.isAllDay) === dStr
        ),
      });
    }

    // Next month padding to complete 35 or 42 grid cells
    const remaining = (7 - (cells.length % 7)) % 7;
    for (let i = 1; i <= remaining; i++) {
      const nextDate = new Date(year, month + 1, i);
      const dStr = toDateStr(nextDate);
      cells.push({
        dateStr: dStr,
        dayNumber: i,
        isCurrentMonth: false,
        isToday: dStr === todayStr,
        isSelected: dStr === selectedDateStr,
        items: feedItems.filter(
          (item) => extractDateKey(item.startTime, timezone, item.isAllDay) === dStr
        ),
      });
    }

    return cells;
  }, [currentDate, selectedDateStr, feedItems, timezone]);

  // Selected Day's Items
  const selectedDayItems = useMemo(() => {
    return feedItems.filter(
      (item) => extractDateKey(item.startTime, timezone, item.isAllDay) === selectedDateStr
    );
  }, [feedItems, selectedDateStr, timezone]);

  // Agenda list (all items sorted by date)
  const agendaSortedItems = useMemo(() => {
    return [...feedItems].sort(
      (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime()
    );
  }, [feedItems]);

  // Quick Date Shortcut Picker
  const handleQuickDateShortcut = (preset: 'today' | 'tomorrow' | 'nextWeek') => {
    const target = new Date();
    if (preset === 'tomorrow') {
      target.setDate(target.getDate() + 1);
    } else if (preset === 'nextWeek') {
      target.setDate(target.getDate() + 7);
    }
    const dStr = toDateStr(target);
    setEventStartDate(dStr);
    setEventEndDate(dStr);
  };

  // Inline Create Calendar inside Dropdown
  const handleInlineCreateCalendar = async () => {
    if (!inlineCalendarName.trim()) {
      Alert.alert('Required', 'Please enter a calendar name.');
      return;
    }
    try {
      setInlineCreatingCalendar(true);
      const res = await createCalendar({
        name: inlineCalendarName.trim(),
        color: inlineCalendarColor,
        timezone,
      });
      if (res.success && res.data) {
        const newCalId = res.data.id;
        setSelectedCalendarIds((prev) => (prev.includes(newCalId) ? prev : [...prev, newCalId]));
        await loadCalendars();
        setEventCalendarId(newCalId);
        setInlineCalendarName('');
        setShowInlineAddCalendar(false);
        setIsCalendarDropdownOpen(false);
        Alert.alert('Success', `Calendar "${res.data.name}" created and selected!`);
      } else {
        Alert.alert('Error', res.message || 'Could not create calendar.');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not create calendar.');
    } finally {
      setInlineCreatingCalendar(false);
    }
  };

  // Open Event Editor for Create
  const handleOpenCreateEvent = (datePreset?: string) => {
    const targetDate = datePreset || selectedDateStr || toDateStr(new Date());
    setEditingEvent(null);
    setEventTitle('');
    setEventDescription('');
    setEventLocation('');
    setEventMeetingUrl('');
    setHasMeeting(false);
    setEventIsAllDay(false);
    setEventStartDate(targetDate);
    setEventStartTime('09:00');
    setEventEndDate(targetDate);
    setEventEndTime('10:00');
    setEventCategory('general');
    setEventColor('#2878C7');
    setEventRecurrence('none');
    setReminderMinutesBefore('15');
    setEventAttendees(
      user?.id
        ? [
            {
              user_id: user.id,
              user_name: user.name || user.username || 'Organizer',
              user_email: user.email || null,
              guest_name: user.name || user.username || 'Organizer',
              is_organizer: true,
              rsvp_status: 'accepted',
            },
          ]
        : []
    );
    setParticipantSearch('');
    setParticipantDropdownOpen(false);
    setAvailabilityResult(null);
    setIsCalendarDropdownOpen(false);
    setIsRecurrenceDropdownOpen(false);
    setIsReminderDropdownOpen(false);
    setShowInlineAddCalendar(false);
    setInlineCalendarName('');
    if (calendars.length > 0) {
      const def = calendars.find((c) => Boolean(c.is_default)) || calendars[0];
      setEventCalendarId(def.id);
    }
    setIsEventEditorOpen(true);
  };

  // Open Event Editor for Edit
  const handleOpenEditEvent = (item: CalendarFeedItem) => {
    setEditingEvent(item);
    setEventTitle(item.title);
    setEventDescription(item.description || '');
    setEventLocation(item.location || '');
    setEventMeetingUrl(item.meetingUrl || '');
    setHasMeeting(Boolean(item.meetingUrl));
    setEventIsAllDay(Boolean(item.isAllDay));

    const sKey = extractDateKey(item.startTime, timezone, item.isAllDay) || selectedDateStr;
    const eKey = extractDateKey(item.endTime, timezone, item.isAllDay) || sKey;
    setEventStartDate(sKey);
    setEventEndDate(eKey);

    setEventStartTime(item.isAllDay ? '09:00' : formatTimeInputInTz(item.startTime, timezone) || '09:00');
    setEventEndTime(item.isAllDay ? '10:00' : formatTimeInputInTz(item.endTime, timezone) || '10:00');

    setEventCategory(item.category || 'general');
    setEventColor(item.color || '#2878C7');
    setEventCalendarId(item.calendarId);

    const remMins = item.metadata?.reminderMinutesBefore ?? (item as any).reminder_minutes_before;
    setReminderMinutesBefore(
      remMins === null || remMins === undefined ? '' : String(remMins)
    );

    let freq: 'none' | 'DAILY' | 'WEEKLY' | 'MONTHLY' = 'none';
    const rawRule = (item as any).recurrence_rule || (item as any).recurrenceRule;
    if (rawRule) {
      if (typeof rawRule === 'string') {
        try {
          const parsed = JSON.parse(rawRule);
          if (parsed?.freq) freq = parsed.freq;
        } catch {
          freq = 'WEEKLY';
        }
      } else if (typeof rawRule === 'object' && rawRule.freq) {
        freq = rawRule.freq;
      }
    } else if ((item as any).is_recurring || (item as any).isRecurring) {
      freq = 'WEEKLY';
    }
    setEventRecurrence(freq);

    const atts = (item.attendees || []).map((a) => ({
      user_id: a.user_id,
      user_name: a.user_name,
      user_email: a.user_email,
      guest_email: a.guest_email,
      guest_name: a.guest_name || a.user_name || a.guest_email || '',
      is_organizer: Boolean(a.is_organizer),
      rsvp_status: a.rsvp_status || 'needs_action',
    }));
    setEventAttendees(atts);
    setParticipantSearch('');
    setParticipantDropdownOpen(false);
    setAvailabilityResult(null);

    setIsCalendarDropdownOpen(false);
    setIsRecurrenceDropdownOpen(false);
    setIsReminderDropdownOpen(false);
    setShowInlineAddCalendar(false);

    setSelectedDetailEvent(null);
    setIsEventEditorOpen(true);

    if (item.sourceType === 'event' && item.sourceId && (!item.attendees || item.attendees.length === 0)) {
      getEventById(item.sourceId)
        .then((res) => {
          if (res.success && res.data) {
            const fullEvt: any = res.data;
            if (Array.isArray(fullEvt.attendees)) {
              setEventAttendees(fullEvt.attendees);
            }
            if (fullEvt.reminder_minutes_before !== undefined) {
              setReminderMinutesBefore(
                fullEvt.reminder_minutes_before === null
                  ? ''
                  : String(fullEvt.reminder_minutes_before)
              );
            }
          }
        })
        .catch(() => {});
    }
  };

  // Save Event (Create or Update)
  const handleSaveEvent = async () => {
    if (!eventTitle.trim()) {
      Alert.alert('Required', 'Please enter an event title.');
      return;
    }

    try {
      setSavingEvent(true);

      const startDateTimeStr = `${eventStartDate} ${eventIsAllDay ? '00:00:00' : `${eventStartTime}:00`}`;
      const endDateTimeStr = `${eventEndDate} ${eventIsAllDay ? '23:59:59' : `${eventEndTime}:00`}`;

      let finalMeetingUrl: string | undefined = undefined;
      if (hasMeeting) {
        finalMeetingUrl = eventMeetingUrl.trim() || `/meetings/join/room-${Math.random().toString(36).substring(2, 9)}`;
      }

      const payload: CreateEventPayload = {
        calendar_id: eventCalendarId,
        title: eventTitle.trim(),
        description: eventDescription.trim() || undefined,
        location: eventLocation.trim() || undefined,
        meeting_url: finalMeetingUrl,
        is_all_day: eventIsAllDay,
        start_time: startDateTimeStr,
        end_time: endDateTimeStr,
        timezone,
        category: eventCategory,
        color_override: eventColor,
        is_recurring: eventRecurrence !== 'none',
        recurrence_rule: eventRecurrence !== 'none' ? JSON.stringify({ freq: eventRecurrence }) : undefined,
        reminder_minutes_before:
          reminderMinutesBefore === '' ? null : Number(reminderMinutesBefore),
        attendees: eventAttendees,
      };

      if (editingEvent && editingEvent.sourceType === 'event') {
        const res = await updateCalendarEvent(editingEvent.sourceId, payload);
        if (res.success) {
          Alert.alert('Success', 'Event updated successfully');
          setIsEventEditorOpen(false);
          loadFeed();
        } else {
          Alert.alert('Error', res.message || 'Failed to update event');
        }
      } else {
        const res = await createCalendarEvent(payload);
        if (res.success) {
          Alert.alert('Success', 'Event created successfully');
          setIsEventEditorOpen(false);
          loadFeed();
        } else {
          Alert.alert('Error', res.message || 'Failed to create event');
        }
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not save event.');
    } finally {
      setSavingEvent(false);
    }
  };

  // Delete Event
  const handleDeleteEvent = (item: CalendarFeedItem) => {
    Alert.alert(
      'Delete Event',
      `Are you sure you want to delete "${item.title}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await deleteCalendarEvent(item.sourceId);
              if (res.success) {
                Alert.alert('Deleted', 'Event was deleted');
                setSelectedDetailEvent(null);
                loadFeed();
              } else {
                Alert.alert('Error', res.message || 'Could not delete event');
              }
            } catch {
              Alert.alert('Error', 'Failed to delete event');
            }
          },
        },
      ]
    );
  };

  // Respond to RSVP
  const handleRSVP = async (item: CalendarFeedItem, status: 'accepted' | 'declined' | 'tentative') => {
    try {
      const res = await respondRSVP(item.sourceId, status);
      if (res.success) {
        Alert.alert('RSVP Sent', `You responded: ${status.toUpperCase()}`);
        loadFeed();
        setSelectedDetailEvent(null);
      } else {
        Alert.alert('Notice', res.message || 'Could not record RSVP');
      }
    } catch {
      Alert.alert('Notice', 'Failed to submit RSVP');
    }
  };

  // Create Calendar
  const handleCreateNewCalendar = async () => {
    if (!newCalendarName.trim()) {
      Alert.alert('Required', 'Please enter a calendar name');
      return;
    }
    try {
      setCreatingCalendar(true);
      const res = await createCalendar({
        name: newCalendarName.trim(),
        color: newCalendarColor,
        type: 'personal',
        timezone,
      });
      if (res.success) {
        if (res.data?.id) {
          const newId = res.data.id;
          setSelectedCalendarIds((prev) => (prev.includes(newId) ? prev : [...prev, newId]));
        }
        Alert.alert('Success', 'New calendar created!');
        setNewCalendarName('');
        setIsAddCalendarOpen(false);
        loadCalendars();
      } else {
        Alert.alert('Error', res.message || 'Failed to create calendar');
      }
    } catch {
      Alert.alert('Error', 'Could not create calendar');
    } finally {
      setCreatingCalendar(false);
    }
  };

  // Toggle Workspace Participant in Attendees & RSVP
  const handleToggleParticipantUser = (u: TaskMetadata['users'][number]) => {
    const uid = Number(u.id);
    const isOrganizer = eventAttendees.some((a) => a.is_organizer && Number(a.user_id) === uid);
    if (isOrganizer) return;

    const exists = eventAttendees.some((a) => Number(a.user_id) === uid);
    if (exists) {
      setEventAttendees((prev) => prev.filter((a) => Number(a.user_id) !== uid));
    } else {
      setEventAttendees((prev) => [
        ...prev,
        {
          user_id: uid,
          user_name: u.name,
          user_email: u.email,
          guest_name: u.name,
          guest_email: u.email,
          is_organizer: false,
          rsvp_status: 'needs_action',
        },
      ]);
    }
    setAvailabilityResult(null);
  };

  // Invite External Guest Email inside Attendees & RSVP
  const handleAddExternalAttendee = () => {
    const val = participantSearch.trim();
    if (!EMAIL_REGEX.test(val)) return;
    const lower = val.toLowerCase();
    const alreadyAdded = eventAttendees.some(
      (a) =>
        (a.user_email || '').toLowerCase() === lower ||
        (a.guest_email || '').toLowerCase() === lower
    );
    if (alreadyAdded) return;
    setEventAttendees((prev) => [
      ...prev,
      {
        user_id: null,
        guest_email: val,
        guest_name: val,
        is_organizer: false,
        rsvp_status: 'needs_action',
      },
    ]);
    setParticipantSearch('');
    setAvailabilityResult(null);
  };

  const handleRemoveAttendee = (index: number) => {
    const target = eventAttendees[index];
    if (target?.is_organizer) return;
    setEventAttendees((prev) => prev.filter((_, i) => i !== index));
    setAvailabilityResult(null);
  };

  // Check Live Availability & Scheduling Conflicts
  const handleCheckConflicts = async () => {
    const userIds = eventAttendees
      .map((a) => (a.user_id ? Number(a.user_id) : null))
      .filter((id): id is number => Boolean(id));

    if (userIds.length === 0) {
      Alert.alert(
        'Check Conflicts',
        'Select participants with workspace accounts to check live calendar conflicts.'
      );
      return;
    }

    const startISO = `${eventStartDate}T${eventIsAllDay ? '00:00' : eventStartTime}:00.000Z`;
    const endISO = `${eventEndDate}T${eventIsAllDay ? '23:59' : eventEndTime}:00.000Z`;

    try {
      setCheckingAvailability(true);
      const res = await checkCalendarAvailability({
        attendeeUserIds: userIds,
        startTime: startISO,
        endTime: endISO,
      });
      if (res.success && res.data) {
        setAvailabilityResult(res.data);
      } else {
        Alert.alert('Notice', res.message || 'Could not check participant availability.');
      }
    } catch {
      Alert.alert('Error', 'Failed to check participant availability.');
    } finally {
      setCheckingAvailability(false);
    }
  };

  const handleApplySuggestedSlot = (slot: AvailabilitySuggestedSlot) => {
    const s = new Date(slot.startTime);
    const e = new Date(slot.endTime);
    if (!isNaN(s.getTime()) && !isNaN(e.getTime())) {
      setEventStartDate(formatDateStrInTz(s, timezone));
      setEventStartTime(formatTimeInputInTz(s, timezone));
      setEventEndDate(formatDateStrInTz(e, timezone));
      setEventEndTime(formatTimeInputInTz(e, timezone));
      setAvailabilityResult(null);
      Alert.alert('Slot Applied', `Updated time slot: ${slot.label}`);
    }
  };

  const filteredParticipantUsers = useMemo(() => {
    const q = participantSearch.trim().toLowerCase();
    if (!q) return participantUsers;
    return participantUsers.filter(
      (u) =>
        (u.name || '').toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.role || '').toLowerCase().includes(q)
    );
  }, [participantUsers, participantSearch]);

  const canInviteExternalEmail = useMemo(() => {
    const q = participantSearch.trim();
    if (!EMAIL_REGEX.test(q)) return false;
    const lower = q.toLowerCase();
    const matchesUser = participantUsers.some((u) => (u.email || '').toLowerCase() === lower);
    const alreadyGuest = eventAttendees.some(
      (a) => !a.user_id && (a.guest_email || '').toLowerCase() === lower
    );
    return !matchesUser && !alreadyGuest;
  }, [participantSearch, participantUsers, eventAttendees]);

  // Month Display Name
  const monthDisplayTitle = currentDate.toLocaleString('default', {
    month: 'long',
    year: 'numeric',
  });

  // Helper for source badges
  const getSourceBadge = (sourceType: string) => {
    switch (sourceType) {
      case 'meeting':
        return { label: 'MEETING', bg: '#E0F2FE', text: '#0284C7' };
      case 'task':
        return { label: 'TASK', bg: '#DCFCE7', text: '#15803D' };
      case 'project':
        return { label: 'PROJECT', bg: '#EDE9FE', text: '#7C3AED' };
      case 'reminder':
        return { label: 'REMINDER', bg: '#FFE4E6', text: '#E11D48' };
      default:
        return { label: 'EVENT', bg: '#EEF2FF', text: '#4F46E5' };
    }
  };

  if (!canReadCalendar) {
    return (
      <NoPermissionView
        moduleName="Calendar & Schedule"
        headerTitle="Calendar"
        onBackPress={() => navigation.goBack()}
      />
    );
  }

  return (
    <ScreenWrapper
      dark={false}
      edges={['left', 'right']}
      statusBarStyle="light-content"
    >
      {/* ────────────────────────────────────────────────────────
          HEADER
      ──────────────────────────────────────────────────────── */}
      <AppHeader
        title="Calendar"
        showBack={true}
        onBackPress={() => navigation.goBack()}
        backgroundColor={theme.colors.primary}
        curveRadius={65}
        rightElement={
          <TouchableOpacity
            style={styles.headerAddBtn}
            onPress={() => handleOpenCreateEvent()}
            activeOpacity={0.8}
            accessibilityLabel="Create New Event"
          >
            <Plus size={18} color="#FFFFFF" strokeWidth={2.5} />
          </TouchableOpacity>
        }
      />

      {/* Active Workspace / Company Context Banner with Switcher */}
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

      <ScrollView
        style={styles.mainContainer}
        contentContainerStyle={styles.mainScrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={['#17365D']}
            tintColor="#17365D"
          />
        }
      >
        {/* ────────────────────────────────────────────────────────
            MODULE FILTERS BAR (ALL, EVENTS, MEETINGS, TASKS...)
        ──────────────────────────────────────────────────────── */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.moduleFiltersContent}
          style={styles.moduleFiltersScroll}
        >
          {MODULE_FILTERS.map((f) => {
            const isActive = activeFilter === f.key;
            const IconComp = f.icon;

            return (
              <TouchableOpacity
                key={f.key}
                style={[
                  styles.filterChip,
                  isActive && { backgroundColor: f.color, borderColor: f.color },
                ]}
                activeOpacity={0.75}
                onPress={() => setActiveFilter(f.key)}
              >
                <IconComp size={13} color={isActive ? '#FFFFFF' : f.color} />
                <Text
                  style={[
                    styles.filterChipText,
                    isActive && styles.filterChipTextActive,
                  ]}
                >
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* ────────────────────────────────────────────────────────
            TIMEZONE DROPDOWN & MY CALENDARS (+)
        ──────────────────────────────────────────────────────── */}
        <TouchableOpacity
          style={styles.timezoneBar}
          activeOpacity={0.8}
          onPress={() => setIsTimezoneModalOpen(true)}
        >
          <View style={styles.timezoneBarLeft}>
            <Globe size={15} color="#2878C7" />
            <Text style={styles.timezoneBarLabel}>Timezone:</Text>
            <Text style={styles.timezoneBarValue} numberOfLines={1}>
              {activeTimezoneLabel}
            </Text>
          </View>
          <ChevronDown size={16} color="#64748B" />
        </TouchableOpacity>

        <View style={styles.myCalendarsCard}>
          <View style={styles.myCalendarsHeader}>
            <TouchableOpacity
              style={styles.myCalendarsToggleBtn}
              activeOpacity={0.75}
              onPress={() => setMyCalendarsExpanded((prev) => !prev)}
            >
              <Text style={styles.myCalendarsTitle}>MY CALENDARS</Text>
              <View style={styles.myCalendarsCountBadge}>
                <Text style={styles.myCalendarsCountText}>{ownedCalendars.length}</Text>
              </View>
              {myCalendarsExpanded ? (
                <ChevronUp size={15} color="#64748B" />
              ) : (
                <ChevronDown size={15} color="#64748B" />
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.myCalendarsAddBtn}
              activeOpacity={0.75}
              onPress={() => setIsAddCalendarOpen(true)}
              accessibilityLabel="Add Calendar"
            >
              <Plus size={16} color="#17365D" strokeWidth={2.5} />
            </TouchableOpacity>
          </View>

          {myCalendarsExpanded && (
            <View style={styles.myCalendarsList}>
              {ownedCalendars.length === 0 ? (
                <Text style={styles.myCalendarsEmptyText}>
                  No personal calendars yet. Tap + to create one.
                </Text>
              ) : (
                ownedCalendars.map((c) => {
                  const isChecked = selectedCalendarIds.includes(c.id);
                  const canDelete = !c.is_default && Number(c.owner_id) === Number(user?.id);
                  return (
                    <View key={c.id} style={styles.myCalendarRow}>
                      <TouchableOpacity
                        style={styles.myCalendarRowLeft}
                        activeOpacity={0.75}
                        onPress={() => toggleCalendarSelection(c.id)}
                      >
                        <View
                          style={[
                            styles.calCheckbox,
                            isChecked && styles.calCheckboxChecked,
                          ]}
                        >
                          {isChecked && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                        </View>
                        <View
                          style={[
                            styles.calColorDot,
                            { backgroundColor: c.color || '#2878C7' },
                          ]}
                        />
                        <Text style={styles.calNameText} numberOfLines={1}>
                          {c.name}
                          {c.is_default ? ' (Default)' : ''}
                        </Text>
                      </TouchableOpacity>

                      <View style={styles.myCalendarRowActions}>
                        <TouchableOpacity
                          style={styles.calRowActionBtn}
                          onPress={() => handleOpenShareModal(c)}
                          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                          accessibilityLabel={`Share ${c.name}`}
                        >
                          <Share2 size={14} color="#64748B" />
                        </TouchableOpacity>
                        {canDelete && (
                          <TouchableOpacity
                            style={styles.calRowActionBtn}
                            onPress={() => handleDeleteCalendar(c)}
                            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                            accessibilityLabel={`Delete ${c.name}`}
                          >
                            <Trash2 size={14} color="#EF4444" />
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>
                  );
                })
              )}

              {sharedCalendars.length > 0 && (
                <View style={styles.sharedCalSection}>
                  <View style={styles.sharedCalHeaderRow}>
                    <Text style={styles.myCalendarsTitle}>SHARED CALENDARS</Text>
                    <Text style={styles.sharedCalCountText}>{sharedCalendars.length}</Text>
                  </View>

                  {sharedCalendars.map((c) => {
                    const isChecked = selectedCalendarIds.includes(c.id);
                    const permMeta =
                      SHARE_PERMISSION_OPTIONS.find((p) => p.value === c.effective_permission) ||
                      { shortLabel: 'Shared', bg: '#EFF6FF', text: '#1D4ED8' };
                    return (
                      <View key={c.id} style={styles.myCalendarRow}>
                        <TouchableOpacity
                          style={styles.myCalendarRowLeft}
                          activeOpacity={0.75}
                          onPress={() => toggleCalendarSelection(c.id)}
                        >
                          <View
                            style={[
                              styles.calCheckbox,
                              isChecked && styles.calCheckboxChecked,
                            ]}
                          >
                            {isChecked && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                          </View>
                          <View
                            style={[
                              styles.calColorDot,
                              { backgroundColor: c.color || '#2878C7' },
                            ]}
                          />
                          <View style={styles.sharedCalLabelWrap}>
                            <Text style={styles.calNameText} numberOfLines={1}>
                              {c.owner_name ? `${c.owner_name}'s (${c.name})` : c.name}
                            </Text>
                            <View
                              style={[
                                styles.sharedPermBadge,
                                { backgroundColor: permMeta.bg },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.sharedPermBadgeText,
                                  { color: permMeta.text },
                                ]}
                              >
                                {permMeta.shortLabel}
                              </Text>
                            </View>
                          </View>
                        </TouchableOpacity>

                        {c.effective_permission === 'admin' && (
                          <TouchableOpacity
                            style={styles.calRowActionBtn}
                            onPress={() => handleOpenShareModal(c)}
                            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                          >
                            <Share2 size={14} color="#64748B" />
                          </TouchableOpacity>
                        )}
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          )}
        </View>

        {/* ────────────────────────────────────────────────────────
            DATE NAVIGATOR & VIEW MODE SELECTOR
        ──────────────────────────────────────────────────────── */}
        <View style={styles.dateNavCard}>
          <View style={styles.dateNavHeader}>
            <View style={styles.dateNavMonthCol}>
              <Text style={styles.dateNavMonthText}>{monthDisplayTitle}</Text>
              <Text style={styles.dateNavSubText}>
                {feedItems.length} total item{feedItems.length === 1 ? '' : 's'} in view
              </Text>
            </View>

            <View style={styles.navButtonsRow}>
              <TouchableOpacity
                style={styles.navArrowBtn}
                onPress={handlePrevMonth}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <ChevronLeft size={18} color="#1E293B" strokeWidth={2.4} />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.todayPillBtn}
                onPress={handleGoToday}
                activeOpacity={0.7}
              >
                <Text style={styles.todayPillText}>Today</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.navArrowBtn}
                onPress={handleNextMonth}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <ChevronRight size={18} color="#1E293B" strokeWidth={2.4} />
              </TouchableOpacity>
            </View>
          </View>

          {/* View Mode Switcher Pills */}
          <View style={styles.viewModeBar}>
            {(['month', 'agenda', 'day'] as const).map((mode) => {
              const isModeActive = viewMode === mode;
              return (
                <TouchableOpacity
                  key={mode}
                  style={[
                    styles.viewModeTab,
                    isModeActive && styles.viewModeTabActive,
                  ]}
                  onPress={() => setViewMode(mode)}
                >
                  <Text
                    style={[
                      styles.viewModeTabText,
                      isModeActive && styles.viewModeTabTextActive,
                    ]}
                  >
                    {mode === 'month' ? 'Month View' : mode === 'agenda' ? 'Agenda' : 'Day View'}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* ────────────────────────────────────────────────────────
            VIEW 1: MONTH GRID VIEW
        ──────────────────────────────────────────────────────── */}
        {viewMode === 'month' && (
          <View style={styles.calendarCard}>
            {/* Weekday Labels Header */}
            <View style={styles.weekdaysRow}>
              {WEEKDAYS.map((w, idx) => (
                <View key={idx} style={styles.weekdayCol}>
                  <Text style={[styles.weekdayText, idx === 0 && styles.weekdaySunday]}>
                    {w}
                  </Text>
                </View>
              ))}
            </View>

            {/* Grid Cells */}
            {loading && !refreshing ? (
              <View style={styles.gridLoadingWrap}>
                <ActivityIndicator size="small" color="#17365D" />
                <Text style={styles.gridLoadingText}>Loading calendar...</Text>
              </View>
            ) : (
              <View style={styles.monthGridWrap}>
                {Array.from({ length: Math.ceil(monthGridData.length / 7) }, (_, rowIdx) => {
                  const weekCells = monthGridData.slice(rowIdx * 7, rowIdx * 7 + 7);
                  return (
                    <View key={rowIdx} style={styles.weekRow}>
                      {weekCells.map((cell, cIdx) => {
                        const hasEvents = cell.items.length > 0;
                        return (
                          <TouchableOpacity
                            key={cIdx}
                            style={[
                              styles.gridCell,
                              cell.isToday && styles.gridCellToday,
                              cell.isSelected && styles.gridCellSelected,
                            ]}
                            activeOpacity={0.7}
                            onPress={() => setSelectedDateStr(cell.dateStr)}
                            onLongPress={() => handleOpenCreateEvent(cell.dateStr)}
                          >
                            <Text
                              style={[
                                styles.cellDayNumber,
                                !cell.isCurrentMonth && styles.cellDayMuted,
                                cell.isToday && styles.cellDayToday,
                                cell.isSelected && styles.cellDaySelected,
                              ]}
                            >
                              {cell.dayNumber}
                            </Text>

                            {/* Event Dots */}
                            {hasEvents && (
                              <View style={styles.cellDotsRow}>
                                {cell.items.slice(0, 3).map((item, dIdx) => (
                                  <View
                                    key={dIdx}
                                    style={[
                                      styles.cellDot,
                                      { backgroundColor: item.color || '#2878C7' },
                                    ]}
                                  />
                                ))}
                                {cell.items.length > 3 && (
                                  <Text style={styles.cellMoreCount}>
                                    +{cell.items.length - 3}
                                  </Text>
                                )}
                              </View>
                            )}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        )}

        {/* ────────────────────────────────────────────────────────
            VIEW 2: SELECTED DAY / AGENDA LIST
        ──────────────────────────────────────────────────────── */}
        <View style={styles.agendaSection}>
          <View style={styles.agendaSectionHeader}>
            <View style={styles.agendaSectionTitleRow}>
              <CalendarIcon size={16} color="#17365D" />
              <Text style={styles.agendaSectionTitle}>
                {viewMode === 'agenda'
                  ? 'All Scheduled Events & Deadlines'
                  : `Schedule for ${selectedDateStr}`}
              </Text>
            </View>

            <TouchableOpacity
              style={styles.addDayEventBtn}
              onPress={() => handleOpenCreateEvent(selectedDateStr)}
            >
              <Plus size={13} color="#2563EB" />
              <Text style={styles.addDayEventText}>Add</Text>
            </TouchableOpacity>
          </View>

          {/* Event Items */}
          {(viewMode === 'agenda' ? agendaSortedItems : selectedDayItems).length === 0 ? (
            <View style={styles.emptyAgendaBox}>
              <CalendarDays size={32} color="#CBD5E1" />
              <Text style={styles.emptyAgendaTitle}>No schedule entries</Text>
              <Text style={styles.emptyAgendaSub}>
                {viewMode === 'agenda'
                  ? 'No events or deadlines found for this date range.'
                  : `Nothing scheduled on ${selectedDateStr}. Tap below to schedule.`}
              </Text>
              <TouchableOpacity
                style={styles.emptyScheduleBtn}
                onPress={() => handleOpenCreateEvent(selectedDateStr)}
              >
                <Plus size={14} color="#FFFFFF" />
                <Text style={styles.emptyScheduleBtnText}>Schedule Event</Text>
              </TouchableOpacity>
            </View>
          ) : (
            (viewMode === 'agenda' ? agendaSortedItems : selectedDayItems).map((item) => {
              const badge = getSourceBadge(item.sourceType);
              const timeDisplay = item.isAllDay
                ? 'All Day'
                : `${formatTimeStr(item.startTime, timezone)} - ${formatTimeStr(item.endTime, timezone)}`;

              return (
                <TouchableOpacity
                  key={item.id}
                  style={styles.eventItemCard}
                  activeOpacity={0.8}
                  onPress={() => setSelectedDetailEvent(item)}
                >
                  {/* Left Color Accent Bar */}
                  <View
                    style={[
                      styles.eventAccentBar,
                      { backgroundColor: item.color || '#2878C7' },
                    ]}
                  />

                  {/* Main Event Info */}
                  <View style={styles.eventCardBody}>
                    <View style={styles.eventCardTopRow}>
                      <View style={[styles.sourceBadge, { backgroundColor: badge.bg }]}>
                        <Text style={[styles.sourceBadgeText, { color: badge.text }]}>
                          {badge.label}
                        </Text>
                      </View>

                      <View style={styles.eventTimeWrap}>
                        <Clock size={11} color="#64748B" />
                        <Text style={styles.eventTimeText}>{timeDisplay}</Text>
                      </View>
                    </View>

                    <Text style={styles.eventItemTitle} numberOfLines={2}>
                      {item.title}
                    </Text>

                    {item.location ? (
                      <View style={styles.eventMetaRow}>
                        <MapPin size={12} color="#64748B" />
                        <Text style={styles.eventMetaText} numberOfLines={1}>
                          {item.location}
                        </Text>
                      </View>
                    ) : null}

                    {item.meetingUrl ? (
                      <View style={styles.eventMetaRow}>
                        <Video size={12} color="#0284C7" />
                        <Text style={[styles.eventMetaText, { color: '#0284C7' }]} numberOfLines={1}>
                          Video Meeting Available
                        </Text>
                      </View>
                    ) : null}

                    {item.calendarName && (
                      <Text style={styles.calendarTagText}>{item.calendarName}</Text>
                    )}
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </View>
      </ScrollView>

      {/* ────────────────────────────────────────────────────────
          MODAL 1: EVENT DETAILS & ACTIONS
      ──────────────────────────────────────────────────────── */}
      <Modal
        visible={Boolean(selectedDetailEvent)}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setSelectedDetailEvent(null)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setSelectedDetailEvent(null)}
        >
          <View
            style={[
              styles.modalSheet,
              { paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 28 : 20) + 16 },
            ]}
            onStartShouldSetResponder={() => true}
          >
            {selectedDetailEvent && (
              <>
                <View style={styles.modalSheetHeader}>
                  <View style={styles.modalSheetHeaderLeft}>
                    <View
                      style={[
                        styles.sourceBadgeLarge,
                        {
                          backgroundColor:
                            getSourceBadge(selectedDetailEvent.sourceType).bg,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.sourceBadgeLargeText,
                          {
                            color:
                              getSourceBadge(selectedDetailEvent.sourceType).text,
                          },
                        ]}
                      >
                        {getSourceBadge(selectedDetailEvent.sourceType).label}
                      </Text>
                    </View>
                    <Text style={styles.modalSheetCategory}>
                      {selectedDetailEvent.category?.toUpperCase() || 'GENERAL'}
                    </Text>
                  </View>

                  <TouchableOpacity
                    onPress={() => setSelectedDetailEvent(null)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <X size={20} color="#64748B" />
                  </TouchableOpacity>
                </View>

                <ScrollView style={styles.modalDetailScroll} showsVerticalScrollIndicator={false}>
                  <Text style={styles.modalDetailTitle}>{selectedDetailEvent.title}</Text>

                  {/* Date & Time Row */}
                  <View style={styles.modalDetailInfoRow}>
                    <CalendarIcon size={16} color="#17365D" />
                    <Text style={styles.modalDetailInfoText}>
                      {selectedDetailEvent.isAllDay
                        ? `${extractDateKey(selectedDetailEvent.startTime, timezone, true)} (All Day)`
                        : `${extractDateKey(selectedDetailEvent.startTime, timezone, false)} • ${formatTimeStr(
                            selectedDetailEvent.startTime,
                            timezone
                          )} - ${formatTimeStr(selectedDetailEvent.endTime, timezone)}`}
                    </Text>
                  </View>

                  {/* Location Row */}
                  {selectedDetailEvent.location ? (
                    <View style={styles.modalDetailInfoRow}>
                      <MapPin size={16} color="#64748B" />
                      <Text style={styles.modalDetailInfoText}>
                        {selectedDetailEvent.location}
                      </Text>
                    </View>
                  ) : null}

                  {/* Calendar Row */}
                  {selectedDetailEvent.calendarName ? (
                    <View style={styles.modalDetailInfoRow}>
                      <CalendarDays size={16} color="#64748B" />
                      <Text style={styles.modalDetailInfoText}>
                        Calendar: {selectedDetailEvent.calendarName}
                      </Text>
                    </View>
                  ) : null}

                  {/* Description Box */}
                  {selectedDetailEvent.description ? (
                    <View style={styles.modalDescBox}>
                      <Text style={styles.modalDescLabel}>Notes & Description</Text>
                      <Text style={styles.modalDescText}>{selectedDetailEvent.description}</Text>
                    </View>
                  ) : null}

                  {/* Video Meeting Action Button */}
                  {selectedDetailEvent.meetingUrl ? (
                    <TouchableOpacity
                      style={styles.joinMeetingBtn}
                      activeOpacity={0.8}
                      onPress={() => {
                        const url = selectedDetailEvent.meetingUrl!;
                        if (url.startsWith('http')) {
                          Linking.openURL(url);
                        } else {
                          Alert.alert('Meeting Room', url);
                        }
                      }}
                    >
                      <Video size={18} color="#FFFFFF" />
                      <Text style={styles.joinMeetingBtnText}>Join Video Meeting</Text>
                    </TouchableOpacity>
                  ) : null}

                  {/* RSVP Responses */}
                  {selectedDetailEvent.sourceType === 'event' && (
                    <View style={styles.rsvpBox}>
                      <Text style={styles.rsvpLabel}>RSVP Attendance:</Text>
                      <View style={styles.rsvpButtonsRow}>
                        <TouchableOpacity
                          style={[styles.rsvpBtn, styles.rsvpBtnAccept]}
                          onPress={() => handleRSVP(selectedDetailEvent, 'accepted')}
                        >
                          <Check size={14} color="#15803D" />
                          <Text style={styles.rsvpBtnAcceptText}>Accept</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[styles.rsvpBtn, styles.rsvpBtnTentative]}
                          onPress={() => handleRSVP(selectedDetailEvent, 'tentative')}
                        >
                          <Text style={styles.rsvpBtnTentativeText}>Tentative</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[styles.rsvpBtn, styles.rsvpBtnDecline]}
                          onPress={() => handleRSVP(selectedDetailEvent, 'declined')}
                        >
                          <X size={14} color="#DC2626" />
                          <Text style={styles.rsvpBtnDeclineText}>Decline</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </ScrollView>

                {/* Edit & Delete Action Buttons (For editable native events) */}
                {selectedDetailEvent.sourceType === 'event' && !selectedDetailEvent.isReadOnly && (
                  <View style={styles.modalFooterActionsRow}>
                    <TouchableOpacity
                      style={styles.modalEditBtn}
                      activeOpacity={0.8}
                      onPress={() => handleOpenEditEvent(selectedDetailEvent)}
                    >
                      <Edit2 size={16} color="#17365D" />
                      <Text style={styles.modalEditBtnText}>Edit Event</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.modalDeleteBtn}
                      activeOpacity={0.8}
                      onPress={() => handleDeleteEvent(selectedDetailEvent)}
                    >
                      <Trash2 size={16} color="#EF4444" />
                      <Text style={styles.modalDeleteBtnText}>Delete</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </>
            )}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ────────────────────────────────────────────────────────
          MODAL 2: EVENT SCHEDULER (CREATE / EDIT)
      ──────────────────────────────────────────────────────── */}
      <Modal
        visible={isEventEditorOpen}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setIsEventEditorOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setIsEventEditorOpen(false)}
          />
          <View
            style={[
              styles.modalSheet,
              styles.editorModalContainer,
            ]}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.modalDragHandle} />

            <View style={styles.modalSheetHeader}>
              <Text style={styles.editorModalTitle}>
                {editingEvent ? 'Edit Event' : 'Create New Event'}
              </Text>
              <TouchableOpacity
                onPress={() => setIsEventEditorOpen(false)}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.editorFormScroll}
              contentContainerStyle={styles.editorFormScrollContent}
              showsVerticalScrollIndicator={true}
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled={true}
            >
              {/* Event Title */}
              <Text style={styles.fieldLabel}>Event Title *</Text>
              <TextInput
                style={styles.fieldInput}
                placeholder="e.g. Sprint Planning, Client Sync, Architecture Review..."
                placeholderTextColor="#94A3B8"
                value={eventTitle}
                onChangeText={setEventTitle}
              />

              {/* 1. Target Calendar Dropdown with Inline Creation */}
              <Text style={styles.fieldLabel}>Calendar</Text>
              {(() => {
                const selectedCal = calendars.find((c) => c.id === eventCalendarId) || calendars[0];
                return (
                  <>
                    <TouchableOpacity
                      style={styles.dropdownTrigger}
                      activeOpacity={0.8}
                      onPress={() => {
                        setIsCalendarDropdownOpen(!isCalendarDropdownOpen);
                        setIsRecurrenceDropdownOpen(false);
                      }}
                    >
                      <View style={styles.dropdownTriggerLeft}>
                        <View style={[styles.colorDot, { backgroundColor: selectedCal?.color || '#2878C7' }]} />
                        <Text style={styles.dropdownTriggerText}>
                          {selectedCal ? `${selectedCal.name} (${selectedCal.type || 'Custom'})` : 'Select Calendar'}
                        </Text>
                      </View>
                      <ChevronDown size={18} color="#64748B" />
                    </TouchableOpacity>

                    {isCalendarDropdownOpen && (
                      <View style={styles.dropdownMenu}>
                        {calendars.map((cal) => {
                          const isSelected = eventCalendarId === cal.id;
                          return (
                            <TouchableOpacity
                              key={cal.id}
                              style={[styles.dropdownItem, isSelected && styles.dropdownItemActive]}
                              onPress={() => {
                                setEventCalendarId(cal.id);
                                setIsCalendarDropdownOpen(false);
                              }}
                            >
                              <View style={styles.dropdownItemLeft}>
                                <View style={[styles.colorDot, { backgroundColor: cal.color || '#2878C7' }]} />
                                <Text style={[styles.dropdownItemText, isSelected && styles.dropdownItemTextActive]}>
                                  {cal.name} {cal.is_default ? '(Default)' : ''}
                                </Text>
                              </View>
                              {isSelected && <Check size={16} color="#2563EB" strokeWidth={2.5} />}
                            </TouchableOpacity>
                          );
                        })}

                        <View style={styles.inlineAddCalDivider} />

                        {!showInlineAddCalendar ? (
                          <TouchableOpacity
                            style={styles.inlineAddCalTriggerBtn}
                            onPress={() => setShowInlineAddCalendar(true)}
                          >
                            <Plus size={15} color="#2563EB" strokeWidth={2.5} />
                            <Text style={styles.inlineAddCalTriggerText}>+ Create New Calendar</Text>
                          </TouchableOpacity>
                        ) : (
                          <View style={styles.inlineAddCalBox}>
                            <Text style={styles.inlineAddCalLabel}>New Calendar Name *</Text>
                            <TextInput
                              style={styles.inlineAddCalInput}
                              placeholder="e.g. Marketing, Personal..."
                              placeholderTextColor="#94A3B8"
                              value={inlineCalendarName}
                              onChangeText={setInlineCalendarName}
                            />
                            <Text style={styles.inlineAddCalLabel}>Color</Text>
                            <View style={styles.inlineColorRow}>
                              {PRESET_COLORS.map((col) => (
                                <TouchableOpacity
                                  key={col}
                                  style={[
                                    styles.inlineColorDot,
                                    { backgroundColor: col },
                                    inlineCalendarColor === col && styles.inlineColorDotActive,
                                  ]}
                                  onPress={() => setInlineCalendarColor(col)}
                                >
                                  {inlineCalendarColor === col && <Check size={12} color="#FFFFFF" strokeWidth={3} />}
                                </TouchableOpacity>
                              ))}
                            </View>
                            <View style={styles.inlineAddCalActions}>
                              <TouchableOpacity
                                style={styles.inlineCancelBtn}
                                onPress={() => setShowInlineAddCalendar(false)}
                              >
                                <Text style={styles.inlineCancelText}>Cancel</Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={styles.inlineSaveBtn}
                                onPress={handleInlineCreateCalendar}
                                disabled={inlineCreatingCalendar}
                              >
                                {inlineCreatingCalendar ? (
                                  <ActivityIndicator size="small" color="#FFFFFF" />
                                ) : (
                                  <Text style={styles.inlineSaveText}>Save & Select</Text>
                                )}
                              </TouchableOpacity>
                            </View>
                          </View>
                        )}
                      </View>
                    )}
                  </>
                );
              })()}

              {/* 2. Color Override Palette */}
              <Text style={styles.fieldLabel}>Color Override</Text>
              <View style={styles.colorPaletteRow}>
                {PRESET_COLORS.map((c) => {
                  const isSelected = eventColor === c;
                  return (
                    <TouchableOpacity
                      key={c}
                      style={[
                        styles.colorCircle,
                        { backgroundColor: c },
                        isSelected && styles.colorCircleSelected,
                      ]}
                      onPress={() => setEventColor(c)}
                    >
                      {isSelected && <Check size={14} color="#FFFFFF" strokeWidth={3} />}
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* 4. Event Timing Section with Quick Date Shortcuts */}
              <View style={styles.timingCard}>
                <View style={styles.timingHeaderRow}>
                  <Text style={styles.timingSectionTitle}>Event Timing</Text>
                  <View style={styles.dateShortcutsRow}>
                    <TouchableOpacity style={styles.dateShortcutPill} onPress={() => handleQuickDateShortcut('today')}>
                      <Text style={styles.dateShortcutText}>Today</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.dateShortcutPill} onPress={() => handleQuickDateShortcut('tomorrow')}>
                      <Text style={styles.dateShortcutText}>Tomorrow</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.dateShortcutPill} onPress={() => handleQuickDateShortcut('nextWeek')}>
                      <Text style={styles.dateShortcutText}>Next Week</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* All Day Toggle */}
                <View style={styles.toggleRow}>
                  <Text style={styles.toggleLabel}>All-Day Event</Text>
                  <Switch
                    value={eventIsAllDay}
                    onValueChange={setEventIsAllDay}
                    trackColor={{ false: '#CBD5E1', true: '#BFDBFE' }}
                    thumbColor={eventIsAllDay ? '#2563EB' : '#F1F5F9'}
                  />
                </View>

                {/* Date & Time Rows */}
                <View style={styles.dateTimeGrid}>
                  <View style={styles.dateTimeCol}>
                    <DateTimePickerField
                      label="Start Date"
                      labelStyle={styles.fieldLabel}
                      mode="date"
                      value={eventStartDate}
                      onChange={setEventStartDate}
                      placeholder="YYYY-MM-DD"
                      containerStyle={{ marginBottom: 0 }}
                    />
                  </View>

                  {!eventIsAllDay && (
                    <View style={styles.dateTimeCol}>
                      <DateTimePickerField
                        label="Start Time"
                        labelStyle={styles.fieldLabel}
                        mode="time"
                        value={eventStartTime}
                        onChange={setEventStartTime}
                        placeholder="HH:mm"
                        containerStyle={{ marginBottom: 0 }}
                      />
                    </View>
                  )}
                </View>

                <View style={styles.dateTimeGrid}>
                  <View style={styles.dateTimeCol}>
                    <DateTimePickerField
                      label="End Date"
                      labelStyle={styles.fieldLabel}
                      mode="date"
                      value={eventEndDate}
                      onChange={setEventEndDate}
                      placeholder="YYYY-MM-DD"
                      containerStyle={{ marginBottom: 0 }}
                    />
                  </View>

                  {!eventIsAllDay && (
                    <View style={styles.dateTimeCol}>
                      <DateTimePickerField
                        label="End Time"
                        labelStyle={styles.fieldLabel}
                        mode="time"
                        value={eventEndTime}
                        onChange={setEventEndTime}
                        placeholder="HH:mm"
                        containerStyle={{ marginBottom: 0 }}
                      />
                    </View>
                  )}
                </View>
              </View>

              {/* 5. Repeat / Recurrence Dropdown */}
              <Text style={styles.fieldLabel}>Repeat / Recurrence</Text>
              {(() => {
                const selectedRec = RECURRENCE_OPTIONS.find((r) => r.id === eventRecurrence) || RECURRENCE_OPTIONS[0];
                return (
                  <>
                    <TouchableOpacity
                      style={styles.dropdownTrigger}
                      activeOpacity={0.8}
                      onPress={() => {
                        setIsRecurrenceDropdownOpen(!isRecurrenceDropdownOpen);
                        setIsCalendarDropdownOpen(false);
                      }}
                    >
                      <View style={styles.dropdownTriggerLeft}>
                        <Repeat size={16} color="#2563EB" />
                        <Text style={styles.dropdownTriggerText}>{selectedRec.label}</Text>
                      </View>
                      <ChevronDown size={18} color="#64748B" />
                    </TouchableOpacity>

                    {isRecurrenceDropdownOpen && (
                      <View style={styles.dropdownMenu}>
                        {RECURRENCE_OPTIONS.map((opt) => {
                          const isSelected = eventRecurrence === opt.id;
                          return (
                            <TouchableOpacity
                              key={opt.id}
                              style={[styles.dropdownItem, isSelected && styles.dropdownItemActive]}
                              onPress={() => {
                                setEventRecurrence(opt.id as any);
                                setIsRecurrenceDropdownOpen(false);
                              }}
                            >
                              <Text style={[styles.dropdownItemText, isSelected && styles.dropdownItemTextActive]}>
                                {opt.label}
                              </Text>
                              {isSelected && <Check size={16} color="#2563EB" strokeWidth={2.5} />}
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    )}
                  </>
                );
              })()}

              {/* 5b. Notify / Reminder Dropdown */}
              <Text style={styles.fieldLabel}>Notify</Text>
              <TouchableOpacity
                style={styles.dropdownTrigger}
                activeOpacity={0.8}
                onPress={() => {
                  setIsReminderDropdownOpen(!isReminderDropdownOpen);
                  setIsRecurrenceDropdownOpen(false);
                  setIsCalendarDropdownOpen(false);
                  setParticipantDropdownOpen(false);
                }}
              >
                <View style={styles.dropdownTriggerLeft}>
                  <Bell size={16} color="#2563EB" />
                  <Text style={styles.dropdownTriggerText}>
                    {REMINDER_OPTIONS.find((r) => r.value === reminderMinutesBefore)?.label ||
                      '15 mins before'}
                  </Text>
                </View>
                <ChevronDown size={18} color="#64748B" />
              </TouchableOpacity>

              {isReminderDropdownOpen && (
                <View style={styles.dropdownMenu}>
                  {REMINDER_OPTIONS.map((opt) => {
                    const isSelected = reminderMinutesBefore === opt.value;
                    return (
                      <TouchableOpacity
                        key={opt.value || 'none'}
                        style={[styles.dropdownItem, isSelected && styles.dropdownItemActive]}
                        onPress={() => {
                          setReminderMinutesBefore(opt.value);
                          setIsReminderDropdownOpen(false);
                        }}
                      >
                        <Text
                          style={[
                            styles.dropdownItemText,
                            isSelected && styles.dropdownItemTextActive,
                          ]}
                        >
                          {opt.label}
                        </Text>
                        {isSelected && <Check size={16} color="#2563EB" strokeWidth={2.5} />}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {/* 6. Video Meeting Integration */}
              <View style={styles.meetingToggleCard}>
                <View style={styles.meetingToggleHeader}>
                  <View style={styles.meetingToggleLeft}>
                    <Video size={18} color="#166534" />
                    <Text style={styles.meetingToggleTitle}>Attach Video Meeting Room</Text>
                  </View>
                  <Switch
                    value={hasMeeting}
                    onValueChange={setHasMeeting}
                    trackColor={{ false: '#CBD5E1', true: '#BBF7D0' }}
                    thumbColor={hasMeeting ? '#16A34A' : '#F1F5F9'}
                  />
                </View>
                {hasMeeting && (
                  <Text style={styles.meetingToggleDesc}>
                    A dedicated Interlink Video Meeting room will be attached with 1-click video conferencing for all invitees.
                  </Text>
                )}
              </View>

              {hasMeeting && (
                <>
                  <Text style={styles.fieldLabel}>Custom Meeting URL (Optional)</Text>
                  <TextInput
                    style={styles.fieldInput}
                    placeholder="Leave blank to auto-generate room link"
                    placeholderTextColor="#94A3B8"
                    value={eventMeetingUrl}
                    onChangeText={setEventMeetingUrl}
                  />
                </>
              )}

              {/* 7. Location */}
              <Text style={styles.fieldLabel}>Location / Room</Text>
              <TextInput
                style={styles.fieldInput}
                placeholder="e.g. Conference Room A, Main Office or URL"
                placeholderTextColor="#94A3B8"
                value={eventLocation}
                onChangeText={setEventLocation}
              />

              {/* 8. Description & Agenda */}
              <Text style={styles.fieldLabel}>Description & Agenda</Text>
              <TextInput
                style={[styles.fieldInput, styles.fieldInputMultiline]}
                placeholder="Add meeting agenda, discussion topics..."
                placeholderTextColor="#94A3B8"
                value={eventDescription}
                onChangeText={setEventDescription}
                multiline
              />

              {/* 9. Attendees & RSVP + Live Conflict Detection */}
              <View style={styles.rsvpCardContainer}>
                <View style={styles.rsvpCardHeaderRow}>
                  <View style={styles.rsvpCardTitleRow}>
                    <Users size={15} color="#17365D" />
                    <Text style={styles.rsvpCardTitle}>ATTENDEES &amp; RSVP</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.checkConflictBtn}
                    onPress={handleCheckConflicts}
                    disabled={checkingAvailability}
                    activeOpacity={0.8}
                  >
                    {checkingAvailability ? (
                      <ActivityIndicator size="small" color="#4338CA" />
                    ) : (
                      <>
                        <CheckCircle2 size={13} color="#4338CA" />
                        <Text style={styles.checkConflictBtnText}>Check Conflicts</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>

                {/* Participant Multi-Select Dropdown Trigger */}
                <TouchableOpacity
                  style={styles.dropdownTrigger}
                  activeOpacity={0.8}
                  onPress={() => {
                    setParticipantDropdownOpen(!participantDropdownOpen);
                    setIsCalendarDropdownOpen(false);
                    setIsRecurrenceDropdownOpen(false);
                    setIsReminderDropdownOpen(false);
                  }}
                >
                  <View style={styles.dropdownTriggerLeft}>
                    <Search size={15} color="#64748B" />
                    <Text style={styles.dropdownTriggerText} numberOfLines={1}>
                      {eventAttendees.length > 0
                        ? `${eventAttendees.length} participant${eventAttendees.length > 1 ? 's' : ''} selected`
                        : 'Search and add participants...'}
                    </Text>
                  </View>
                  <ChevronDown size={18} color="#64748B" />
                </TouchableOpacity>

                {/* Expandable Searchable Participant Dropdown */}
                {participantDropdownOpen && (
                  <View style={styles.participantDropdownBox}>
                    <View style={styles.participantSearchRow}>
                      <Search size={14} color="#94A3B8" />
                      <TextInput
                        style={styles.participantSearchInput}
                        placeholder="Search colleague or enter email..."
                        placeholderTextColor="#94A3B8"
                        value={participantSearch}
                        onChangeText={setParticipantSearch}
                        autoCapitalize="none"
                      />
                      {Boolean(participantSearch) && (
                        <TouchableOpacity onPress={() => setParticipantSearch('')}>
                          <X size={14} color="#94A3B8" />
                        </TouchableOpacity>
                      )}
                    </View>

                    {canInviteExternalEmail && (
                      <TouchableOpacity
                        style={styles.externalInviteBtn}
                        onPress={handleAddExternalAttendee}
                      >
                        <Plus size={14} color="#2563EB" />
                        <Text style={styles.externalInviteText}>
                          Invite external guest: {participantSearch.trim()}
                        </Text>
                      </TouchableOpacity>
                    )}

                    <ScrollView
                      style={styles.participantListScroll}
                      nestedScrollEnabled
                      keyboardShouldPersistTaps="handled"
                    >
                      {filteredParticipantUsers.length === 0 ? (
                        <Text style={styles.participantEmptyText}>
                          No matching colleagues found.
                        </Text>
                      ) : (
                        filteredParticipantUsers.map((u) => {
                          const uid = Number(u.id);
                          const isSelected = eventAttendees.some(
                            (a) => Number(a.user_id) === uid
                          );
                          const isOrganizer = eventAttendees.some(
                            (a) => a.is_organizer && Number(a.user_id) === uid
                          );
                          return (
                            <TouchableOpacity
                              key={uid}
                              style={[
                                styles.participantOptionRow,
                                isSelected && styles.participantOptionRowSelected,
                              ]}
                              onPress={() => handleToggleParticipantUser(u)}
                              activeOpacity={0.75}
                            >
                              <View style={{ flex: 1 }}>
                                <Text style={styles.participantOptionName} numberOfLines={1}>
                                  {u.name || u.username}
                                </Text>
                                <Text style={styles.participantOptionMeta} numberOfLines={1}>
                                  {[u.role, u.email].filter(Boolean).join(' • ')}
                                </Text>
                              </View>
                              {isOrganizer ? (
                                <View style={styles.organizerBadge}>
                                  <Text style={styles.organizerBadgeText}>Organizer</Text>
                                </View>
                              ) : isSelected ? (
                                <Check size={16} color="#2563EB" strokeWidth={2.5} />
                              ) : null}
                            </TouchableOpacity>
                          );
                        })
                      )}
                    </ScrollView>
                  </View>
                )}

                {/* Selected Participants & RSVP Status Pills */}
                {eventAttendees.length > 0 && (
                  <View style={styles.attendeesPillWrap}>
                    {eventAttendees.map((att, idx) => {
                      const rsvpMeta =
                        RSVP_STATUS_LABEL[att.rsvp_status || 'needs_action'] ||
                        RSVP_STATUS_LABEL.needs_action;
                      return (
                        <View
                          key={`${att.user_id || att.guest_email || idx}`}
                          style={styles.attendeePill}
                        >
                          <Text style={styles.attendeePillText} numberOfLines={1}>
                            {att.user_name || att.guest_name || att.guest_email}
                          </Text>
                          {att.is_organizer ? (
                            <View style={styles.organizerBadge}>
                              <Text style={styles.organizerBadgeText}>Org</Text>
                            </View>
                          ) : (
                            <View style={[styles.rsvpMiniTag, { backgroundColor: rsvpMeta.bg }]}>
                              <Text style={[styles.rsvpMiniTagText, { color: rsvpMeta.text }]}>
                                {rsvpMeta.label}
                              </Text>
                            </View>
                          )}
                          {!att.is_organizer && (
                            <TouchableOpacity onPress={() => handleRemoveAttendee(idx)}>
                              <X size={12} color="#64748B" />
                            </TouchableOpacity>
                          )}
                        </View>
                      );
                    })}
                  </View>
                )}

                {/* Conflict Detection Results Banner */}
                {availabilityResult && (
                  <View
                    style={[
                      styles.conflictBanner,
                      availabilityResult.hasConflict
                        ? styles.conflictBannerError
                        : styles.conflictBannerSuccess,
                    ]}
                  >
                    {availabilityResult.hasConflict ? (
                      <>
                        <View style={styles.conflictBannerHeader}>
                          <TriangleExclamationPoint size={14} color="#BE123C" />
                          <Text style={styles.conflictBannerErrorTitle}>
                            Conflict detected for:
                          </Text>
                        </View>
                        {availabilityResult.conflictingAttendees.map((c, idx) => (
                          <Text key={idx} style={styles.conflictBulletText}>
                            • {c.name} is busy with "{c.conflictingWith}"
                          </Text>
                        ))}
                        {Boolean(availabilityResult.suggestedSlots?.length) && (
                          <View style={styles.suggestedSlotsWrap}>
                            <Text style={styles.suggestedSlotsHeading}>
                              Suggested Free Slots:
                            </Text>
                            <View style={styles.suggestedSlotsRow}>
                              {availabilityResult.suggestedSlots!.map((s, idx) => (
                                <TouchableOpacity
                                  key={idx}
                                  style={styles.suggestedSlotChip}
                                  onPress={() => handleApplySuggestedSlot(s)}
                                >
                                  <Text style={styles.suggestedSlotText}>{s.label}</Text>
                                </TouchableOpacity>
                              ))}
                            </View>
                          </View>
                        )}
                      </>
                    ) : (
                      <View style={styles.conflictBannerHeader}>
                        <CheckCircle2 size={14} color="#15803D" />
                        <Text style={styles.conflictBannerSuccessTitle}>
                          All invitees are available during this slot!
                        </Text>
                      </View>
                    )}
                  </View>
                )}
              </View>
            </ScrollView>

            {/* Modal Bottom Action Footer with Safe Area (Elevated above Gesture Handle) */}
            <View
              style={[
                styles.editorModalFooter,
                {
                  paddingBottom:
                    Math.max(insets.bottom, Platform.OS === 'android' ? 28 : 20) + 16,
                },
              ]}
            >
              <TouchableOpacity
                style={[styles.saveEventBtn, savingEvent && styles.btnDisabled]}
                onPress={handleSaveEvent}
                disabled={savingEvent}
                activeOpacity={0.8}
              >
                {savingEvent ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.saveEventBtnText}>
                    {editingEvent ? 'Update Event' : 'Create New Event'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ────────────────────────────────────────────────────────
          MODAL 3: QUICK ADD CALENDAR
      ──────────────────────────────────────────────────────── */}
      <Modal
        visible={isAddCalendarOpen}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsAddCalendarOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setIsAddCalendarOpen(false)}
        >
          <View
            style={[
              styles.modalSheet,
              {
                paddingBottom:
                  Math.max(insets.bottom, Platform.OS === 'android' ? 28 : 20) + 16,
              },
            ]}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.modalSheetHeader}>
              <Text style={styles.editorModalTitle}>Create New Calendar</Text>
              <TouchableOpacity onPress={() => setIsAddCalendarOpen(false)}>
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text style={styles.fieldLabel}>Calendar Name *</Text>
            <TextInput
              style={styles.fieldInput}
              placeholder="e.g. Product Launches, Personal..."
              placeholderTextColor="#94A3B8"
              value={newCalendarName}
              onChangeText={setNewCalendarName}
            />

            <Text style={styles.fieldLabel}>Calendar Color</Text>
            <View style={styles.colorPaletteRow}>
              {PRESET_COLORS.map((c) => {
                const isSelected = newCalendarColor === c;
                return (
                  <TouchableOpacity
                    key={c}
                    style={[
                      styles.colorCircle,
                      { backgroundColor: c },
                      isSelected && styles.colorCircleSelected,
                    ]}
                    onPress={() => setNewCalendarColor(c)}
                  >
                    {isSelected && <Check size={14} color="#FFFFFF" strokeWidth={3} />}
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity
              style={[styles.saveEventBtn, creatingCalendar && styles.btnDisabled]}
              onPress={handleCreateNewCalendar}
              disabled={creatingCalendar}
              activeOpacity={0.8}
            >
              {creatingCalendar ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.saveEventBtnText}>Create Calendar</Text>
              )}
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ────────────────────────────────────────────────────────
          MODAL 4: SELECT WORKSPACE / COMPANY
      ──────────────────────────────────────────────────────── */}
      <Modal
        visible={isCompanyModalOpen}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setIsCompanyModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setIsCompanyModalOpen(false)}
        >
          <View
            style={[
              styles.workspaceModalBox,
              {
                paddingBottom:
                  Math.max(insets.bottom, Platform.OS === 'android' ? 28 : 20) + 16,
              },
            ]}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.workspaceModalHeader}>
              <View>
                <Text style={styles.workspaceModalTitle}>Select Workspace / Company</Text>
                <Text style={styles.workspaceModalSubtitle}>
                  Choose which company calendar to view
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsCompanyModalOpen(false)}
                style={styles.workspaceModalCloseBtn}
              >
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.workspaceScrollBox}>
              {(companies.length > 0 ? companies : user?.companies || []).map((comp: any) => {
                const isSelected = comp.id === currentCompanyId;
                return (
                  <TouchableOpacity
                    key={comp.id}
                    style={[
                      styles.companySelectOption,
                      isSelected && styles.companySelectOptionActive,
                    ]}
                    onPress={() => handleSelectCompany(comp)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.companySelectLeft}>
                      <View
                        style={[
                          styles.companyIconCircle,
                          isSelected && styles.companyIconCircleActive,
                        ]}
                      >
                        <Building size={15} color={isSelected ? '#FFFFFF' : '#2878C7'} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[
                            styles.companyOptionName,
                            isSelected && styles.companyOptionNameActive,
                          ]}
                        >
                          {comp.name}
                        </Text>
                        {comp.code ? (
                          <Text style={styles.companyOptionSub}>{comp.code}</Text>
                        ) : null}
                      </View>
                    </View>
                    {isSelected && (
                      <View style={styles.activeCheckPill}>
                        <Check size={14} color="#2878C7" />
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

      {/* ────────────────────────────────────────────────────────
          MODAL 5: SELECT CALENDAR TIMEZONE
      ──────────────────────────────────────────────────────── */}
      <Modal
        visible={isTimezoneModalOpen}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setIsTimezoneModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setIsTimezoneModalOpen(false)}
        >
          <View
            style={[
              styles.workspaceModalBox,
              {
                paddingBottom:
                  Math.max(insets.bottom, Platform.OS === 'android' ? 28 : 20) + 16,
              },
            ]}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.workspaceModalHeader}>
              <View>
                <Text style={styles.workspaceModalTitle}>Calendar Timezone</Text>
                <Text style={styles.workspaceModalSubtitle}>
                  Select display & scheduling timezone (UTC, IST, EST, PST, GMT...)
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsTimezoneModalOpen(false)}
                style={styles.workspaceModalCloseBtn}
              >
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.workspaceScrollBox}>
              {timezoneOptions.map((opt) => {
                const isSelected = opt.value === timezone;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    style={[
                      styles.companySelectOption,
                      isSelected && styles.companySelectOptionActive,
                    ]}
                    onPress={() => handleSelectTimezone(opt.value)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.companySelectLeft}>
                      <View
                        style={[
                          styles.companyIconCircle,
                          isSelected && styles.companyIconCircleActive,
                        ]}
                      >
                        <Globe size={15} color={isSelected ? '#FFFFFF' : '#2878C7'} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[
                            styles.companyOptionName,
                            isSelected && styles.companyOptionNameActive,
                          ]}
                        >
                          {opt.label}
                        </Text>
                        <Text style={styles.companyOptionSub}>{opt.value}</Text>
                      </View>
                    </View>
                    {isSelected && (
                      <View style={styles.activeCheckPill}>
                        <Check size={14} color="#2878C7" />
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

      {/* ────────────────────────────────────────────────────────
          MODAL 6: SHARE CALENDAR
      ──────────────────────────────────────────────────────── */}
      <Modal
        visible={isShareModalOpen}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setIsShareModalOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setIsShareModalOpen(false)}
          />
          <View
            style={[
              styles.modalSheet,
              styles.shareModalSheet,
              {
                paddingBottom:
                  Math.max(insets.bottom, Platform.OS === 'android' ? 28 : 20) + 16,
              },
            ]}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.modalSheetHeader}>
              <View style={styles.modalSheetHeaderLeft}>
                <Share2 size={17} color="#2878C7" />
                <Text style={styles.editorModalTitle} numberOfLines={1}>
                  Share: {calendarToShare?.name || 'Calendar'}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsShareModalOpen(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {departmentsList.length > 0 && (
                <View style={styles.shareTargetTabs}>
                  <TouchableOpacity
                    style={[
                      styles.shareTargetTab,
                      shareTargetType === 'user' && styles.shareTargetTabActive,
                    ]}
                    onPress={() => setShareTargetType('user')}
                  >
                    <Text
                      style={[
                        styles.shareTargetTabText,
                        shareTargetType === 'user' && styles.shareTargetTabTextActive,
                      ]}
                    >
                      Colleagues
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.shareTargetTab,
                      shareTargetType === 'department' && styles.shareTargetTabActive,
                    ]}
                    onPress={() => setShareTargetType('department')}
                  >
                    <Text
                      style={[
                        styles.shareTargetTabText,
                        shareTargetType === 'department' && styles.shareTargetTabTextActive,
                      ]}
                    >
                      Department
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              {shareTargetType === 'user' ? (
                <>
                  <Text style={styles.fieldLabel}>Invite Colleagues</Text>
                  <TextInput
                    style={styles.fieldInput}
                    placeholder="Search colleague by name or email..."
                    placeholderTextColor="#94A3B8"
                    value={shareUserSearch}
                    onChangeText={setShareUserSearch}
                  />
                  <View style={styles.shareSelectableList}>
                    {participantUsers
                      .filter((u) => {
                        const uid = Number(u.id);
                        if (calendarToShare?.owner_id && uid === Number(calendarToShare.owner_id)) {
                          return false;
                        }
                        if (calendarShares.some((s) => Number(s.shared_with_user_id) === uid)) {
                          return false;
                        }
                        const q = shareUserSearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          (u.name || '').toLowerCase().includes(q) ||
                          (u.email || '').toLowerCase().includes(q) ||
                          (u.username || '').toLowerCase().includes(q)
                        );
                      })
                      .slice(0, 15)
                      .map((u) => {
                        const uid = Number(u.id);
                        const selected = shareSelectedUserIds.includes(uid);
                        return (
                          <TouchableOpacity
                            key={uid}
                            style={[
                              styles.shareUserItem,
                              selected && styles.shareUserItemSelected,
                            ]}
                            onPress={() =>
                              setShareSelectedUserIds((prev) =>
                                prev.includes(uid)
                                  ? prev.filter((id) => id !== uid)
                                  : [...prev, uid]
                              )
                            }
                          >
                            <View style={{ flex: 1 }}>
                              <Text style={styles.shareUserName}>{u.name || u.username}</Text>
                              {u.email ? (
                                <Text style={styles.shareUserSub}>{u.email}</Text>
                              ) : null}
                            </View>
                            <View
                              style={[
                                styles.calCheckbox,
                                selected && styles.calCheckboxChecked,
                              ]}
                            >
                              {selected && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                  </View>
                </>
              ) : (
                <>
                  <Text style={styles.fieldLabel}>Select Department</Text>
                  <View style={styles.shareSelectableList}>
                    {departmentsList
                      .filter(
                        (d) =>
                          !calendarShares.some(
                            (s) => Number(s.shared_with_department_id) === Number(d.id)
                          )
                      )
                      .map((d) => {
                        const selected = Number(shareDepartmentId) === Number(d.id);
                        return (
                          <TouchableOpacity
                            key={d.id}
                            style={[
                              styles.shareUserItem,
                              selected && styles.shareUserItemSelected,
                            ]}
                            onPress={() => setShareDepartmentId(d.id)}
                          >
                            <Text style={styles.shareUserName}>
                              {(d as any).department_name || (d as any).name}
                            </Text>
                            {selected && <Check size={16} color="#2878C7" />}
                          </TouchableOpacity>
                        );
                      })}
                  </View>
                </>
              )}

              <Text style={styles.fieldLabel}>Permission Level</Text>
              <View style={styles.sharePermChipsRow}>
                {SHARE_PERMISSION_OPTIONS.map((opt) => {
                  const active = sharePermissionLevel === opt.value;
                  return (
                    <TouchableOpacity
                      key={opt.value}
                      style={[
                        styles.sharePermChip,
                        active && styles.sharePermChipActive,
                      ]}
                      onPress={() => setSharePermissionLevel(opt.value)}
                    >
                      <Text
                        style={[
                          styles.sharePermChipText,
                          active && styles.sharePermChipTextActive,
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                style={[
                  styles.saveEventBtn,
                  { marginTop: 12 },
                  submittingShare && styles.btnDisabled,
                ]}
                onPress={handleAddCalendarShares}
                disabled={submittingShare}
              >
                {submittingShare ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.saveEventBtnText}>Share Calendar</Text>
                )}
              </TouchableOpacity>

              <Text style={[styles.fieldLabel, { marginTop: 18 }]}>
                Shared With ({calendarShares.length})
              </Text>
              {loadingShares ? (
                <ActivityIndicator size="small" color="#17365D" style={{ marginVertical: 12 }} />
              ) : calendarShares.length === 0 ? (
                <Text style={styles.myCalendarsEmptyText}>
                  Not shared with anyone yet. This calendar is private.
                </Text>
              ) : (
                calendarShares.map((s) => {
                  const isDept = Boolean(s.shared_with_department_id && !s.shared_with_user_id);
                  const displayName = isDept
                    ? s.department_name || `Department #${s.shared_with_department_id}`
                    : s.user_name || `User #${s.shared_with_user_id}`;
                  return (
                    <View key={s.id} style={styles.existingShareRow}>
                      <View style={{ flex: 1, paddingRight: 8 }}>
                        <Text style={styles.shareUserName} numberOfLines={1}>
                          {displayName}
                        </Text>
                        <Text style={styles.shareUserSub} numberOfLines={1}>
                          {isDept ? 'Department' : s.user_email || s.user_role || 'Colleague'}
                        </Text>
                        <View style={styles.existingSharePermRow}>
                          {SHARE_PERMISSION_OPTIONS.map((opt) => {
                            const active = s.permission_level === opt.value;
                            return (
                              <TouchableOpacity
                                key={opt.value}
                                style={[
                                  styles.existingSharePermPill,
                                  active && styles.existingSharePermPillActive,
                                ]}
                                onPress={() => handleChangeSharePermission(s, opt.value)}
                              >
                                <Text
                                  style={[
                                    styles.existingSharePermText,
                                    active && styles.existingSharePermTextActive,
                                  ]}
                                >
                                  {opt.shortLabel}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </View>
                      <TouchableOpacity
                        style={styles.revokeShareBtn}
                        onPress={() => handleRevokeShare(s.id)}
                      >
                        <Text style={styles.revokeShareText}>Revoke</Text>
                      </TouchableOpacity>
                    </View>
                  );
                })
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </ScreenWrapper>
  );
};

const styles = StyleSheet.create({
  mainContainer: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  mainScrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 60,
  },

  /* Header & Workspace Banner */
  headerAddBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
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
  },
  workspaceBannerText: {
    fontSize: 12,
    color: '#475569',
    flex: 1,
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
  workspaceModalBox: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '75%',
    width: '100%',
  },
  workspaceModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  workspaceModalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
  },
  workspaceModalSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  workspaceModalCloseBtn: {
    padding: 6,
  },
  workspaceScrollBox: {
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

  /* Module Filters */
  moduleFiltersScroll: {
    marginBottom: 12,
  },
  moduleFiltersContent: {
    gap: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
  },

  /* Date Navigator Card */
  dateNavCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    marginBottom: 12,
  },
  dateNavHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  dateNavMonthCol: {
    flex: 1,
  },
  dateNavMonthText: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0F172A',
  },
  dateNavSubText: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  navButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  navArrowBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayPillBtn: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  todayPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2563EB',
  },

  /* View Mode Switcher */
  viewModeBar: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    padding: 3,
    gap: 4,
  },
  viewModeTab: {
    flex: 1,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  viewModeTabActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowOffset: { width: 0, height: 1 },
    shadowRadius: 2,
    elevation: 1,
  },
  viewModeTabText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  viewModeTabTextActive: {
    color: '#17365D',
    fontWeight: '700',
  },

  /* Calendar Month Card */
  calendarCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
    marginBottom: 14,
  },
  weekdaysRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingBottom: 8,
    marginBottom: 4,
  },
  weekdayCol: {
    flex: 1,
    alignItems: 'center',
  },
  weekdayText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  weekdaySunday: {
    color: '#EF4444',
  },
  gridLoadingWrap: {
    paddingVertical: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridLoadingText: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 8,
  },
  monthGridWrap: {
    gap: 4,
  },
  weekRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 2,
  },
  gridCell: {
    flex: 1,
    height: 60,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 10,
    borderRadius: 10,
  },
  gridCellSelected: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1.5,
    borderColor: '#2563EB',
  },
  gridCellToday: {
    backgroundColor: '#F8FAFC',
  },
  cellDayNumber: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  cellDayMuted: {
    color: '#CBD5E1',
  },
  cellDayToday: {
    color: '#2563EB',
    fontWeight: '800',
  },
  cellDaySelected: {
    color: '#2563EB',
    fontWeight: '800',
  },
  cellDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginTop: 5,
  },
  cellDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  cellMoreCount: {
    fontSize: 8.5,
    fontWeight: '700',
    color: '#64748B',
  },

  /* Agenda Section */
  agendaSection: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
  },
  agendaSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  agendaSectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  agendaSectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  addDayEventBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  addDayEventText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2563EB',
  },

  /* Empty State */
  emptyAgendaBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 36,
  },
  emptyAgendaTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 8,
  },
  emptyAgendaSub: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 4,
    paddingHorizontal: 20,
    lineHeight: 16,
  },
  emptyScheduleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#17365D',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    marginTop: 14,
  },
  emptyScheduleBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },

  /* Event Cards */
  eventItemCard: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 8,
    overflow: 'hidden',
  },
  eventAccentBar: {
    width: 5,
  },
  eventCardBody: {
    flex: 1,
    padding: 10,
  },
  eventCardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  sourceBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  sourceBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  eventTimeWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  eventTimeText: {
    fontSize: 10,
    color: '#64748B',
    fontWeight: '600',
  },
  eventItemTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 4,
  },
  eventMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  eventMetaText: {
    fontSize: 11,
    color: '#64748B',
  },
  calendarTagText: {
    fontSize: 9.5,
    fontWeight: '600',
    color: '#94A3B8',
    marginTop: 4,
  },

  /* Modals Common */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 16,
    maxHeight: '90%',
  },
  modalSheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    marginBottom: 12,
  },
  modalSheetHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sourceBadgeLarge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  sourceBadgeLargeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  modalSheetCategory: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },

  /* Modal Details */
  modalDetailScroll: {
    maxHeight: 380,
    marginBottom: 12,
  },
  modalDetailTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 12,
  },
  modalDetailInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  modalDetailInfoText: {
    fontSize: 12.5,
    color: '#334155',
    flex: 1,
  },
  modalDescBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
    marginTop: 8,
    marginBottom: 12,
  },
  modalDescLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748B',
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  modalDescText: {
    fontSize: 12,
    color: '#334155',
    lineHeight: 18,
  },
  joinMeetingBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#0284C7',
    paddingVertical: 12,
    borderRadius: 12,
    marginTop: 6,
    marginBottom: 12,
  },
  joinMeetingBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  rsvpBox: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 10,
    marginTop: 6,
  },
  rsvpLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 6,
  },
  rsvpButtonsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  rsvpBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  rsvpBtnAccept: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  rsvpBtnAcceptText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803D',
  },
  rsvpBtnTentative: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  rsvpBtnTentativeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B45309',
  },
  rsvpBtnDecline: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  rsvpBtnDeclineText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#DC2626',
  },
  modalFooterActionsRow: {
    flexDirection: 'row',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 12,
  },
  modalEditBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingVertical: 10,
    borderRadius: 10,
  },
  modalEditBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#17365D',
  },
  modalDeleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
  },
  modalDeleteBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#EF4444',
  },

  /* Event Editor Form */
  editorModalContainer: {
    height: Math.round(SCREEN_HEIGHT * 0.88),
    maxHeight: '92%',
    paddingBottom: 0,
    flexDirection: 'column',
    overflow: 'hidden',
  },
  modalBackdropTouchable: {
    flex: 1,
  },
  modalDragHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 8,
  },
  editorModalHeight: {
    maxHeight: '92%',
  },
  editorModalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
  },
  editorFormScroll: {
    flex: 1,
    width: '100%',
  },
  editorFormScrollContent: {
    paddingBottom: 24,
  },
  editorModalFooter: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 12,
    backgroundColor: '#FFFFFF',
    width: '100%',
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    textTransform: 'uppercase',
    marginTop: 10,
    marginBottom: 4,
  },
  fieldInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    color: '#0F172A',
  },
  fieldInputMultiline: {
    height: 70,
    textAlignVertical: 'top',
  },
  categoryPillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  categoryPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  categoryPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  categoryPillTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  calendarPillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  calendarPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  calendarPillActive: {
    borderColor: '#17365D',
    backgroundColor: '#EFF6FF',
  },
  calendarPillDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  calendarPillText: {
    fontSize: 11,
    color: '#475569',
  },
  calendarPillTextActive: {
    color: '#17365D',
    fontWeight: '700',
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 4,
  },
  toggleLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1E293B',
  },
  dateTimeGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  dateTimeCol: {
    flex: 1,
  },
  rsvpCardContainer: {
    marginTop: 14,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    gap: 10,
  },
  rsvpCardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rsvpCardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rsvpCardTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    letterSpacing: 0.4,
  },
  checkConflictBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  checkConflictBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4338CA',
  },
  participantDropdownBox: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    overflow: 'hidden',
  },
  participantSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  participantSearchInput: {
    flex: 1,
    fontSize: 12.5,
    color: '#0F172A',
    paddingVertical: 0,
  },
  externalInviteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 9,
    backgroundColor: '#EFF6FF',
    borderBottomWidth: 1,
    borderBottomColor: '#DBEAFE',
  },
  externalInviteText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563EB',
  },
  participantListScroll: {
    maxHeight: 175,
  },
  participantEmptyText: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    paddingVertical: 14,
  },
  participantOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  participantOptionRowSelected: {
    backgroundColor: '#EFF6FF',
  },
  participantOptionName: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#1E293B',
  },
  participantOptionMeta: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  organizerBadge: {
    backgroundColor: '#DBEAFE',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  organizerBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  rsvpMiniTag: {
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
  },
  rsvpMiniTagText: {
    fontSize: 9.5,
    fontWeight: '700',
  },
  attendeesPillWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  attendeePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    maxWidth: '100%',
  },
  attendeePillText: {
    fontSize: 11,
    color: '#1E293B',
    fontWeight: '600',
    maxWidth: 140,
  },
  conflictBanner: {
    borderRadius: 8,
    borderWidth: 1,
    padding: 10,
    gap: 5,
  },
  conflictBannerError: {
    backgroundColor: '#FFF1F2',
    borderColor: '#FECDD3',
  },
  conflictBannerSuccess: {
    backgroundColor: '#ECFDF5',
    borderColor: '#BBF7D0',
  },
  conflictBannerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  conflictBannerErrorTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#9F1239',
  },
  conflictBannerSuccessTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#15803D',
  },
  conflictBulletText: {
    fontSize: 11.5,
    color: '#9F1239',
  },
  suggestedSlotsWrap: {
    marginTop: 4,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#FECDD3',
    gap: 6,
  },
  suggestedSlotsHeading: {
    fontSize: 11,
    fontWeight: '700',
    color: '#881337',
  },
  suggestedSlotsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  suggestedSlotChip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FDA4AF',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  suggestedSlotText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#BE123C',
  },
  saveEventBtn: {
    backgroundColor: '#17365D',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveEventBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  btnDisabled: {
    opacity: 0.6,
  },

  /* Add Calendar Modal */
  colorPaletteRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
    marginBottom: 16,
    flexWrap: 'wrap',
  },
  colorCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorCircleSelected: {
    borderWidth: 2.5,
    borderColor: '#0F172A',
  },

  /* Dropdowns */
  dropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 12,
  },
  dropdownTriggerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  dropdownTriggerText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0F172A',
  },
  dropdownMenu: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 6,
    marginBottom: 14,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 8,
    elevation: 3,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  dropdownItemActive: {
    backgroundColor: '#EFF6FF',
  },
  dropdownItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  dropdownItemText: {
    fontSize: 13,
    fontWeight: '500',
    color: '#334155',
  },
  dropdownItemTextActive: {
    fontWeight: '700',
    color: '#2563EB',
  },
  colorDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },

  /* Inline Add Calendar inside Dropdown */
  inlineAddCalDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: 6,
  },
  inlineAddCalTriggerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
  },
  inlineAddCalTriggerText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#2563EB',
  },
  inlineAddCalBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 12,
    marginTop: 4,
  },
  inlineAddCalLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 6,
  },
  inlineAddCalInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    color: '#0F172A',
    marginBottom: 10,
  },
  inlineColorRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
    flexWrap: 'wrap',
  },
  inlineColorDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineColorDotActive: {
    borderWidth: 2.5,
    borderColor: '#0F172A',
  },
  inlineAddCalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  inlineCancelBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#E2E8F0',
  },
  inlineCancelText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  inlineSaveBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#17365D',
  },
  inlineSaveText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  /* Timing Card & Date Shortcuts */
  timingCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  timingHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  timingSectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  dateShortcutsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  dateShortcutPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  dateShortcutText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2563EB',
  },

  /* Meeting Card Box */
  meetingToggleCard: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  meetingToggleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  meetingToggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  meetingToggleTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#166534',
  },
  meetingToggleDesc: {
    fontSize: 11,
    color: '#15803D',
    marginTop: 6,
    lineHeight: 16,
  },

  /* Timezone Selector Bar */
  timezoneBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  timezoneBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  timezoneBarLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  timezoneBarValue: {
    fontSize: 12,
    fontWeight: '700',
    color: '#17365D',
    flex: 1,
  },

  /* My Calendars & Shared Calendars Card */
  myCalendarsCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  myCalendarsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  myCalendarsToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    paddingVertical: 2,
  },
  myCalendarsTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.6,
  },
  myCalendarsCountBadge: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: 10,
  },
  myCalendarsCountText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  myCalendarsAddBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  myCalendarsList: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 6,
  },
  myCalendarsEmptyText: {
    fontSize: 12,
    color: '#94A3B8',
    fontStyle: 'italic',
    paddingVertical: 4,
  },
  myCalendarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 5,
    paddingHorizontal: 4,
  },
  myCalendarRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flex: 1,
    minWidth: 0,
  },
  calCheckbox: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  calCheckboxChecked: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  calColorDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  calNameText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1E293B',
    flexShrink: 1,
  },
  myCalendarRowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginLeft: 8,
  },
  calRowActionBtn: {
    padding: 5,
    borderRadius: 6,
    backgroundColor: '#F8FAFC',
  },
  sharedCalSection: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 6,
  },
  sharedCalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  sharedCalCountText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#94A3B8',
  },
  sharedCalLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  sharedPermBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  sharedPermBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },

  /* Share Calendar Modal */
  shareModalSheet: {
    maxHeight: '85%',
  },
  shareTargetTabs: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    padding: 3,
    marginBottom: 10,
  },
  shareTargetTab: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center',
  },
  shareTargetTabActive: {
    backgroundColor: '#FFFFFF',
  },
  shareTargetTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
  },
  shareTargetTabTextActive: {
    color: '#17365D',
  },
  shareSelectableList: {
    maxHeight: 160,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    marginTop: 6,
    marginBottom: 8,
    overflow: 'hidden',
  },
  shareUserItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    backgroundColor: '#FFFFFF',
  },
  shareUserItemSelected: {
    backgroundColor: '#EFF6FF',
  },
  shareUserName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1E293B',
  },
  shareUserSub: {
    fontSize: 11,
    color: '#64748B',
  },
  sharePermChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  sharePermChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  sharePermChipActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2563EB',
  },
  sharePermChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  sharePermChipTextActive: {
    color: '#1D4ED8',
    fontWeight: '700',
  },
  existingShareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
    marginTop: 6,
  },
  existingSharePermRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 6,
  },
  existingSharePermPill: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  existingSharePermPillActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  existingSharePermText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#475569',
  },
  existingSharePermTextActive: {
    color: '#FFFFFF',
  },
  revokeShareBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FFE4E6',
  },
  revokeShareText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#BE123C',
  },
});
