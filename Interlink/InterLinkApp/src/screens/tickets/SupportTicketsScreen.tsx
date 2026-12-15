import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  TextInput,
  Switch,
} from 'react-native';
import {
  Ticket,
  Plus,
  Search,
  X,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Tag,
  User,
  Building,
  Layers,
  MessageSquare,
  Paperclip,
  Send,
  RotateCcw,
  SlidersHorizontal,
  TriangleExclamationPoint,
  ShieldExclamationPoint,
  TrendingUp,
  ListChecks,
  Folder,
  FileText,
  RefreshCw,
} from 'lucide-react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { pick, types, isErrorWithCode, errorCodes } from '@react-native-documents/picker';
import { theme } from '../../constants/theme';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { NoPermissionView } from '../../components/common/NoPermissionView';
import { AppHeader } from '../../components/common/AppHeader';
import { usePermissionStore } from '../../store/permissionStore';
import { useAuthStore } from '../../store/authStore';
import { fetchCompanies, switchCompanyApi, CompanyItem } from '../../api/masterApi';
import {
  fetchTicketMetadata,
  fetchTicketQueueSummary,
  fetchTickets,
  fetchTicketById,
  createTicketApi,
  updateTicketApi,
  addTicketCommentApi,
  escalateTicketApi,
  reopenTicketApi,
  createOrLinkTicketTaskApi,
  fetchTicketKbSuggestions,
  recordTicketKbDeflectionApi,
  fetchTicketReportsApi,
  TicketMetadata,
  TicketQueueSummaryCounts,
  TicketQueue,
  TicketItem,
  TicketDetailItem,
  TicketKbSuggestion,
  TicketReportData,
} from '../../api/ticketApi';

type TicketScope =
  | 'all'
  | 'my_requests'
  | 'assigned_to_me'
  | 'unassigned'
  | 'escalated'
  | 'sla_breached';

type DetailTab = 'conversation' | 'overview' | 'timeline';

interface PickedFile {
  uri: string;
  name: string;
  size: number;
  type: string;
}

const STATUS_META: Record<string, { label: string; bg: string; text: string; border: string }> = {
  open: { label: 'Open', bg: '#EFF6FF', text: '#1D4ED8', border: '#BFDBFE' },
  in_progress: { label: 'In Progress', bg: '#EEF2FF', text: '#4338CA', border: '#C7D2FE' },
  pending_requester: { label: 'Pending Requester', bg: '#FFFBEB', text: '#B45309', border: '#FDE68A' },
  escalated: { label: 'Escalated', bg: '#FFF1F2', text: '#BE123C', border: '#FECDD3' },
  resolved: { label: 'Resolved', bg: '#ECFDF5', text: '#15803D', border: '#BBF7D0' },
  closed: { label: 'Closed', bg: '#F1F5F9', text: '#475569', border: '#CBD5E1' },
  merged: { label: 'Merged', bg: '#FAF5FF', text: '#7E22CE', border: '#E9D5FF' },
};

const PRIORITY_META: Record<string, { label: string; bg: string; text: string; border: string }> = {
  low: { label: 'Low', bg: '#F8FAFC', text: '#64748B', border: '#E2E8F0' },
  medium: { label: 'Medium', bg: '#F0F9FF', text: '#0369A1', border: '#BAE6FD' },
  high: { label: 'High', bg: '#FFFBEB', text: '#B45309', border: '#FDE68A' },
  urgent: { label: 'Urgent', bg: '#FFF1F2', text: '#BE123C', border: '#FECDD3' },
};

const STATUS_OPTIONS = [
  { value: '', label: 'All Statuses' },
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'pending_requester', label: 'Pending Requester' },
  { value: 'escalated', label: 'Escalated' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
];

const PRIORITY_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
];

const formatCompactDuration = (mins?: number | null): string => {
  if (mins === null || mins === undefined || isNaN(Number(mins))) return '—';
  const m = Math.round(Number(mins));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h < 24) return rem > 0 ? `${h}h ${rem}m` : `${h}h`;
  const d = Math.floor(h / 24);
  const remH = h % 24;
  return remH > 0 ? `${d}d ${remH}h` : `${d}d`;
};

const formatDateTime = (dateStr?: string | null): string => {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return String(dateStr);
  return `${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
};

const getSlaSummary = (ticket: TicketItem) => {
  const closedStates = ['resolved', 'closed', 'merged'];
  if (closedStates.includes(ticket.status)) {
    if (ticket.resolution_breached) {
      return { label: 'SLA Missed', bg: '#FFF1F2', text: '#BE123C', border: '#FECDD3' };
    }
    return { label: 'SLA Met', bg: '#ECFDF5', text: '#15803D', border: '#BBF7D0' };
  }
  if (ticket.sla_paused_at || ticket.status === 'pending_requester') {
    return { label: 'SLA Paused', bg: '#FFFBEB', text: '#B45309', border: '#FDE68A' };
  }
  if (ticket.resolution_breached || ticket.first_response_breached) {
    return { label: 'SLA Breached', bg: '#E11D48', text: '#FFFFFF', border: '#E11D48' };
  }
  if (!ticket.resolution_due_at) {
    return { label: 'No SLA', bg: '#F8FAFC', text: '#94A3B8', border: '#E2E8F0' };
  }
  const diffMins = Math.round((new Date(ticket.resolution_due_at).getTime() - Date.now()) / 60000);
  if (diffMins <= 0) {
    return { label: 'Overdue', bg: '#E11D48', text: '#FFFFFF', border: '#E11D48' };
  }
  const atRisk = Boolean(ticket.sla_warning_sent_at) || diffMins <= 60;
  return {
    label: `${formatCompactDuration(diffMins)} left`,
    bg: atRisk ? '#FFFBEB' : '#F8FAFC',
    text: atRisk ? '#B45309' : '#475569',
    border: atRisk ? '#FDE68A' : '#E2E8F0',
  };
};

export const SupportTicketsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();
  const { activeCompanyId, activeCompany, user, switchCompany: storeSwitchCompany } = useAuthStore();
  const { hasPermission, isAdmin } = usePermissionStore();

  const canReadTickets = hasPermission('tickets', 'read');

  // Workspace / company state
  const [companies, setCompanies] = useState<CompanyItem[]>([]);
  const [isCompanyModalOpen, setIsCompanyModalOpen] = useState(false);
  const [currentCompanyId, setCurrentCompanyId] = useState<number>(
    activeCompanyId || user?.company_id || 1
  );

  // Core data state
  const [metadata, setMetadata] = useState<TicketMetadata>({
    permissions: {},
    categories: [],
    queues: [],
    slaPolicies: [],
    users: [],
    departments: [],
    labels: [],
    projects: [],
  });
  const [queueSummary, setQueueSummary] = useState<TicketQueueSummaryCounts>({});
  const [queuesList, setQueuesList] = useState<TicketQueue[]>([]);
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Filters & search
  const [scope, setScope] = useState<TicketScope>('all');
  const [selectedQueueId, setSelectedQueueId] = useState<string>('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [showFilterBar, setShowFilterBar] = useState(false);
  const [openFilterDropdown, setOpenFilterDropdown] = useState<'status' | 'priority' | 'category' | null>(null);

  // Create ticket modal state
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createDropdown, setCreateDropdown] = useState<
    'priority' | 'requester' | 'team' | 'queue' | 'assignee' | 'sla' | 'project' | null
  >(null);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
  const [requesterId, setRequesterId] = useState<string>(user?.id ? String(user.id) : '');
  const [assignedTeamId, setAssignedTeamId] = useState<string>('');
  const [queueId, setQueueId] = useState<string>('');
  const [assigneeId, setAssigneeId] = useState<string>('');
  const [slaPolicyId, setSlaPolicyId] = useState<string>('');
  const [projectId, setProjectId] = useState<string>('');
  const [selectedLabels, setSelectedLabels] = useState<number[]>([]);
  const [createFiles, setCreateFiles] = useState<PickedFile[]>([]);
  const [kbSuggestions, setKbSuggestions] = useState<TicketKbSuggestion[]>([]);
  const [viewedKbIds, setViewedKbIds] = useState<number[]>([]);
  const [submittingCreate, setSubmittingCreate] = useState(false);

  // Detail modal state
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState<TicketDetailItem | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('conversation');
  const [detailDropdown, setDetailDropdown] = useState<'status' | 'priority' | 'assignee' | 'queue' | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [replyVisibility, setReplyVisibility] = useState<'public_reply' | 'internal_note'>('public_reply');
  const [markResolvedOnReply, setMarkResolvedOnReply] = useState(false);
  const [replyFiles, setReplyFiles] = useState<PickedFile[]>([]);
  const [postingReply, setPostingReply] = useState(false);

  // Sub-modals inside Detail: Escalate, Reopen, Linked Task
  const [escalateModalOpen, setEscalateModalOpen] = useState(false);
  const [escalateReason, setEscalateReason] = useState('');
  const [escalateTargetId, setEscalateTargetId] = useState<string>('');
  const [reopenModalOpen, setReopenModalOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [linkTaskModalOpen, setLinkTaskModalOpen] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState('medium');
  const [submittingAction, setSubmittingAction] = useState(false);

  // Reports modal state
  const [reportsModalOpen, setReportsModalOpen] = useState(false);
  const [reportDays, setReportDays] = useState<number>(30);
  const [reportQueueId, setReportQueueId] = useState<string>('');
  const [reportCategoryId, setReportCategoryId] = useState<string>('');
  const [reportTableTab, setReportTableTab] = useState<'queues' | 'agents'>('queues');
  const [reportSearch, setReportSearch] = useState<string>('');
  const [reportDropdown, setReportDropdown] = useState<'queue' | 'category' | null>(null);
  const [reportData, setReportData] = useState<TicketReportData | null>(null);
  const [reportLoading, setReportLoading] = useState(false);

  useEffect(() => {
    if (activeCompanyId && activeCompanyId !== currentCompanyId) {
      setCurrentCompanyId(activeCompanyId);
    }
  }, [activeCompanyId, currentCompanyId]);

  useEffect(() => {
    if (route.params?.openCreate) {
      setCreateModalOpen(true);
      navigation.setParams({ openCreate: undefined });
    }
  }, [route.params?.openCreate, navigation]);

  const currentCompanyObj = useMemo(() => {
    return (
      companies.find((c) => c.id === currentCompanyId) ||
      user?.companies?.find((c) => c.id === currentCompanyId) ||
      activeCompany ||
      null
    );
  }, [companies, currentCompanyId, user?.companies, activeCompany]);

  const isAgent = Boolean(
    isAdmin ||
      metadata.permissions?.isAgent ||
      metadata.permissions?.isAdmin ||
      hasPermission('tickets', 'update')
  );
  const canWrite = Boolean(
    isAdmin ||
      metadata.permissions?.canWrite ||
      metadata.permissions?.isAdmin ||
      hasPermission('tickets', 'write')
  );

  const loadMetadataAndSummary = useCallback(async (compId: number) => {
    try {
      const [metaRes, sumRes, compRes] = await Promise.all([
        fetchTicketMetadata(compId).catch(() => null),
        fetchTicketQueueSummary(compId).catch(() => null),
        fetchCompanies().catch(() => null),
      ]);

      if (compRes?.success && Array.isArray((compRes as any).companies)) {
        setCompanies((compRes as any).companies);
      } else if (compRes?.success && Array.isArray((compRes as any).data)) {
        setCompanies((compRes as any).data);
      } else if (Array.isArray(compRes)) {
        setCompanies(compRes as any);
      }

      if (metaRes?.success && metaRes.data) {
        setMetadata(metaRes.data);
        const cats = metaRes.data.categories || [];
        if (cats.length > 0 && !categoryId) {
          setCategoryId(String(cats[0].id));
          if (cats[0].default_priority) setPriority(cats[0].default_priority);
        }
      }
      if (sumRes?.success) {
        setQueueSummary(sumRes.summary || {});
        setQueuesList(sumRes.queues || []);
      }
    } catch {
      // handled cleanly by individual queries
    }
  }, [categoryId]);

  const loadTicketsList = useCallback(async (compId: number, silent = false) => {
    if (!silent) setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetchTickets(
        {
          scope,
          queue_id: selectedQueueId || undefined,
          status: statusFilter || undefined,
          priority: priorityFilter || undefined,
          category_id: categoryFilter || undefined,
          search: search.trim() || undefined,
          page: 1,
          limit: 50,
        },
        compId
      );
      if (res.success) {
        setTickets(Array.isArray(res.tickets) ? res.tickets : []);
      } else {
        setTickets([]);
        setErrorMsg(res.message || 'Failed to load support tickets.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to load support tickets.';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [scope, selectedQueueId, statusFilter, priorityFilter, categoryFilter, search]);

  useEffect(() => {
    if (!canReadTickets) return;
    loadMetadataAndSummary(currentCompanyId);
  }, [canReadTickets, currentCompanyId, loadMetadataAndSummary]);

  useEffect(() => {
    if (!canReadTickets) return;
    const t = setTimeout(() => {
      loadTicketsList(currentCompanyId);
    }, 180);
    return () => clearTimeout(t);
  }, [canReadTickets, currentCompanyId, loadTicketsList]);

  // Live KB suggestions while composing Create Ticket
  useEffect(() => {
    if (!createModalOpen) return;
    const text = `${subject.trim()} ${description.trim()}`.trim();
    if (text.length < 3) {
      setKbSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      const cat = metadata.categories.find((c) => String(c.id) === String(categoryId));
      const res = await fetchTicketKbSuggestions(
        {
          subject: subject.trim(),
          description: description.trim(),
          category_name: cat?.name || '',
        },
        currentCompanyId
      ).catch(() => null);
      if (res?.success && Array.isArray(res.suggestions)) {
        setKbSuggestions(res.suggestions.slice(0, 4));
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [createModalOpen, subject, description, categoryId, metadata.categories, currentCompanyId]);

  const onRefresh = () => {
    setRefreshing(true);
    loadMetadataAndSummary(currentCompanyId);
    loadTicketsList(currentCompanyId, true);
  };

  const handleSelectCompany = async (comp: CompanyItem) => {
    setCurrentCompanyId(comp.id);
    setIsCompanyModalOpen(false);
    await switchCompanyApi(comp.id).catch(() => null);
    await storeSwitchCompany(comp.id).catch(() => null);
  };

  const clearFilters = () => {
    setScope('all');
    setSelectedQueueId('');
    setSearch('');
    setStatusFilter('');
    setPriorityFilter('');
    setCategoryFilter('');
    setOpenFilterDropdown(null);
  };

  const hasActiveFilters = Boolean(
    scope !== 'all' || selectedQueueId || search.trim() || statusFilter || priorityFilter || categoryFilter
  );

  // Category auto-defaults in Create Ticket
  const handleSelectCategory = (val: string) => {
    setCategoryId(val);
    const cat = metadata.categories.find((c) => String(c.id) === String(val));
    if (cat) {
      if (cat.default_priority) setPriority(cat.default_priority);
      if (cat.default_queue_id && isAgent) setQueueId(String(cat.default_queue_id));
      if (cat.default_sla_policy_id && isAgent) setSlaPolicyId(String(cat.default_sla_policy_id));
    }
  };

  const expectedSla = useMemo(() => {
    if (slaPolicyId) {
      return metadata.slaPolicies.find((s) => String(s.id) === String(slaPolicyId)) || null;
    }
    return (
      metadata.slaPolicies.find(
        (s) =>
          s.is_active &&
          (s.category_id === null || String(s.category_id) === String(categoryId)) &&
          (s.priority === 'all' || s.priority === priority)
      ) ||
      metadata.slaPolicies.find((s) => s.is_default) ||
      null
    );
  }, [slaPolicyId, metadata.slaPolicies, categoryId, priority]);

  const handlePickFiles = async (target: 'create' | 'reply') => {
    try {
      const picked = await pick({ type: [types.allFiles], allowMultiSelection: true });
      if (!picked || picked.length === 0) return;
      const mapped: PickedFile[] = picked.map((p) => ({
        uri: p.uri,
        name: p.name || 'attachment',
        size: p.size || 0,
        type: p.type || 'application/octet-stream',
      }));
      if (target === 'create') {
        setCreateFiles((prev) => [...prev, ...mapped].slice(0, 10));
      } else {
        setReplyFiles((prev) => [...prev, ...mapped].slice(0, 10));
      }
    } catch (err) {
      if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) return;
      Alert.alert('Attachment Error', 'Unable to pick files.');
    }
  };

  const resetCreateForm = () => {
    setCreateDropdown(null);
    setSubject('');
    setDescription('');
    const firstCat = metadata.categories[0];
    setCategoryId(firstCat ? String(firstCat.id) : '');
    setPriority(firstCat?.default_priority || 'medium');
    setRequesterId(user?.id ? String(user.id) : '');
    setAssignedTeamId('');
    setQueueId('');
    setAssigneeId('');
    setSlaPolicyId('');
    setProjectId('');
    setSelectedLabels([]);
    setCreateFiles([]);
    setKbSuggestions([]);
    setViewedKbIds([]);
  };

  const handleSubmitCreate = async () => {
    if (!subject.trim()) {
      Alert.alert('Required Field', 'Please enter a ticket subject.');
      return;
    }
    if (!canWrite) {
      Alert.alert('Permission Denied', 'You do not have permission to create tickets.');
      return;
    }

    try {
      setSubmittingCreate(true);
      const fd = new FormData();
      fd.append('subject', subject.trim());
      fd.append('description', description);
      if (categoryId) fd.append('category_id', categoryId);
      fd.append('priority', priority);
      if (isAgent && requesterId) fd.append('requester_id', requesterId);
      if (queueId) fd.append('queue_id', queueId);
      if (isAgent && assigneeId) fd.append('assignee_id', assigneeId);
      if (assignedTeamId) fd.append('assigned_team_id', assignedTeamId);
      if (projectId) fd.append('project_id', projectId);
      if (isAgent && slaPolicyId) fd.append('sla_policy_id', slaPolicyId);
      if (selectedLabels.length > 0) fd.append('labels', JSON.stringify(selectedLabels));
      if (viewedKbIds.length > 0) fd.append('viewed_kb_article_ids', JSON.stringify(viewedKbIds));
      createFiles.forEach((f) => fd.append('attachments', f as any));

      const res = await createTicketApi(fd, currentCompanyId);
      if (res.success) {
        Alert.alert('Ticket Created', res.message || 'Support ticket submitted successfully.');
        setCreateModalOpen(false);
        resetCreateForm();
        loadMetadataAndSummary(currentCompanyId);
        loadTicketsList(currentCompanyId);
      } else {
        Alert.alert('Error', res.message || 'Failed to create ticket.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to create ticket.';
      Alert.alert('Error', msg);
    } finally {
      setSubmittingCreate(false);
    }
  };

  const handleQuickAssignToMe = async (ticket: TicketItem) => {
    if (!user?.id) return;
    try {
      const res = await updateTicketApi(
        ticket.id,
        {
          assignee_id: user.id,
          status: ticket.status === 'open' ? 'in_progress' : ticket.status,
        },
        currentCompanyId
      );
      if (res.success) {
        loadMetadataAndSummary(currentCompanyId);
        loadTicketsList(currentCompanyId, true);
      } else {
        Alert.alert('Error', res.message || 'Failed to assign ticket.');
      }
    } catch {
      Alert.alert('Error', 'Failed to assign ticket.');
    }
  };

  const handleQuickResolve = async (ticket: TicketItem) => {
    try {
      const res = await updateTicketApi(
        ticket.id,
        { status: 'resolved' },
        currentCompanyId
      );
      if (res.success) {
        Alert.alert('Resolved', `${ticket.ticket_code} marked as Resolved.`);
        loadMetadataAndSummary(currentCompanyId);
        loadTicketsList(currentCompanyId, true);
      } else {
        Alert.alert('Error', res.message || 'Failed to resolve ticket.');
      }
    } catch {
      Alert.alert('Error', 'Failed to resolve ticket.');
    }
  };

  const openTicketDetail = async (ticketId: number) => {
    setDetailModalOpen(true);
    setDetailLoading(true);
    setDetailTab('conversation');
    setDetailDropdown(null);
    setReplyBody('');
    setReplyFiles([]);
    setReplyVisibility('public_reply');
    setMarkResolvedOnReply(false);
    try {
      const res = await fetchTicketById(ticketId, currentCompanyId);
      if (res.success && res.ticket) {
        setSelectedTicket(res.ticket);
      } else {
        Alert.alert('Error', res.message || 'Failed to load ticket details.');
        setDetailModalOpen(false);
      }
    } catch {
      Alert.alert('Error', 'Failed to load ticket details.');
      setDetailModalOpen(false);
    } finally {
      setDetailLoading(false);
    }
  };

  const refreshSelectedTicket = async () => {
    if (!selectedTicket) return;
    const res = await fetchTicketById(selectedTicket.id, currentCompanyId).catch(() => null);
    if (res?.success && res.ticket) setSelectedTicket(res.ticket);
    loadMetadataAndSummary(currentCompanyId);
    loadTicketsList(currentCompanyId, true);
  };

  const handleDetailPatch = async (patch: Record<string, any>, successMsg?: string) => {
    if (!selectedTicket) return;
    try {
      const res = await updateTicketApi(selectedTicket.id, patch, currentCompanyId);
      if (res.success) {
        if (successMsg) {
          Alert.alert('Updated', successMsg);
        }
        await refreshSelectedTicket();
      } else {
        Alert.alert('Update Failed', res.message || 'Could not update ticket.');
      }
    } catch {
      Alert.alert('Update Failed', 'Could not update ticket.');
    }
  };

  const handlePostReply = async () => {
    if (!selectedTicket || !replyBody.trim()) {
      Alert.alert('Required', 'Please enter a reply or note.');
      return;
    }
    try {
      setPostingReply(true);
      const fd = new FormData();
      fd.append('body', replyBody.trim());
      fd.append('visibility', isAgent ? replyVisibility : 'public_reply');
      if (markResolvedOnReply && isAgent && replyVisibility === 'public_reply') {
        fd.append('mark_resolved', 'true');
        fd.append('is_resolution', 'true');
      }
      replyFiles.forEach((f) => fd.append('attachments', f as any));

      const res = await addTicketCommentApi(selectedTicket.id, fd, currentCompanyId);
      if (res.success) {
        setReplyBody('');
        setReplyFiles([]);
        setMarkResolvedOnReply(false);
        await refreshSelectedTicket();
      } else {
        Alert.alert('Error', res.message || 'Failed to post reply.');
      }
    } catch {
      Alert.alert('Error', 'Failed to post reply.');
    } finally {
      setPostingReply(false);
    }
  };

  const handleConfirmEscalate = async () => {
    if (!selectedTicket) return;
    try {
      setSubmittingAction(true);
      const res = await escalateTicketApi(
        selectedTicket.id,
        {
          escalate_to_id: escalateTargetId ? Number(escalateTargetId) : undefined,
          reason: escalateReason.trim() || 'Manual escalation triggered',
        },
        currentCompanyId
      );
      if (res.success) {
        setEscalateModalOpen(false);
        setEscalateReason('');
        setEscalateTargetId('');
        await refreshSelectedTicket();
      } else {
        Alert.alert('Error', res.message || 'Escalation failed.');
      }
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleConfirmReopen = async () => {
    if (!selectedTicket) return;
    try {
      setSubmittingAction(true);
      const res = await reopenTicketApi(
        selectedTicket.id,
        { reason: reopenReason.trim() || 'Reopened for follow-up' },
        currentCompanyId
      );
      if (res.success) {
        setReopenModalOpen(false);
        setReopenReason('');
        await refreshSelectedTicket();
      } else {
        Alert.alert('Error', res.message || 'Failed to reopen ticket.');
      }
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleConfirmLinkTask = async () => {
    if (!selectedTicket) return;
    try {
      setSubmittingAction(true);
      const res = await createOrLinkTicketTaskApi(
        selectedTicket.id,
        {
          title:
            newTaskTitle.trim() || `[${selectedTicket.ticket_code}] ${selectedTicket.subject}`,
          project_id: selectedTicket.project_id || null,
          priority: newTaskPriority,
        },
        currentCompanyId
      );
      if (res.success) {
        setLinkTaskModalOpen(false);
        setNewTaskTitle('');
        await refreshSelectedTicket();
      } else {
        Alert.alert('Error', res.message || 'Failed to create linked task.');
      }
    } finally {
      setSubmittingAction(false);
    }
  };

  const openReports = async (
    days: number = reportDays,
    qId: string = reportQueueId,
    cId: string = reportCategoryId
  ) => {
    setReportsModalOpen(true);
    setReportLoading(true);
    setReportDays(days);
    setReportQueueId(qId);
    setReportCategoryId(cId);
    try {
      const res = await fetchTicketReportsApi(
        {
          days,
          queue_id: qId || undefined,
          category_id: cId || undefined,
        },
        currentCompanyId
      );
      if (res.success) {
        setReportData(res.reports || res.data || null);
      } else {
        Alert.alert('Error', res.message || 'Failed to load ticket reports.');
      }
    } finally {
      setReportLoading(false);
    }
  };

  const scopeTabs: Array<{ key: TicketScope; label: string; count?: number }> = [
    { key: 'all', label: 'All Tickets', count: queueSummary.active_total },
    { key: 'my_requests', label: 'My Requests', count: queueSummary.my_requests_count },
    ...(isAgent
      ? [
          {
            key: 'assigned_to_me' as TicketScope,
            label: 'Assigned to Me',
            count: queueSummary.assigned_to_me_count,
          },
          { key: 'unassigned' as TicketScope, label: 'Unassigned', count: queueSummary.unassigned },
          { key: 'escalated' as TicketScope, label: 'Escalated', count: queueSummary.escalated_count },
          {
            key: 'sla_breached' as TicketScope,
            label: 'SLA Breached',
            count: queueSummary.sla_breached_count,
          },
        ]
      : []),
  ];

  const renderTicketCard = ({ item }: { item: TicketItem }) => {
    const st = STATUS_META[item.status] || STATUS_META.open;
    const pr = PRIORITY_META[item.priority] || PRIORITY_META.medium;
    const sla = getSlaSummary(item);
    const isBreached = Boolean(item.first_response_breached || item.resolution_breached);
    const isUrgent = (item.priority || '').toLowerCase() === 'urgent';
    const accentColor = isBreached ? '#E11D48' : isUrgent ? '#DC2626' : st.text;

    return (
      <TouchableOpacity
        style={[
          styles.ticketCard,
          { borderLeftColor: accentColor },
          isBreached && styles.ticketCardBreached,
        ]}
        activeOpacity={0.85}
        onPress={() => openTicketDetail(item.id)}
      >
        {/* Top Row: Code Badge, Reopen Tag, SLA Pill */}
        <View style={styles.ticketTopRow}>
          <View style={styles.ticketCodeRow}>
            <View style={styles.ticketCodePill}>
              <Text style={styles.ticketCode}>{item.ticket_code}</Text>
            </View>
            {Number(item.reopened_count || 0) > 0 && (
              <View style={styles.reopenTag}>
                <Text style={styles.reopenTagText}>×{item.reopened_count}</Text>
              </View>
            )}
          </View>
          <View style={[styles.slaPill, { backgroundColor: sla.bg, borderColor: sla.border }]}>
            <Clock size={10} color={sla.text} />
            <Text style={[styles.slaPillText, { color: sla.text }]}>{sla.label}</Text>
          </View>
        </View>

        {/* Subject */}
        <Text style={styles.ticketSubject} numberOfLines={2}>
          {item.subject}
        </Text>

        {/* Badges Row */}
        <View style={styles.badgesRow}>
          <View style={[styles.statusBadge, { backgroundColor: st.bg, borderColor: st.border }]}>
            <Text style={[styles.statusBadgeText, { color: st.text }]}>{st.label}</Text>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: pr.bg, borderColor: pr.border }]}>
            <Text style={[styles.statusBadgeText, { color: pr.text }]}>{pr.label}</Text>
          </View>
          {Boolean(item.category_name) && (
            <View style={styles.categoryChip}>
              <View
                style={[
                  styles.categoryDot,
                  { backgroundColor: item.category_color || '#2878C7' },
                ]}
              />
              <Text style={styles.categoryChipText} numberOfLines={1}>
                {item.category_name}
              </Text>
            </View>
          )}
          {Boolean(item.queue_name) && (
            <View style={styles.queueChip}>
              <Text style={styles.queueChipText} numberOfLines={1}>
                {item.queue_name}
              </Text>
            </View>
          )}
        </View>

        {/* Footer Metadata */}
        <View style={styles.ticketFooter}>
          <View style={styles.ticketFooterLeft}>
            <View style={styles.ticketMetaRow}>
              <Text style={styles.ticketMetaText} numberOfLines={1}>
                By {item.requester_name || 'User'}
              </Text>
              <View
                style={[
                  styles.assigneeMiniPill,
                  !item.assignee_name && styles.assigneeMiniPillUnassigned,
                ]}
              >
                <Text
                  style={[
                    styles.assigneeMiniText,
                    !item.assignee_name && styles.assigneeMiniTextUnassigned,
                  ]}
                  numberOfLines={1}
                >
                  {item.assignee_name ? item.assignee_name : 'Unassigned'}
                </Text>
              </View>
            </View>
            <View style={styles.ticketCountsRow}>
              {Number(item.comment_count || 0) > 0 && (
                <View style={styles.countChip}>
                  <MessageSquare size={11} color="#64748B" />
                  <Text style={styles.countChipText}>{item.comment_count}</Text>
                </View>
              )}
              {Number(item.linked_task_count || 0) > 0 && (
                <View style={styles.countChip}>
                  <ListChecks size={11} color="#059669" />
                  <Text style={[styles.countChipText, { color: '#059669' }]}>
                    {item.linked_task_count} task
                  </Text>
                </View>
              )}
            </View>
          </View>

          {!item.assignee_id && isAgent && !['resolved', 'closed', 'merged'].includes(item.status) && (
            <TouchableOpacity
              style={styles.assignMeBtn}
              onPress={() => handleQuickAssignToMe(item)}
              activeOpacity={0.8}
            >
              <Text style={styles.assignMeBtnText}>Assign Me</Text>
            </TouchableOpacity>
          )}
          {Boolean(item.assignee_id) &&
            isAgent &&
            !['resolved', 'closed', 'merged'].includes(item.status) &&
            (isAdmin ||
              Boolean(metadata.permissions?.isAdmin) ||
              Number(item.assignee_id) === Number(user?.id)) && (
              <TouchableOpacity
                style={styles.resolveQuickBtn}
                onPress={() => handleQuickResolve(item)}
                activeOpacity={0.8}
              >
                <Check size={12} color="#FFFFFF" strokeWidth={2.8} />
                <Text style={styles.resolveQuickBtnText}>Resolve</Text>
              </TouchableOpacity>
            )}
        </View>
      </TouchableOpacity>
    );
  };

  if (!canReadTickets) {
    return (
      <NoPermissionView
        moduleName="Support Tickets"
        headerTitle="Support Tickets"
        onBackPress={() => navigation.goBack()}
      />
    );
  }

  return (
    <ScreenWrapper dark={false} edges={['right', 'bottom', 'left']} statusBarStyle="light-content">
      <AppHeader
        title="Support Tickets"
        showBack={navigation.canGoBack()}
        onBackPress={() => navigation.goBack()}
        backgroundColor={theme.colors.primary}
        curveRadius={65}
        rightElement={
          <View style={styles.headerActions}>
            <TouchableOpacity
              style={styles.headerIconBtn}
              onPress={() => openReports(reportDays)}
              activeOpacity={0.8}
              accessibilityLabel="Ticket Reports"
            >
              <TrendingUp size={17} color="#FFFFFF" strokeWidth={2.2} />
            </TouchableOpacity>
            {canWrite && (
              <TouchableOpacity
                style={styles.headerAddBtn}
                onPress={() => {
                  resetCreateForm();
                  setCreateModalOpen(true);
                }}
                activeOpacity={0.8}
                accessibilityLabel="Create Support Ticket"
              >
                <Plus size={18} color="#FFFFFF" strokeWidth={2.5} />
              </TouchableOpacity>
            )}
          </View>
        }
      />

      {/* Workspace / Company Switcher Banner */}
      <TouchableOpacity
        style={styles.workspaceBanner}
        onPress={() => setIsCompanyModalOpen(true)}
        activeOpacity={0.75}
      >
        <View style={styles.workspaceLeft}>
          <Building size={14} color="#2878C7" />
          <Text style={styles.workspaceLabel}>Workspace:</Text>
          <Text style={styles.workspaceName} numberOfLines={1}>
            {currentCompanyObj?.name || `Company #${currentCompanyId}`}
          </Text>
        </View>
        <View style={styles.workspaceSwitchPill}>
          <Text style={styles.workspaceSwitchText}>Switch</Text>
          <ChevronDown size={12} color="#2878C7" />
        </View>
      </TouchableOpacity>

      {/* Main Content List */}
      <FlatList
        data={tickets}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderTicketCard}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[theme.colors.primary]}
          />
        }
        ListHeaderComponent={
          <View style={styles.listHeader}>
            {/* Views / Scopes Strip */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.scopesRow}
            >
              {scopeTabs.map((t) => {
                const active = scope === t.key && !selectedQueueId;
                return (
                  <TouchableOpacity
                    key={t.key}
                    style={[styles.scopeChip, active && styles.scopeChipActive]}
                    onPress={() => {
                      setScope(t.key);
                      setSelectedQueueId('');
                      setStatusFilter('');
                    }}
                  >
                    <Text style={[styles.scopeChipText, active && styles.scopeChipTextActive]}>
                      {t.label}
                    </Text>
                    {t.count !== undefined && (
                      <View style={[styles.scopeCount, active && styles.scopeCountActive]}>
                        <Text
                          style={[
                            styles.scopeCountText,
                            active && styles.scopeCountTextActive,
                          ]}
                        >
                          {Number(t.count || 0)}
                        </Text>
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* Team Queues Strip (if queues present) */}
            {queuesList.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.queuesRow}
              >
                {queuesList.map((q) => {
                  const active = String(selectedQueueId) === String(q.id);
                  return (
                    <TouchableOpacity
                      key={q.id}
                      style={[styles.queueFilterPill, active && styles.queueFilterPillActive]}
                      onPress={() => {
                        setSelectedQueueId(active ? '' : String(q.id));
                        setScope('all');
                      }}
                    >
                      <Layers size={12} color={active ? '#1D4ED8' : '#64748B'} />
                      <Text
                        style={[
                          styles.queueFilterText,
                          active && styles.queueFilterTextActive,
                        ]}
                      >
                        {q.name} ({Number(q.active_count || 0)})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            {/* Search & Filter Toggle */}
            <View style={styles.searchRow}>
              <View style={styles.searchInputWrap}>
                <Search size={15} color="#94A3B8" />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search TKT code, subject, requester..."
                  placeholderTextColor="#94A3B8"
                  value={search}
                  onChangeText={setSearch}
                />
                {Boolean(search) && (
                  <TouchableOpacity onPress={() => setSearch('')}>
                    <X size={15} color="#94A3B8" />
                  </TouchableOpacity>
                )}
              </View>
              <TouchableOpacity
                style={[styles.filterToggleBtn, showFilterBar && styles.filterToggleBtnActive]}
                onPress={() => {
                  setShowFilterBar(!showFilterBar);
                  setOpenFilterDropdown(null);
                }}
              >
                <SlidersHorizontal
                  size={16}
                  color={showFilterBar ? '#FFFFFF' : '#17365D'}
                />
              </TouchableOpacity>
            </View>

            {/* Expandable Dropdown Filter Bar */}
            {showFilterBar && (
              <View style={styles.filterPanel}>
                <View style={styles.filterDropdownRow}>
                  <TouchableOpacity
                    style={styles.miniDropdownTrigger}
                    onPress={() =>
                      setOpenFilterDropdown(openFilterDropdown === 'status' ? null : 'status')
                    }
                  >
                    <Text style={styles.miniDropdownText} numberOfLines={1}>
                      {STATUS_OPTIONS.find((s) => s.value === statusFilter)?.label ||
                        'All Statuses'}
                    </Text>
                    <ChevronDown size={13} color="#64748B" />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.miniDropdownTrigger}
                    onPress={() =>
                      setOpenFilterDropdown(
                        openFilterDropdown === 'priority' ? null : 'priority'
                      )
                    }
                  >
                    <Text style={styles.miniDropdownText} numberOfLines={1}>
                      {priorityFilter
                        ? PRIORITY_META[priorityFilter]?.label || priorityFilter
                        : 'All Priorities'}
                    </Text>
                    <ChevronDown size={13} color="#64748B" />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.miniDropdownTrigger}
                    onPress={() =>
                      setOpenFilterDropdown(
                        openFilterDropdown === 'category' ? null : 'category'
                      )
                    }
                  >
                    <Text style={styles.miniDropdownText} numberOfLines={1}>
                      {categoryFilter
                        ? metadata.categories.find((c) => String(c.id) === categoryFilter)
                            ?.name || 'Category'
                        : 'All Categories'}
                    </Text>
                    <ChevronDown size={13} color="#64748B" />
                  </TouchableOpacity>
                </View>

                {openFilterDropdown === 'status' && (
                  <View style={styles.dropdownMenu}>
                    {STATUS_OPTIONS.map((opt) => (
                      <TouchableOpacity
                        key={opt.value || 'all'}
                        style={[
                          styles.dropdownOption,
                          statusFilter === opt.value && styles.dropdownOptionSelected,
                        ]}
                        onPress={() => {
                          setStatusFilter(opt.value);
                          setOpenFilterDropdown(null);
                        }}
                      >
                        <Text style={styles.dropdownOptionText}>{opt.label}</Text>
                        {statusFilter === opt.value && <Check size={14} color="#17365D" />}
                      </TouchableOpacity>
                    ))}
                  </View>
                )}

                {openFilterDropdown === 'priority' && (
                  <View style={styles.dropdownMenu}>
                    <TouchableOpacity
                      style={[
                        styles.dropdownOption,
                        !priorityFilter && styles.dropdownOptionSelected,
                      ]}
                      onPress={() => {
                        setPriorityFilter('');
                        setOpenFilterDropdown(null);
                      }}
                    >
                      <Text style={styles.dropdownOptionText}>All Priorities</Text>
                      {!priorityFilter && <Check size={14} color="#17365D" />}
                    </TouchableOpacity>
                    {PRIORITY_OPTIONS.map((opt) => (
                      <TouchableOpacity
                        key={opt.value}
                        style={[
                          styles.dropdownOption,
                          priorityFilter === opt.value && styles.dropdownOptionSelected,
                        ]}
                        onPress={() => {
                          setPriorityFilter(opt.value);
                          setOpenFilterDropdown(null);
                        }}
                      >
                        <Text style={styles.dropdownOptionText}>{opt.label}</Text>
                        {priorityFilter === opt.value && <Check size={14} color="#17365D" />}
                      </TouchableOpacity>
                    ))}
                  </View>
                )}

                {openFilterDropdown === 'category' && (
                  <View style={styles.dropdownMenu}>
                    <TouchableOpacity
                      style={[
                        styles.dropdownOption,
                        !categoryFilter && styles.dropdownOptionSelected,
                      ]}
                      onPress={() => {
                        setCategoryFilter('');
                        setOpenFilterDropdown(null);
                      }}
                    >
                      <Text style={styles.dropdownOptionText}>All Categories</Text>
                      {!categoryFilter && <Check size={14} color="#17365D" />}
                    </TouchableOpacity>
                    {metadata.categories.map((cat) => (
                      <TouchableOpacity
                        key={cat.id}
                        style={[
                          styles.dropdownOption,
                          categoryFilter === String(cat.id) && styles.dropdownOptionSelected,
                        ]}
                        onPress={() => {
                          setCategoryFilter(String(cat.id));
                          setOpenFilterDropdown(null);
                        }}
                      >
                        <Text style={styles.dropdownOptionText}>{cat.name}</Text>
                        {categoryFilter === String(cat.id) && (
                          <Check size={14} color="#17365D" />
                        )}
                      </TouchableOpacity>
                    ))}
                  </View>
                )}

                {hasActiveFilters && (
                  <TouchableOpacity style={styles.resetFiltersBtn} onPress={clearFilters}>
                    <Text style={styles.resetFiltersText}>Reset All Filters</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <View style={styles.emptyBox}>
              <ActivityIndicator size="large" color={theme.colors.primary} />
              <Text style={styles.emptySubtitle}>Loading support tickets...</Text>
            </View>
          ) : errorMsg ? (
            <View style={styles.emptyBox}>
              <TriangleExclamationPoint size={28} color="#E11D48" />
              <Text style={styles.emptyTitle}>Unable to Load Tickets</Text>
              <Text style={styles.emptySubtitle}>{errorMsg}</Text>
              <TouchableOpacity
                style={styles.retryBtn}
                onPress={() => loadTicketsList(currentCompanyId)}
              >
                <RefreshCw size={14} color="#FFFFFF" />
                <Text style={styles.retryBtnText}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.emptyBox}>
              <Ticket size={34} color="#2878C7" />
              <Text style={styles.emptyTitle}>
                {hasActiveFilters ? 'No Matching Tickets' : 'No Support Tickets Yet'}
              </Text>
              <Text style={styles.emptySubtitle}>
                {hasActiveFilters
                  ? 'Try adjusting your search query, queue, or filters.'
                  : 'Submit an internal support ticket for IT, HR, Facilities, or Finance assistance.'}
              </Text>
              {hasActiveFilters ? (
                <TouchableOpacity style={styles.retryBtn} onPress={clearFilters}>
                  <Text style={styles.retryBtnText}>Clear Filters</Text>
                </TouchableOpacity>
              ) : (
                canWrite && (
                  <TouchableOpacity
                    style={styles.retryBtn}
                    onPress={() => {
                      resetCreateForm();
                      setCreateModalOpen(true);
                    }}
                  >
                    <Plus size={14} color="#FFFFFF" />
                    <Text style={styles.retryBtnText}>Create Ticket</Text>
                  </TouchableOpacity>
                )
              )}
            </View>
          )
        }
      />

      {/* CREATE SUPPORT TICKET MODAL */}
      <Modal
        visible={createModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCreateModalOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalSheet, { paddingBottom: 0 }]}>
            <View style={[styles.modalHeader, { flexShrink: 0 }]}>
              <View style={styles.modalIconWrap}>
                <Ticket size={18} color="#17365D" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Create Support Ticket</Text>
                <Text style={styles.modalSub}>
                  Route to IT, HR, Finance, or Operations support
                </Text>
              </View>
              <TouchableOpacity
                style={styles.modalCloseBtn}
                onPress={() => setCreateModalOpen(false)}
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={[styles.modalScroll, { flexShrink: 1 }]}
              contentContainerStyle={styles.modalScrollContent}
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
              showsVerticalScrollIndicator={true}
            >
              {/* Category Chips */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>
                  Category <Text style={styles.requiredAsterisk}>*</Text>
                </Text>
                <View style={styles.chipWrap}>
                  {metadata.categories
                    .filter((c) => c.is_active !== 0 && c.is_active !== false)
                    .map((cat) => {
                      const active = String(categoryId) === String(cat.id);
                      return (
                        <TouchableOpacity
                          key={cat.id}
                          style={[
                            styles.catChip,
                            active && {
                              borderColor: cat.color || '#2878C7',
                              backgroundColor: '#EFF6FF',
                            },
                          ]}
                          onPress={() => handleSelectCategory(String(cat.id))}
                        >
                          <View
                            style={[
                              styles.catDot,
                              { backgroundColor: cat.color || '#2878C7' },
                            ]}
                          />
                          <Text
                            style={[
                              styles.catChipText,
                              active && { color: '#17365D', fontWeight: '700' },
                            ]}
                          >
                            {cat.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                </View>
              </View>

              {/* Subject */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>
                  Subject <Text style={styles.requiredAsterisk}>*</Text>
                </Text>
                <TextInput
                  style={styles.formInput}
                  placeholder="Briefly summarize the issue or request..."
                  placeholderTextColor="#94A3B8"
                  value={subject}
                  onChangeText={setSubject}
                />
              </View>

              {/* Description */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Description</Text>
                <TextInput
                  style={[styles.formInput, styles.formTextarea]}
                  placeholder="Include steps to reproduce, affected systems, or relevant context..."
                  placeholderTextColor="#94A3B8"
                  value={description}
                  onChangeText={setDescription}
                  multiline
                  numberOfLines={4}
                />
              </View>

              {/* Live KB Suggestions */}
              {kbSuggestions.length > 0 && (
                <View style={styles.kbBox}>
                  <View style={styles.kbHeaderRow}>
                    <FileText size={14} color="#1D4ED8" />
                    <Text style={styles.kbHeaderTitle}>
                      Suggested Knowledge Base Articles
                    </Text>
                  </View>
                  {kbSuggestions.map((art) => (
                    <View key={art.id} style={styles.kbCard}>
                      <Text style={styles.kbCardTitle} numberOfLines={2}>
                        {art.title}
                      </Text>
                      {Boolean(art.summary) && (
                        <Text style={styles.kbCardSummary} numberOfLines={2}>
                          {art.summary}
                        </Text>
                      )}
                      <View style={styles.kbActionRow}>
                        <TouchableOpacity
                          onPress={() => {
                            if (!viewedKbIds.includes(art.id)) {
                              setViewedKbIds((prev) => [...prev, art.id]);
                            }
                            Alert.alert(art.title, art.summary || 'Open web KB for full steps.');
                          }}
                        >
                          <Text style={styles.kbViewLink}>Read Summary</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.kbSolvedBtn}
                          onPress={async () => {
                            await recordTicketKbDeflectionApi(
                              {
                                article_id: art.id,
                                category_id: categoryId ? Number(categoryId) : null,
                                search_query: subject,
                                outcome: 'deflected_resolved',
                              },
                              currentCompanyId
                            ).catch(() => null);
                            Alert.alert(
                              'Resolved via KB!',
                              'Marked as resolved using this Knowledge Base article.'
                            );
                            setCreateModalOpen(false);
                            resetCreateForm();
                          }}
                        >
                          <Text style={styles.kbSolvedText}>This Solved My Issue</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </View>
              )}

              {/* Priority Dropdown */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Priority</Text>
                <TouchableOpacity
                  style={styles.dropdownTrigger}
                  onPress={() =>
                    setCreateDropdown(createDropdown === 'priority' ? null : 'priority')
                  }
                >
                  <Text style={styles.dropdownTriggerText}>
                    {PRIORITY_META[priority]?.label || 'Medium'}
                  </Text>
                  <ChevronDown size={16} color="#64748B" />
                </TouchableOpacity>
                {createDropdown === 'priority' && (
                  <View style={styles.dropdownMenu}>
                    {PRIORITY_OPTIONS.map((opt) => (
                      <TouchableOpacity
                        key={opt.value}
                        style={[
                          styles.dropdownOption,
                          priority === opt.value && styles.dropdownOptionSelected,
                        ]}
                        onPress={() => {
                          setPriority(opt.value as any);
                          setCreateDropdown(null);
                        }}
                      >
                        <Text style={styles.dropdownOptionText}>{opt.label}</Text>
                        {priority === opt.value && <Check size={15} color="#17365D" />}
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>

              {/* Agent Routing Controls OR Non-Agent Department Selector */}
              {isAgent ? (
                <>
                  <View style={styles.formGroup}>
                    <Text style={styles.formLabel}>Requester</Text>
                    <TouchableOpacity
                      style={styles.dropdownTrigger}
                      onPress={() =>
                        setCreateDropdown(createDropdown === 'requester' ? null : 'requester')
                      }
                    >
                      <Text style={styles.dropdownTriggerText} numberOfLines={1}>
                        {metadata.users.find((u) => String(u.id) === requesterId)?.name ||
                          user?.name ||
                          'Current User'}
                      </Text>
                      <ChevronDown size={16} color="#64748B" />
                    </TouchableOpacity>
                    {createDropdown === 'requester' && (
                      <View style={styles.dropdownMenu}>
                        <ScrollView style={styles.dropdownScroll} nestedScrollEnabled>
                          {metadata.users.map((u) => (
                            <TouchableOpacity
                              key={u.id}
                              style={[
                                styles.dropdownOption,
                                requesterId === String(u.id) && styles.dropdownOptionSelected,
                              ]}
                              onPress={() => {
                                setRequesterId(String(u.id));
                                setCreateDropdown(null);
                              }}
                            >
                              <Text style={styles.dropdownOptionText}>
                                {u.name} {u.department_name ? `(${u.department_name})` : ''}
                              </Text>
                              {requesterId === String(u.id) && (
                                <Check size={15} color="#17365D" />
                              )}
                            </TouchableOpacity>
                          ))}
                        </ScrollView>
                      </View>
                    )}
                  </View>

                  <View style={styles.formGroup}>
                    <Text style={styles.formLabel}>Queue</Text>
                    <TouchableOpacity
                      style={styles.dropdownTrigger}
                      onPress={() =>
                        setCreateDropdown(createDropdown === 'queue' ? null : 'queue')
                      }
                    >
                      <Text style={styles.dropdownTriggerText} numberOfLines={1}>
                        {queueId
                          ? metadata.queues.find((q) => String(q.id) === queueId)?.name ||
                            'Selected Queue'
                          : 'Auto-route by Rules'}
                      </Text>
                      <ChevronDown size={16} color="#64748B" />
                    </TouchableOpacity>
                    {createDropdown === 'queue' && (
                      <View style={styles.dropdownMenu}>
                        <TouchableOpacity
                          style={[
                            styles.dropdownOption,
                            !queueId && styles.dropdownOptionSelected,
                          ]}
                          onPress={() => {
                            setQueueId('');
                            setCreateDropdown(null);
                          }}
                        >
                          <Text style={styles.dropdownOptionText}>Auto-route by Rules</Text>
                          {!queueId && <Check size={15} color="#17365D" />}
                        </TouchableOpacity>
                        {metadata.queues.map((q) => (
                          <TouchableOpacity
                            key={q.id}
                            style={[
                              styles.dropdownOption,
                              queueId === String(q.id) && styles.dropdownOptionSelected,
                            ]}
                            onPress={() => {
                              setQueueId(String(q.id));
                              setCreateDropdown(null);
                            }}
                          >
                            <Text style={styles.dropdownOptionText}>{q.name}</Text>
                            {queueId === String(q.id) && <Check size={15} color="#17365D" />}
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>

                  <View style={styles.formGroup}>
                    <Text style={styles.formLabel}>Assignee</Text>
                    <TouchableOpacity
                      style={styles.dropdownTrigger}
                      onPress={() =>
                        setCreateDropdown(createDropdown === 'assignee' ? null : 'assignee')
                      }
                    >
                      <Text style={styles.dropdownTriggerText} numberOfLines={1}>
                        {assigneeId
                          ? metadata.users.find((u) => String(u.id) === assigneeId)?.name ||
                            'Selected Assignee'
                          : 'Auto-assign (Queue Strategy)'}
                      </Text>
                      <ChevronDown size={16} color="#64748B" />
                    </TouchableOpacity>
                    {createDropdown === 'assignee' && (
                      <View style={styles.dropdownMenu}>
                        <ScrollView style={styles.dropdownScroll} nestedScrollEnabled>
                          <TouchableOpacity
                            style={[
                              styles.dropdownOption,
                              !assigneeId && styles.dropdownOptionSelected,
                            ]}
                            onPress={() => {
                              setAssigneeId('');
                              setCreateDropdown(null);
                            }}
                          >
                            <Text style={styles.dropdownOptionText}>
                              Auto-assign (Queue Strategy)
                            </Text>
                            {!assigneeId && <Check size={15} color="#17365D" />}
                          </TouchableOpacity>
                          {metadata.users.map((u) => (
                            <TouchableOpacity
                              key={u.id}
                              style={[
                                styles.dropdownOption,
                                assigneeId === String(u.id) && styles.dropdownOptionSelected,
                              ]}
                              onPress={() => {
                                setAssigneeId(String(u.id));
                                setCreateDropdown(null);
                              }}
                            >
                              <Text style={styles.dropdownOptionText}>{u.name}</Text>
                              {assigneeId === String(u.id) && (
                                <Check size={15} color="#17365D" />
                              )}
                            </TouchableOpacity>
                          ))}
                        </ScrollView>
                      </View>
                    )}
                  </View>

                  <View style={styles.formGroup}>
                    <Text style={styles.formLabel}>SLA Policy</Text>
                    <TouchableOpacity
                      style={styles.dropdownTrigger}
                      onPress={() =>
                        setCreateDropdown(createDropdown === 'sla' ? null : 'sla')
                      }
                    >
                      <Text style={styles.dropdownTriggerText} numberOfLines={1}>
                        {slaPolicyId
                          ? metadata.slaPolicies.find((s) => String(s.id) === slaPolicyId)?.name ||
                            'Selected SLA'
                          : 'Auto-match SLA'}
                      </Text>
                      <ChevronDown size={16} color="#64748B" />
                    </TouchableOpacity>
                    {createDropdown === 'sla' && (
                      <View style={styles.dropdownMenu}>
                        <TouchableOpacity
                          style={[
                            styles.dropdownOption,
                            !slaPolicyId && styles.dropdownOptionSelected,
                          ]}
                          onPress={() => {
                            setSlaPolicyId('');
                            setCreateDropdown(null);
                          }}
                        >
                          <Text style={styles.dropdownOptionText}>Auto-match SLA</Text>
                          {!slaPolicyId && <Check size={15} color="#17365D" />}
                        </TouchableOpacity>
                        {metadata.slaPolicies.map((s) => (
                          <TouchableOpacity
                            key={s.id}
                            style={[
                              styles.dropdownOption,
                              slaPolicyId === String(s.id) && styles.dropdownOptionSelected,
                            ]}
                            onPress={() => {
                              setSlaPolicyId(String(s.id));
                              setCreateDropdown(null);
                            }}
                          >
                            <Text style={styles.dropdownOptionText}>{s.name}</Text>
                            {slaPolicyId === String(s.id) && <Check size={15} color="#17365D" />}
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>
                </>
              ) : (
                <View style={styles.formGroup}>
                  <Text style={styles.formLabel}>Department / Team</Text>
                  <TouchableOpacity
                    style={styles.dropdownTrigger}
                    onPress={() =>
                      setCreateDropdown(createDropdown === 'team' ? null : 'team')
                    }
                  >
                    <Text style={styles.dropdownTriggerText} numberOfLines={1}>
                      {assignedTeamId
                        ? metadata.departments.find((d) => String(d.id) === assignedTeamId)
                            ?.department_name || 'Department'
                        : 'Auto-route via Queue'}
                    </Text>
                    <ChevronDown size={16} color="#64748B" />
                  </TouchableOpacity>
                  {createDropdown === 'team' && (
                    <View style={styles.dropdownMenu}>
                      <TouchableOpacity
                        style={[
                          styles.dropdownOption,
                          !assignedTeamId && styles.dropdownOptionSelected,
                        ]}
                        onPress={() => {
                          setAssignedTeamId('');
                          setCreateDropdown(null);
                        }}
                      >
                        <Text style={styles.dropdownOptionText}>Auto-route via Queue</Text>
                        {!assignedTeamId && <Check size={15} color="#17365D" />}
                      </TouchableOpacity>
                      {metadata.departments.map((d) => (
                        <TouchableOpacity
                          key={d.id}
                          style={[
                            styles.dropdownOption,
                            assignedTeamId === String(d.id) && styles.dropdownOptionSelected,
                          ]}
                          onPress={() => {
                            setAssignedTeamId(String(d.id));
                            setCreateDropdown(null);
                          }}
                        >
                          <Text style={styles.dropdownOptionText}>{d.department_name}</Text>
                          {assignedTeamId === String(d.id) && (
                            <Check size={15} color="#17365D" />
                          )}
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                </View>
              )}

              {/* Linked Project Dropdown */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Linked Project (Optional)</Text>
                <TouchableOpacity
                  style={styles.dropdownTrigger}
                  onPress={() =>
                    setCreateDropdown(createDropdown === 'project' ? null : 'project')
                  }
                >
                  <Text style={styles.dropdownTriggerText} numberOfLines={1}>
                    {projectId
                      ? metadata.projects.find((p) => String(p.id) === projectId)?.name ||
                        'Selected Project'
                      : 'None'}
                  </Text>
                  <ChevronDown size={16} color="#64748B" />
                </TouchableOpacity>
                {createDropdown === 'project' && (
                  <View style={styles.dropdownMenu}>
                    <ScrollView style={styles.dropdownScroll} nestedScrollEnabled>
                      <TouchableOpacity
                        style={[
                          styles.dropdownOption,
                          !projectId && styles.dropdownOptionSelected,
                        ]}
                        onPress={() => {
                          setProjectId('');
                          setCreateDropdown(null);
                        }}
                      >
                        <Text style={styles.dropdownOptionText}>None</Text>
                        {!projectId && <Check size={15} color="#17365D" />}
                      </TouchableOpacity>
                      {metadata.projects.map((p) => (
                        <TouchableOpacity
                          key={p.id}
                          style={[
                            styles.dropdownOption,
                            projectId === String(p.id) && styles.dropdownOptionSelected,
                          ]}
                          onPress={() => {
                            setProjectId(String(p.id));
                            setCreateDropdown(null);
                          }}
                        >
                          <Text style={styles.dropdownOptionText}>
                            {p.code ? `${p.code} — ` : ''}
                            {p.name}
                          </Text>
                          {projectId === String(p.id) && <Check size={15} color="#17365D" />}
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                )}
              </View>

              {/* Labels Multi-Select */}
              {metadata.labels.length > 0 && (
                <View style={styles.formGroup}>
                  <Text style={styles.formLabel}>Labels</Text>
                  <View style={styles.chipWrap}>
                    {metadata.labels.map((lbl) => {
                      const active = selectedLabels.includes(lbl.id);
                      const col = lbl.color || '#2878C7';
                      return (
                        <TouchableOpacity
                          key={lbl.id}
                          style={[
                            styles.labelChip,
                            {
                              borderColor: col,
                              backgroundColor: active ? col : `${col}15`,
                            },
                          ]}
                          onPress={() =>
                            setSelectedLabels((prev) =>
                              prev.includes(lbl.id)
                                ? prev.filter((id) => id !== lbl.id)
                                : [...prev, lbl.id]
                            )
                          }
                        >
                          <Tag size={11} color={active ? '#FFFFFF' : col} />
                          <Text
                            style={[
                              styles.labelChipText,
                              { color: active ? '#FFFFFF' : col },
                            ]}
                          >
                            {lbl.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              )}

              {/* Attachments */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Attachments</Text>
                <TouchableOpacity
                  style={styles.attachPickerBox}
                  onPress={() => handlePickFiles('create')}
                >
                  <Paperclip size={16} color="#2878C7" />
                  <Text style={styles.attachPickerText}>
                    Attach screenshots, logs, or files (max 10)
                  </Text>
                </TouchableOpacity>
                {createFiles.map((f, idx) => (
                  <View key={`${f.name}-${idx}`} style={styles.pickedFileRow}>
                    <Text style={styles.pickedFileName} numberOfLines={1}>
                      {f.name} ({Math.round(f.size / 1024)} KB)
                    </Text>
                    <TouchableOpacity
                      onPress={() => setCreateFiles((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <X size={15} color="#EF4444" />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>

              {/* Expected SLA Banner */}
              {expectedSla && (
                <View style={styles.slaPreviewBanner}>
                  <Clock size={14} color="#17365D" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.slaPreviewTitle}>SLA Target: {expectedSla.name}</Text>
                    <Text style={styles.slaPreviewSub}>
                      First Response: {expectedSla.first_response_minutes}m • Resolution:{' '}
                      {Math.round(expectedSla.resolution_minutes / 60)}h
                    </Text>
                  </View>
                </View>
              )}
            </ScrollView>

            <View
              style={[
                styles.modalActions,
                { paddingBottom: Math.max(insets.bottom, 24), flexShrink: 0 },
              ]}
            >
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setCreateModalOpen(false)}
                disabled={submittingCreate}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.submitBtn}
                onPress={handleSubmitCreate}
                disabled={submittingCreate}
              >
                {submittingCreate ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.submitBtnText}>Submit Ticket</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* TICKET DETAIL MODAL */}
      <Modal
        visible={detailModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setDetailModalOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 18) }]}>
            <View style={styles.modalHeader}>
              <View style={styles.modalIconWrap}>
                <Ticket size={18} color="#17365D" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle} numberOfLines={1}>
                  {selectedTicket?.ticket_code || 'Support Ticket'}
                </Text>
                <Text style={styles.modalSub} numberOfLines={1}>
                  {selectedTicket?.subject || 'Loading...'}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.modalCloseBtn}
                onPress={() => setDetailModalOpen(false)}
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            {detailLoading || !selectedTicket ? (
              <View style={styles.detailLoadingBox}>
                <ActivityIndicator size="large" color={theme.colors.primary} />
                <Text style={styles.emptySubtitle}>Loading ticket details...</Text>
              </View>
            ) : (
              <>
                {/* Detail Tabs */}
                <View style={styles.detailTabBar}>
                  {(
                    [
                      { key: 'conversation', label: `Conversation (${selectedTicket.comments?.length || 0})` },
                      { key: 'overview', label: 'Details & SLA' },
                      { key: 'timeline', label: 'Timeline' },
                    ] as { key: DetailTab; label: string }[]
                  ).map((t) => {
                    const active = detailTab === t.key;
                    return (
                      <TouchableOpacity
                        key={t.key}
                        style={[styles.detailTabItem, active && styles.detailTabItemActive]}
                        onPress={() => setDetailTab(t.key)}
                      >
                        <Text
                          style={[
                            styles.detailTabText,
                            active && styles.detailTabTextActive,
                          ]}
                        >
                          {t.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <ScrollView
                  style={styles.modalScroll}
                  contentContainerStyle={styles.modalScrollContent}
                  keyboardShouldPersistTaps="handled"
                  nestedScrollEnabled
                >
                  {/* Header Pills + Lifecycle Quick Actions */}
                  <View style={styles.detailTopCard}>
                    <Text style={styles.detailSubject}>{selectedTicket.subject}</Text>
                    <View style={styles.badgesRow}>
                      {(() => {
                        const st = STATUS_META[selectedTicket.status] || STATUS_META.open;
                        const pr = PRIORITY_META[selectedTicket.priority] || PRIORITY_META.medium;
                        const sla = getSlaSummary(selectedTicket);
                        return (
                          <>
                            <View
                              style={[
                                styles.statusBadge,
                                { backgroundColor: st.bg, borderColor: st.border },
                              ]}
                            >
                              <Text style={[styles.statusBadgeText, { color: st.text }]}>
                                {st.label}
                              </Text>
                            </View>
                            <View
                              style={[
                                styles.statusBadge,
                                { backgroundColor: pr.bg, borderColor: pr.border },
                              ]}
                            >
                              <Text style={[styles.statusBadgeText, { color: pr.text }]}>
                                {pr.label}
                              </Text>
                            </View>
                            <View
                              style={[
                                styles.slaPill,
                                { backgroundColor: sla.bg, borderColor: sla.border },
                              ]}
                            >
                              <Clock size={10} color={sla.text} />
                              <Text style={[styles.slaPillText, { color: sla.text }]}>
                                {sla.label}
                              </Text>
                            </View>
                          </>
                        );
                      })()}
                    </View>

                    {Boolean(selectedTicket.description) && (
                      <Text style={styles.detailDescription}>{selectedTicket.description}</Text>
                    )}

                    {/* Quick Actions Bar */}
                    <View style={styles.lifecycleRow}>
                      {isAgent &&
                        !['resolved', 'closed', 'merged'].includes(selectedTicket.status) && (
                          <>
                            <TouchableOpacity
                              style={styles.resolveChipBtn}
                              onPress={() =>
                                handleDetailPatch(
                                  { status: 'resolved' },
                                  'Ticket marked as Resolved.'
                                )
                              }
                            >
                              <Check size={13} color="#FFFFFF" strokeWidth={2.6} />
                              <Text style={styles.resolveChipText}>Resolve</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={styles.escalateChipBtn}
                              onPress={() => setEscalateModalOpen(true)}
                            >
                              <ShieldExclamationPoint size={13} color="#BE123C" />
                              <Text style={styles.escalateChipText}>Escalate</Text>
                            </TouchableOpacity>
                          </>
                        )}
                      {['resolved', 'closed'].includes(selectedTicket.status) && (
                        <TouchableOpacity
                          style={styles.reopenChipBtn}
                          onPress={() => setReopenModalOpen(true)}
                        >
                          <RotateCcw size={13} color="#B45309" />
                          <Text style={styles.reopenChipText}>Reopen</Text>
                        </TouchableOpacity>
                      )}
                      {(isAgent || Number(selectedTicket.requester_id) === Number(user?.id)) && (
                        <TouchableOpacity
                          style={styles.linkTaskChipBtn}
                          onPress={() => {
                            setNewTaskTitle(
                              `[${selectedTicket.ticket_code}] ${selectedTicket.subject}`
                            );
                            setNewTaskPriority(selectedTicket.priority || 'medium');
                            setLinkTaskModalOpen(true);
                          }}
                        >
                          <ListChecks size={13} color="#17365D" />
                          <Text style={styles.linkTaskChipText}>Create Task</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>

                  {detailTab === 'conversation' && (
                    <>
                      {/* Comments List */}
                      {(selectedTicket.comments || []).length === 0 ? (
                        <View style={styles.commentEmpty}>
                          <Text style={styles.emptySubtitle}>
                            No comments yet. Post a reply below.
                          </Text>
                        </View>
                      ) : (
                        (selectedTicket.comments || []).map((c) => {
                          const isInternal = c.visibility === 'internal_note';
                          return (
                            <View
                              key={c.id}
                              style={[
                                styles.commentCard,
                                isInternal && styles.commentCardInternal,
                              ]}
                            >
                              <View style={styles.commentHeader}>
                                <Text style={styles.commentAuthor}>
                                  {c.author_name || 'User'}
                                </Text>
                                {isInternal && (
                                  <View style={styles.internalBadge}>
                                    <Text style={styles.internalBadgeText}>Internal Note</Text>
                                  </View>
                                )}
                                <Text style={styles.commentTime}>
                                  {formatDateTime(c.created_at)}
                                </Text>
                              </View>
                              <Text style={styles.commentBody}>{c.body}</Text>
                              {Array.isArray(c.attachments) && c.attachments.length > 0 && (
                                <View style={styles.attChipsRow}>
                                  {c.attachments.map((att) => (
                                    <View key={att.id} style={styles.attChip}>
                                      <Paperclip size={11} color="#2878C7" />
                                      <Text style={styles.attChipText} numberOfLines={1}>
                                        {att.file_name}
                                      </Text>
                                    </View>
                                  ))}
                                </View>
                              )}
                            </View>
                          );
                        })
                      )}

                      {/* Reply Composer */}
                      {selectedTicket.status !== 'merged' && (
                        <View style={styles.composerCard}>
                          {isAgent && (
                            <View style={styles.visSwitchRow}>
                              <TouchableOpacity
                                style={[
                                  styles.visPill,
                                  replyVisibility === 'public_reply' && styles.visPillPublicActive,
                                ]}
                                onPress={() => setReplyVisibility('public_reply')}
                              >
                                <Text
                                  style={[
                                    styles.visPillText,
                                    replyVisibility === 'public_reply' && styles.visPillTextActive,
                                  ]}
                                >
                                  Public Reply
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={[
                                  styles.visPill,
                                  replyVisibility === 'internal_note' && styles.visPillInternalActive,
                                ]}
                                onPress={() => {
                                  setReplyVisibility('internal_note');
                                  setMarkResolvedOnReply(false);
                                }}
                              >
                                <Text
                                  style={[
                                    styles.visPillText,
                                    replyVisibility === 'internal_note' && {
                                      color: '#92400E',
                                      fontWeight: '700',
                                    },
                                  ]}
                                >
                                  Internal Note
                                </Text>
                              </TouchableOpacity>
                            </View>
                          )}

                          <TextInput
                            style={[styles.formInput, styles.formTextarea]}
                            placeholder={
                              replyVisibility === 'internal_note'
                                ? 'Add an internal note (visible to support agents only)...'
                                : 'Write your public reply...'
                            }
                            placeholderTextColor="#94A3B8"
                            value={replyBody}
                            onChangeText={setReplyBody}
                            multiline
                            numberOfLines={3}
                          />

                          {isAgent &&
                            replyVisibility === 'public_reply' &&
                            !['resolved', 'closed'].includes(selectedTicket.status) && (
                              <View style={styles.resolveSwitchRow}>
                                <Text style={styles.resolveSwitchLabel}>
                                  Mark ticket as Resolved on send
                                </Text>
                                <Switch
                                  value={markResolvedOnReply}
                                  onValueChange={setMarkResolvedOnReply}
                                  trackColor={{ false: '#CBD5E1', true: '#86EFAC' }}
                                  thumbColor={markResolvedOnReply ? '#15803D' : '#F8FAFC'}
                                />
                              </View>
                            )}

                          {replyFiles.map((f, idx) => (
                            <View key={`${f.name}-${idx}`} style={styles.pickedFileRow}>
                              <Text style={styles.pickedFileName} numberOfLines={1}>
                                {f.name}
                              </Text>
                              <TouchableOpacity
                                onPress={() =>
                                  setReplyFiles((prev) => prev.filter((_, i) => i !== idx))
                                }
                              >
                                <X size={14} color="#EF4444" />
                              </TouchableOpacity>
                            </View>
                          ))}

                          <View style={styles.composerFooter}>
                            <TouchableOpacity
                              style={styles.attachSmallBtn}
                              onPress={() => handlePickFiles('reply')}
                            >
                              <Paperclip size={14} color="#475569" />
                              <Text style={styles.attachSmallText}>Attach</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={styles.sendReplyBtn}
                              onPress={handlePostReply}
                              disabled={postingReply}
                            >
                              {postingReply ? (
                                <ActivityIndicator size="small" color="#FFFFFF" />
                              ) : (
                                <>
                                  <Send size={13} color="#FFFFFF" />
                                  <Text style={styles.sendReplyText}>
                                    {replyVisibility === 'internal_note' ? 'Save Note' : 'Send Reply'}
                                  </Text>
                                </>
                              )}
                            </TouchableOpacity>
                          </View>
                        </View>
                      )}
                    </>
                  )}

                  {detailTab === 'overview' && (
                    <View style={styles.overviewWrap}>
                      {/* Routing & Properties Dropdown Controls (Agents) */}
                      {isAgent && (
                        <View style={styles.detailControlsCard}>
                          <Text style={styles.sectionHeading}>Update Properties</Text>

                          {/* Status */}
                          <View style={styles.formGroup}>
                            <Text style={styles.formLabel}>Status</Text>
                            <TouchableOpacity
                              style={styles.dropdownTrigger}
                              onPress={() =>
                                setDetailDropdown(detailDropdown === 'status' ? null : 'status')
                              }
                            >
                              <Text style={styles.dropdownTriggerText}>
                                {STATUS_META[selectedTicket.status]?.label || selectedTicket.status}
                              </Text>
                              <ChevronDown size={15} color="#64748B" />
                            </TouchableOpacity>
                            {detailDropdown === 'status' && (
                              <View style={styles.dropdownMenu}>
                                {STATUS_OPTIONS.filter((s) => s.value).map((s) => (
                                  <TouchableOpacity
                                    key={s.value}
                                    style={[
                                      styles.dropdownOption,
                                      selectedTicket.status === s.value &&
                                        styles.dropdownOptionSelected,
                                    ]}
                                    onPress={() => {
                                      setDetailDropdown(null);
                                      handleDetailPatch({ status: s.value });
                                    }}
                                  >
                                    <Text style={styles.dropdownOptionText}>{s.label}</Text>
                                    {selectedTicket.status === s.value && (
                                      <Check size={14} color="#17365D" />
                                    )}
                                  </TouchableOpacity>
                                ))}
                              </View>
                            )}
                          </View>

                          {/* Priority */}
                          <View style={styles.formGroup}>
                            <Text style={styles.formLabel}>Priority</Text>
                            <TouchableOpacity
                              style={styles.dropdownTrigger}
                              onPress={() =>
                                setDetailDropdown(detailDropdown === 'priority' ? null : 'priority')
                              }
                            >
                              <Text style={styles.dropdownTriggerText}>
                                {PRIORITY_META[selectedTicket.priority]?.label ||
                                  selectedTicket.priority}
                              </Text>
                              <ChevronDown size={15} color="#64748B" />
                            </TouchableOpacity>
                            {detailDropdown === 'priority' && (
                              <View style={styles.dropdownMenu}>
                                {PRIORITY_OPTIONS.map((p) => (
                                  <TouchableOpacity
                                    key={p.value}
                                    style={[
                                      styles.dropdownOption,
                                      selectedTicket.priority === p.value &&
                                        styles.dropdownOptionSelected,
                                    ]}
                                    onPress={() => {
                                      setDetailDropdown(null);
                                      handleDetailPatch({ priority: p.value });
                                    }}
                                  >
                                    <Text style={styles.dropdownOptionText}>{p.label}</Text>
                                    {selectedTicket.priority === p.value && (
                                      <Check size={14} color="#17365D" />
                                    )}
                                  </TouchableOpacity>
                                ))}
                              </View>
                            )}
                          </View>

                          {/* Assignee */}
                          <View style={styles.formGroup}>
                            <Text style={styles.formLabel}>Assignee</Text>
                            <TouchableOpacity
                              style={styles.dropdownTrigger}
                              onPress={() =>
                                setDetailDropdown(detailDropdown === 'assignee' ? null : 'assignee')
                              }
                            >
                              <Text style={styles.dropdownTriggerText}>
                                {selectedTicket.assignee_name || 'Unassigned'}
                              </Text>
                              <ChevronDown size={15} color="#64748B" />
                            </TouchableOpacity>
                            {detailDropdown === 'assignee' && (
                              <View style={styles.dropdownMenu}>
                                <ScrollView style={styles.dropdownScroll} nestedScrollEnabled>
                                  <TouchableOpacity
                                    style={[
                                      styles.dropdownOption,
                                      !selectedTicket.assignee_id && styles.dropdownOptionSelected,
                                    ]}
                                    onPress={() => {
                                      setDetailDropdown(null);
                                      handleDetailPatch({ assignee_id: null });
                                    }}
                                  >
                                    <Text style={styles.dropdownOptionText}>Unassigned</Text>
                                    {!selectedTicket.assignee_id && (
                                      <Check size={14} color="#17365D" />
                                    )}
                                  </TouchableOpacity>
                                  {metadata.users.map((u) => (
                                    <TouchableOpacity
                                      key={u.id}
                                      style={[
                                        styles.dropdownOption,
                                        selectedTicket.assignee_id === u.id &&
                                          styles.dropdownOptionSelected,
                                      ]}
                                      onPress={() => {
                                        setDetailDropdown(null);
                                        handleDetailPatch({ assignee_id: u.id });
                                      }}
                                    >
                                      <Text style={styles.dropdownOptionText}>{u.name}</Text>
                                      {selectedTicket.assignee_id === u.id && (
                                        <Check size={14} color="#17365D" />
                                      )}
                                    </TouchableOpacity>
                                  ))}
                                </ScrollView>
                              </View>
                            )}
                          </View>
                        </View>
                      )}

                      {/* Info Grid */}
                      <View style={styles.detailControlsCard}>
                        <Text style={styles.sectionHeading}>Ticket Metadata & SLA</Text>
                        <View style={styles.metaGridRow}>
                          <Text style={styles.metaKey}>Requester</Text>
                          <Text style={styles.metaVal}>
                            {selectedTicket.requester_name || '—'}
                          </Text>
                        </View>
                        <View style={styles.metaGridRow}>
                          <Text style={styles.metaKey}>Category</Text>
                          <Text style={styles.metaVal}>
                            {selectedTicket.category_name || 'General'}
                          </Text>
                        </View>
                        <View style={styles.metaGridRow}>
                          <Text style={styles.metaKey}>Queue</Text>
                          <Text style={styles.metaVal}>
                            {selectedTicket.queue_name || 'Unrouted'}
                          </Text>
                        </View>
                        <View style={styles.metaGridRow}>
                          <Text style={styles.metaKey}>SLA Policy</Text>
                          <Text style={styles.metaVal}>
                            {selectedTicket.sla_policy_name || 'Default'}
                          </Text>
                        </View>
                        <View style={styles.metaGridRow}>
                          <Text style={styles.metaKey}>First Response Due</Text>
                          <Text style={styles.metaVal}>
                            {formatDateTime(selectedTicket.first_response_due_at)}
                          </Text>
                        </View>
                        <View style={styles.metaGridRow}>
                          <Text style={styles.metaKey}>Resolution Due</Text>
                          <Text style={styles.metaVal}>
                            {formatDateTime(selectedTicket.resolution_due_at)}
                          </Text>
                        </View>
                        {Boolean(selectedTicket.project_name) && (
                          <View style={styles.metaGridRow}>
                            <Text style={styles.metaKey}>Project</Text>
                            <Text style={styles.metaVal}>
                              {selectedTicket.project_code
                                ? `${selectedTicket.project_code}: `
                                : ''}
                              {selectedTicket.project_name}
                            </Text>
                          </View>
                        )}
                      </View>

                      {/* Linked Tasks */}
                      {(selectedTicket.linkedTasks || []).length > 0 && (
                        <View style={styles.detailControlsCard}>
                          <Text style={styles.sectionHeading}>Linked Tasks</Text>
                          {(selectedTicket.linkedTasks || []).map((t) => (
                            <View key={t.id} style={styles.linkedTaskRow}>
                              <ListChecks size={14} color="#059669" />
                              <View style={{ flex: 1 }}>
                                <Text style={styles.linkedTaskTitle} numberOfLines={1}>
                                  {t.task_code}: {t.title}
                                </Text>
                                <Text style={styles.linkedTaskSub}>
                                  Status: {t.status} • Priority: {t.priority}
                                </Text>
                              </View>
                            </View>
                          ))}
                        </View>
                      )}

                      {/* Ticket Attachments */}
                      {(selectedTicket.attachments || []).length > 0 && (
                        <View style={styles.detailControlsCard}>
                          <Text style={styles.sectionHeading}>Attachments</Text>
                          {(selectedTicket.attachments || []).map((att) => (
                            <View key={att.id} style={styles.pickedFileRow}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                                <Paperclip size={13} color="#2878C7" />
                                <Text style={styles.pickedFileName} numberOfLines={1}>
                                  {att.file_name}
                                </Text>
                              </View>
                              <Text style={styles.commentTime}>
                                {Math.round((att.file_size || 0) / 1024)} KB
                              </Text>
                            </View>
                          ))}
                        </View>
                      )}
                    </View>
                  )}

                  {detailTab === 'timeline' && (
                    <View style={styles.detailControlsCard}>
                      <Text style={styles.sectionHeading}>Audit Activity</Text>
                      {(selectedTicket.auditLogs || []).length === 0 ? (
                        <Text style={styles.emptySubtitle}>No audit entries recorded.</Text>
                      ) : (
                        (selectedTicket.auditLogs || []).map((log) => (
                          <View key={log.id} style={styles.auditRow}>
                            <View style={styles.auditDot} />
                            <View style={{ flex: 1 }}>
                              <Text style={styles.auditDesc}>{log.description || log.action}</Text>
                              <Text style={styles.auditMeta}>
                                {log.actor_name || 'System'} • {formatDateTime(log.created_at)}
                              </Text>
                            </View>
                          </View>
                        ))
                      )}
                    </View>
                  )}
                </ScrollView>
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ESCALATE MODAL */}
      <Modal
        visible={escalateModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setEscalateModalOpen(false)}
      >
        <View style={styles.centerOverlay}>
          <View style={styles.promptCard}>
            <Text style={styles.promptTitle}>Escalate Ticket</Text>
            <Text style={styles.formLabel}>Escalate To (Optional)</Text>
            <ScrollView style={[styles.dropdownMenu, { maxHeight: 130, marginBottom: 12 }]}>
              <TouchableOpacity
                style={[styles.dropdownOption, !escalateTargetId && styles.dropdownOptionSelected]}
                onPress={() => setEscalateTargetId('')}
              >
                <Text style={styles.dropdownOptionText}>Auto-resolve SLA / Queue Escalation</Text>
              </TouchableOpacity>
              {metadata.users.map((u) => (
                <TouchableOpacity
                  key={u.id}
                  style={[
                    styles.dropdownOption,
                    escalateTargetId === String(u.id) && styles.dropdownOptionSelected,
                  ]}
                  onPress={() => setEscalateTargetId(String(u.id))}
                >
                  <Text style={styles.dropdownOptionText}>{u.name}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <Text style={styles.formLabel}>Reason</Text>
            <TextInput
              style={[styles.formInput, { marginBottom: 14 }]}
              placeholder="Explain why this ticket requires escalation..."
              value={escalateReason}
              onChangeText={setEscalateReason}
            />
            <View style={styles.promptActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setEscalateModalOpen(false)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.submitBtn, { backgroundColor: '#BE123C' }]}
                onPress={handleConfirmEscalate}
                disabled={submittingAction}
              >
                <Text style={styles.submitBtnText}>Escalate</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* REOPEN MODAL */}
      <Modal
        visible={reopenModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setReopenModalOpen(false)}
      >
        <View style={styles.centerOverlay}>
          <View style={styles.promptCard}>
            <Text style={styles.promptTitle}>Reopen Ticket</Text>
            <Text style={styles.formLabel}>Reason</Text>
            <TextInput
              style={[styles.formInput, { marginBottom: 14 }]}
              placeholder="Reason for reopening..."
              value={reopenReason}
              onChangeText={setReopenReason}
            />
            <View style={styles.promptActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setReopenModalOpen(false)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.submitBtn}
                onPress={handleConfirmReopen}
                disabled={submittingAction}
              >
                <Text style={styles.submitBtnText}>Reopen</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* LINK / CREATE TASK MODAL */}
      <Modal
        visible={linkTaskModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setLinkTaskModalOpen(false)}
      >
        <View style={styles.centerOverlay}>
          <View style={styles.promptCard}>
            <Text style={styles.promptTitle}>Create Linked Task</Text>
            <Text style={styles.formLabel}>Task Title</Text>
            <TextInput
              style={[styles.formInput, { marginBottom: 12 }]}
              value={newTaskTitle}
              onChangeText={setNewTaskTitle}
            />
            <Text style={styles.formLabel}>Priority</Text>
            <View style={[styles.chipWrap, { marginBottom: 14 }]}>
              {PRIORITY_OPTIONS.map((p) => (
                <TouchableOpacity
                  key={p.value}
                  style={[
                    styles.scopeChip,
                    newTaskPriority === p.value && styles.scopeChipActive,
                  ]}
                  onPress={() => setNewTaskPriority(p.value)}
                >
                  <Text
                    style={[
                      styles.scopeChipText,
                      newTaskPriority === p.value && styles.scopeChipTextActive,
                    ]}
                  >
                    {p.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={styles.promptActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setLinkTaskModalOpen(false)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.submitBtn}
                onPress={handleConfirmLinkTask}
                disabled={submittingAction}
              >
                <Text style={styles.submitBtnText}>Create Task</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* REPORTS MODAL */}
      <Modal
        visible={reportsModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setReportsModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 18) }]}>
            <View style={[styles.modalHeader, { flexShrink: 0 }]}>
              <View style={styles.modalIconWrap}>
                <TrendingUp size={18} color="#17365D" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Ticket Reports &amp; SLA Analytics</Text>
                <Text style={styles.modalSub} numberOfLines={2}>
                  Monitor SLA compliance, resolution velocity, escalations, reopens &amp; KB deflection
                </Text>
              </View>
              <TouchableOpacity
                style={styles.modalCloseBtn}
                onPress={() => setReportsModalOpen(false)}
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            {/* Time Window Selector */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ flexShrink: 0 }}
              contentContainerStyle={styles.reportDaysRow}
            >
              {[
                { days: 7, label: 'Last 7 Days' },
                { days: 30, label: 'Last 30 Days' },
                { days: 90, label: 'Last 90 Days' },
                { days: 365, label: 'Last 12 Months' },
              ].map((opt) => (
                <TouchableOpacity
                  key={opt.days}
                  style={[styles.scopeChip, reportDays === opt.days && styles.scopeChipActive]}
                  onPress={() => openReports(opt.days, reportQueueId, reportCategoryId)}
                >
                  <Text
                    style={[
                      styles.scopeChipText,
                      reportDays === opt.days && styles.scopeChipTextActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {/* Queue & Category Filters */}
            <View style={styles.reportFiltersWrap}>
              <View style={styles.reportFilterCol}>
                <TouchableOpacity
                  style={styles.miniDropdownTrigger}
                  onPress={() =>
                    setReportDropdown(reportDropdown === 'queue' ? null : 'queue')
                  }
                >
                  <Text style={styles.miniDropdownText} numberOfLines={1}>
                    {reportQueueId
                      ? metadata.queues.find((q) => String(q.id) === reportQueueId)?.name || 'Queue'
                      : 'All Queues'}
                  </Text>
                  <ChevronDown size={14} color="#64748B" />
                </TouchableOpacity>
              </View>
              <View style={styles.reportFilterCol}>
                <TouchableOpacity
                  style={styles.miniDropdownTrigger}
                  onPress={() =>
                    setReportDropdown(reportDropdown === 'category' ? null : 'category')
                  }
                >
                  <Text style={styles.miniDropdownText} numberOfLines={1}>
                    {reportCategoryId
                      ? metadata.categories.find((c) => String(c.id) === reportCategoryId)?.name ||
                        'Category'
                      : 'All Categories'}
                  </Text>
                  <ChevronDown size={14} color="#64748B" />
                </TouchableOpacity>
              </View>
            </View>

            {reportDropdown === 'queue' && (
              <ScrollView style={styles.reportDropMenu} nestedScrollEnabled>
                <TouchableOpacity
                  style={[styles.dropdownOption, !reportQueueId && styles.dropdownOptionSelected]}
                  onPress={() => {
                    setReportDropdown(null);
                    openReports(reportDays, '', reportCategoryId);
                  }}
                >
                  <Text style={styles.dropdownOptionText}>All Queues</Text>
                  {!reportQueueId && <Check size={14} color="#17365D" />}
                </TouchableOpacity>
                {metadata.queues.map((q) => {
                  const active = reportQueueId === String(q.id);
                  return (
                    <TouchableOpacity
                      key={q.id}
                      style={[styles.dropdownOption, active && styles.dropdownOptionSelected]}
                      onPress={() => {
                        setReportDropdown(null);
                        openReports(reportDays, String(q.id), reportCategoryId);
                      }}
                    >
                      <Text style={styles.dropdownOptionText}>{q.name}</Text>
                      {active && <Check size={14} color="#17365D" />}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            {reportDropdown === 'category' && (
              <ScrollView style={styles.reportDropMenu} nestedScrollEnabled>
                <TouchableOpacity
                  style={[styles.dropdownOption, !reportCategoryId && styles.dropdownOptionSelected]}
                  onPress={() => {
                    setReportDropdown(null);
                    openReports(reportDays, reportQueueId, '');
                  }}
                >
                  <Text style={styles.dropdownOptionText}>All Categories</Text>
                  {!reportCategoryId && <Check size={14} color="#17365D" />}
                </TouchableOpacity>
                {metadata.categories.map((c) => {
                  const active = reportCategoryId === String(c.id);
                  return (
                    <TouchableOpacity
                      key={c.id}
                      style={[styles.dropdownOption, active && styles.dropdownOptionSelected]}
                      onPress={() => {
                        setReportDropdown(null);
                        openReports(reportDays, reportQueueId, String(c.id));
                      }}
                    >
                      <Text style={styles.dropdownOptionText}>{c.name}</Text>
                      {active && <Check size={14} color="#17365D" />}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            {reportLoading ? (
              <View style={styles.detailLoadingBox}>
                <ActivityIndicator size="large" color={theme.colors.primary} />
              </View>
            ) : (
              <ScrollView
                style={[styles.modalScroll, { flexShrink: 1 }]}
                contentContainerStyle={[styles.modalScrollContent, { paddingBottom: 24 }]}
                nestedScrollEnabled
                showsVerticalScrollIndicator
              >
                {/* 6 Core Executive KPI Cards */}
                <View style={styles.reportGrid}>
                  <View style={styles.reportStatCard}>
                    <Text style={styles.kpiLabel}>Total Tickets</Text>
                    <Text style={styles.reportStatVal}>
                      {Number(reportData?.kpi?.total_tickets || 0)}
                    </Text>
                    <Text style={styles.reportStatSub}>
                      {Number(reportData?.kpi?.active_tickets || 0)} active •{' '}
                      {Number(reportData?.kpi?.resolved_tickets || 0)} resolved
                    </Text>
                  </View>

                  <View style={styles.reportStatCard}>
                    <Text style={styles.kpiLabel}>SLA Compliance</Text>
                    <Text style={[styles.reportStatVal, { color: '#2878C7' }]}>
                      {reportData?.kpi?.sla_compliance_pct !== null &&
                      reportData?.kpi?.sla_compliance_pct !== undefined
                        ? `${reportData.kpi.sla_compliance_pct}%`
                        : '—'}
                    </Text>
                    <Text style={styles.reportStatSub}>
                      {Number(reportData?.kpi?.sla_breached_count || 0)} breached
                    </Text>
                  </View>

                  <View style={styles.reportStatCard}>
                    <Text style={styles.kpiLabel}>Avg First Response</Text>
                    <Text style={styles.reportStatVal}>
                      {formatCompactDuration(reportData?.kpi?.avg_first_response_mins)}
                    </Text>
                    <Text style={styles.reportStatSub}>Agent public reply</Text>
                  </View>

                  <View style={styles.reportStatCard}>
                    <Text style={styles.kpiLabel}>Avg Resolution</Text>
                    <Text style={[styles.reportStatVal, { color: '#15803D' }]}>
                      {formatCompactDuration(reportData?.kpi?.avg_resolution_mins)}
                    </Text>
                    <Text style={styles.reportStatSub}>Excl. paused SLA</Text>
                  </View>

                  <View style={styles.reportStatCard}>
                    <Text style={styles.kpiLabel}>Reopen Rate</Text>
                    <Text style={[styles.reportStatVal, { color: '#B45309' }]}>
                      {reportData?.kpi?.reopen_rate_pct ?? 0}%
                    </Text>
                    <Text style={styles.reportStatSub}>
                      {Number(reportData?.kpi?.reopened_tickets || 0)} reopened
                    </Text>
                  </View>

                  <View style={styles.reportStatCard}>
                    <Text style={styles.kpiLabel}>KB Deflection</Text>
                    <Text style={[styles.reportStatVal, { color: '#0D9488' }]}>
                      {reportData?.kpi?.deflection_rate_pct ?? 0}%
                    </Text>
                    <Text style={styles.reportStatSub}>
                      {Number(reportData?.kpi?.deflected_count || 0)} self-resolved
                    </Text>
                  </View>
                </View>

                {/* Escalation & Merge Velocity Strip */}
                <View style={styles.escalationStrip}>
                  <Text style={styles.escalationStripText}>
                    Escalation Rate:{' '}
                    <Text style={styles.escalationStripBold}>
                      {reportData?.kpi?.escalation_rate_pct ?? 0}%
                    </Text>{' '}
                    ({Number(reportData?.kpi?.escalated_tickets || 0)} escalated)
                  </Text>
                  <Text style={styles.escalationStripText}>
                    Merged:{' '}
                    <Text style={styles.escalationStripBold}>
                      {Number(reportData?.kpi?.merged_tickets || 0)}
                    </Text>
                  </Text>
                </View>

                {/* Volume & Breaches by Category */}
                <View style={styles.detailControlsCard}>
                  <Text style={styles.sectionHeading}>Volume &amp; Breaches by Category</Text>
                  {(reportData?.byCategory || []).length === 0 ? (
                    <Text style={styles.reportEmptyNote}>No ticket activity in selected window.</Text>
                  ) : (
                    (reportData?.byCategory || []).map((row) => {
                      const maxTotal = Math.max(
                        ...(reportData?.byCategory || []).map((x) => Number(x.total || 1)),
                        1
                      );
                      const pct = Math.round((Number(row.total) / maxTotal) * 100);
                      return (
                        <View key={row.name} style={styles.catBarItem}>
                          <View style={styles.catBarTop}>
                            <Text style={styles.metaKey}>{row.name}</Text>
                            <Text style={styles.catBarCounts}>
                              {row.total} total •{' '}
                              <Text style={{ color: '#E11D48', fontWeight: '700' }}>
                                {row.breached} breached
                              </Text>
                            </Text>
                          </View>
                          <View style={styles.catProgressTrack}>
                            <View
                              style={[
                                styles.catProgressFill,
                                {
                                  width: `${Math.max(pct, Number(row.total) > 0 ? 4 : 0)}%`,
                                  backgroundColor: row.color || '#2878C7',
                                },
                              ]}
                            />
                          </View>
                        </View>
                      );
                    })
                  )}
                </View>

                {/* Queue Workload & Agent Performance Switcher */}
                <View style={styles.detailControlsCard}>
                  <Text style={styles.sectionHeading}>
                    {reportTableTab === 'queues'
                      ? 'Queue Workload & Resolution'
                      : 'Agent Performance'}
                  </Text>

                  <View style={styles.reportTabSwitcher}>
                    <TouchableOpacity
                      style={[
                        styles.reportTabBtn,
                        reportTableTab === 'queues' && styles.reportTabBtnActive,
                      ]}
                      onPress={() => {
                        setReportTableTab('queues');
                        setReportSearch('');
                      }}
                    >
                      <Text
                        style={[
                          styles.reportTabText,
                          reportTableTab === 'queues' && styles.reportTabTextActive,
                        ]}
                      >
                        Queue Workload ({(reportData?.byQueue || []).length})
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.reportTabBtn,
                        reportTableTab === 'agents' && styles.reportTabBtnActive,
                      ]}
                      onPress={() => {
                        setReportTableTab('agents');
                        setReportSearch('');
                      }}
                    >
                      <Text
                        style={[
                          styles.reportTabText,
                          reportTableTab === 'agents' && styles.reportTabTextActive,
                        ]}
                      >
                        Agent Performance ({(reportData?.agentLeaderboard || []).length})
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.reportSearchRow}>
                    <Search size={13} color="#94A3B8" />
                    <TextInput
                      style={styles.reportSearchInput}
                      placeholder={
                        reportTableTab === 'queues' ? 'Search queues...' : 'Search agents...'
                      }
                      placeholderTextColor="#94A3B8"
                      value={reportSearch}
                      onChangeText={setReportSearch}
                    />
                    {!!reportSearch && (
                      <TouchableOpacity onPress={() => setReportSearch('')}>
                        <X size={13} color="#94A3B8" />
                      </TouchableOpacity>
                    )}
                  </View>

                  {reportTableTab === 'queues' ? (
                    (() => {
                      const rows = (reportData?.byQueue || []).filter((q) =>
                        !reportSearch.trim()
                          ? true
                          : q.name?.toLowerCase().includes(reportSearch.toLowerCase())
                      );
                      if (rows.length === 0) {
                        return (
                          <Text style={styles.reportEmptyNote}>
                            No queue workload data available.
                          </Text>
                        );
                      }
                      return rows.map((q) => (
                        <View key={q.name} style={styles.leaderboardRow}>
                          <Text style={styles.leaderboardName} numberOfLines={1}>
                            {q.name}
                          </Text>
                          <View style={styles.leaderboardStats}>
                            <Text style={styles.lbStatNeutral}>{q.total} total</Text>
                            <Text style={styles.lbStatGreen}>{q.resolved} res</Text>
                            <Text style={styles.lbStatRose}>{q.breached} sla</Text>
                          </View>
                        </View>
                      ));
                    })()
                  ) : (
                    (() => {
                      const rows = (reportData?.agentLeaderboard || []).filter((ag) =>
                        !reportSearch.trim()
                          ? true
                          : ag.name?.toLowerCase().includes(reportSearch.toLowerCase())
                      );
                      if (rows.length === 0) {
                        return (
                          <Text style={styles.reportEmptyNote}>
                            No agent resolution activity in window.
                          </Text>
                        );
                      }
                      return rows.map((ag) => (
                        <View key={ag.id} style={styles.leaderboardRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.leaderboardName} numberOfLines={1}>
                              {ag.name}
                            </Text>
                            <Text style={styles.lbSubText}>
                              Avg Resolution: {formatCompactDuration(ag.avg_resolution_mins)}
                            </Text>
                          </View>
                          <View style={styles.leaderboardStats}>
                            <Text style={styles.lbStatNeutral}>{ag.assigned_count} asgn</Text>
                            <Text style={styles.lbStatGreen}>{ag.resolved_count} res</Text>
                            <Text style={styles.lbStatRose}>{ag.breached_count} sla</Text>
                          </View>
                        </View>
                      ));
                    })()
                  )}
                </View>

                {/* Status Breakdown */}
                {(reportData?.byStatus || []).length > 0 && (
                  <View style={styles.detailControlsCard}>
                    <Text style={styles.sectionHeading}>By Status</Text>
                    {(reportData?.byStatus || []).map((row) => (
                      <View key={row.status} style={styles.metaGridRow}>
                        <Text style={styles.metaKey}>
                          {STATUS_META[row.status]?.label || row.status}
                        </Text>
                        <Text style={styles.metaVal}>{row.count}</Text>
                      </View>
                    ))}
                  </View>
                )}

                {/* Priority Breakdown */}
                {(reportData?.byPriority || []).length > 0 && (
                  <View style={styles.detailControlsCard}>
                    <Text style={styles.sectionHeading}>By Priority</Text>
                    {(reportData?.byPriority || []).map((row) => (
                      <View key={row.priority} style={styles.metaGridRow}>
                        <Text style={styles.metaKey}>
                          {PRIORITY_META[row.priority]?.label || row.priority}
                        </Text>
                        <Text style={styles.metaVal}>{row.count}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* COMPANY SWITCHER MODAL */}
      <Modal
        visible={isCompanyModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsCompanyModalOpen(false)}
      >
        <View style={styles.centerOverlay}>
          <View style={styles.promptCard}>
            <View style={styles.companyHeaderRow}>
              <Text style={styles.promptTitle}>Switch Workspace</Text>
              <TouchableOpacity onPress={() => setIsCompanyModalOpen(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 260 }}>
              {(companies.length > 0 ? companies : user?.companies || []).map((comp) => {
                const active = comp.id === currentCompanyId;
                return (
                  <TouchableOpacity
                    key={comp.id}
                    style={[
                      styles.dropdownOption,
                      active && styles.dropdownOptionSelected,
                    ]}
                    onPress={() => handleSelectCompany(comp)}
                  >
                    <Text
                      style={[
                        styles.dropdownOptionText,
                        active && { color: '#17365D', fontWeight: '700' },
                      ]}
                    >
                      {comp.name}
                    </Text>
                    {active && <Check size={15} color="#17365D" />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScreenWrapper>
  );
};

const styles = StyleSheet.create({
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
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
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#DBEAFE',
  },
  workspaceLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  workspaceLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  workspaceName: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#17365D',
    flex: 1,
  },
  workspaceSwitchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  workspaceSwitchText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2878C7',
  },
  listContent: {
    paddingHorizontal: 14,
    paddingBottom: 32,
  },
  listHeader: {
    paddingTop: 12,
    gap: 10,
    marginBottom: 10,
  },
  kpiCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minWidth: 96,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  kpiValue: {
    fontSize: 18,
    fontWeight: '800',
    marginTop: 2,
  },
  scopesRow: {
    gap: 7,
  },
  scopeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
  },
  scopeChipActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  scopeChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#475569',
  },
  scopeChipTextActive: {
    color: '#FFFFFF',
  },
  scopeCount: {
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  scopeCountActive: {
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  scopeCountText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#475569',
  },
  scopeCountTextActive: {
    color: '#FFFFFF',
  },
  queuesRow: {
    gap: 7,
  },
  queueFilterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  queueFilterPillActive: {
    borderColor: '#93C5FD',
    backgroundColor: '#EFF6FF',
  },
  queueFilterText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#475569',
  },
  queueFilterTextActive: {
    color: '#1D4ED8',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 11,
    height: 40,
  },
  searchInput: {
    flex: 1,
    fontSize: 12.5,
    color: '#17212F',
    paddingVertical: 0,
  },
  filterToggleBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterToggleBtnActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  filterPanel: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  filterDropdownRow: {
    flexDirection: 'row',
    gap: 6,
  },
  miniDropdownTrigger: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  miniDropdownText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#1E293B',
    flex: 1,
  },
  resetFiltersBtn: {
    alignSelf: 'flex-end',
    paddingVertical: 3,
  },
  resetFiltersText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#2878C7',
  },
  ticketCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 15,
    padding: 14,
    marginBottom: 11,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderLeftWidth: 4,
    borderLeftColor: '#2878C7',
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.06,
        shadowRadius: 8,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  ticketCardBreached: {
    borderColor: '#FECDD3',
    backgroundColor: '#FFFDFD',
  },
  ticketTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  ticketCodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ticketCodePill: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
  },
  ticketCode: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#1D4ED8',
    letterSpacing: 0.2,
  },
  reopenTag: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  reopenTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#B45309',
  },
  slaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  slaPillText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  ticketSubject: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    lineHeight: 20,
    marginBottom: 9,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 10,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 12,
    borderWidth: 1,
  },
  statusBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
  },
  categoryDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  categoryChipText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#334155',
  },
  queueChip: {
    backgroundColor: '#F1F5F9',
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
  },
  queueChipText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#64748B',
  },
  ticketFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  ticketFooterLeft: {
    flex: 1,
    gap: 5,
    marginRight: 8,
  },
  ticketMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  ticketMetaText: {
    fontSize: 11,
    fontWeight: '500',
    color: '#64748B',
  },
  assigneeMiniPill: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#DBEAFE',
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  assigneeMiniPillUnassigned: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  assigneeMiniText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  assigneeMiniTextUnassigned: {
    color: '#B45309',
  },
  ticketCountsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  countChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  countChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  assignMeBtn: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  assignMeBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  resolveQuickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#059669',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  resolveQuickBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginTop: 8,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#17212F',
    marginTop: 4,
  },
  emptySubtitle: {
    fontSize: 12.5,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 18,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#17365D',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
    marginTop: 6,
  },
  retryBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '92%',
    paddingBottom: 18,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 10,
  },
  modalIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 9,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: '#17212F',
  },
  modalSub: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 1,
  },
  modalCloseBtn: {
    padding: 4,
  },
  modalScroll: {
    paddingHorizontal: 16,
  },
  modalScrollContent: {
    paddingVertical: 14,
  },
  formGroup: {
    marginBottom: 13,
  },
  formLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
  },
  requiredAsterisk: {
    color: '#EF4444',
  },
  formInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: '#17212F',
  },
  formTextarea: {
    minHeight: 76,
    textAlignVertical: 'top',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  catDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  catChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  kbBox: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 10,
    padding: 10,
    marginBottom: 13,
    gap: 8,
  },
  kbHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  kbHeaderTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1E3A8A',
  },
  kbCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 9,
    borderWidth: 1,
    borderColor: '#DBEAFE',
    gap: 4,
  },
  kbCardTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#17212F',
  },
  kbCardSummary: {
    fontSize: 11,
    color: '#64748B',
  },
  kbActionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  kbViewLink: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2878C7',
  },
  kbSolvedBtn: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  kbSolvedText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#15803D',
  },
  dropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  dropdownTriggerText: {
    fontSize: 13,
    color: '#17212F',
    fontWeight: '500',
    flex: 1,
    marginRight: 8,
  },
  dropdownMenu: {
    marginTop: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    overflow: 'hidden',
  },
  dropdownScroll: {
    maxHeight: 170,
  },
  dropdownOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  dropdownOptionSelected: {
    backgroundColor: '#EFF6FF',
  },
  dropdownOptionText: {
    fontSize: 12.5,
    color: '#1E293B',
    flex: 1,
  },
  labelChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  labelChipText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  attachPickerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#CBD5E1',
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    paddingVertical: 13,
  },
  attachPickerText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  pickedFileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginTop: 6,
  },
  pickedFileName: {
    fontSize: 12,
    color: '#1E293B',
    fontWeight: '500',
    flex: 1,
    marginRight: 8,
  },
  slaPreviewBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 9,
    padding: 10,
    marginBottom: 8,
  },
  slaPreviewTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#17365D',
  },
  slaPreviewSub: {
    fontSize: 11,
    color: '#475569',
    marginTop: 1,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  submitBtn: {
    flex: 1.5,
    paddingVertical: 11,
    borderRadius: 8,
    backgroundColor: '#17365D',
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  detailLoadingBox: {
    padding: 40,
    alignItems: 'center',
    gap: 10,
  },
  detailTabBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 12,
  },
  detailTabItem: {
    flex: 1,
    paddingVertical: 9,
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  detailTabItemActive: {
    borderBottomColor: '#17365D',
  },
  detailTabText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#64748B',
  },
  detailTabTextActive: {
    color: '#17365D',
    fontWeight: '700',
  },
  detailTopCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  detailSubject: {
    fontSize: 15,
    fontWeight: '700',
    color: '#17212F',
    marginBottom: 8,
  },
  detailDescription: {
    fontSize: 12.5,
    color: '#334155',
    lineHeight: 18,
    marginTop: 4,
    marginBottom: 8,
  },
  lifecycleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  resolveChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#059669',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  resolveChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  escalateChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  escalateChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#BE123C',
  },
  reopenChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  reopenChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#B45309',
  },
  linkTaskChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  linkTaskChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#17365D',
  },
  commentEmpty: {
    paddingVertical: 20,
    alignItems: 'center',
  },
  commentCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 11,
    marginBottom: 9,
  },
  commentCardInternal: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  commentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 5,
    flexWrap: 'wrap',
  },
  commentAuthor: {
    fontSize: 12,
    fontWeight: '700',
    color: '#17212F',
  },
  internalBadge: {
    backgroundColor: '#FEF3C7',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  internalBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#92400E',
  },
  commentTime: {
    fontSize: 10.5,
    color: '#94A3B8',
    marginLeft: 'auto',
  },
  commentBody: {
    fontSize: 12.5,
    color: '#1E293B',
    lineHeight: 18,
  },
  attChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 7,
  },
  attChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  attChipText: {
    fontSize: 11,
    color: '#1D4ED8',
  },
  composerCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 11,
    marginTop: 6,
    gap: 8,
  },
  visSwitchRow: {
    flexDirection: 'row',
    gap: 8,
  },
  visPill: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
  },
  visPillPublicActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  visPillInternalActive: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
  },
  visPillText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#64748B',
  },
  visPillTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  resolveSwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  resolveSwitchLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  composerFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  attachSmallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  attachSmallText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  sendReplyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#17365D',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  sendReplyText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  overviewWrap: {
    gap: 12,
  },
  detailControlsCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
  },
  sectionHeading: {
    fontSize: 13,
    fontWeight: '700',
    color: '#17365D',
    marginBottom: 10,
  },
  metaGridRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 10,
  },
  metaKey: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '600',
  },
  metaVal: {
    fontSize: 12,
    color: '#17212F',
    fontWeight: '700',
    flex: 1,
    textAlign: 'right',
  },
  linkedTaskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  linkedTaskTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#17212F',
  },
  linkedTaskSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  auditRow: {
    flexDirection: 'row',
    gap: 10,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  auditDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#2878C7',
    marginTop: 5,
  },
  auditDesc: {
    fontSize: 12,
    color: '#1E293B',
    fontWeight: '500',
  },
  auditMeta: {
    fontSize: 10.5,
    color: '#94A3B8',
    marginTop: 2,
  },
  centerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  promptCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
  },
  promptTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: '#17212F',
    marginBottom: 12,
  },
  promptActions: {
    flexDirection: 'row',
    gap: 10,
  },
  companyHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  reportDaysRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 6,
  },
  reportFiltersWrap: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 8,
    flexShrink: 0,
  },
  reportFilterCol: {
    flex: 1,
  },
  reportDropMenu: {
    maxHeight: 150,
    marginHorizontal: 16,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    flexShrink: 0,
  },
  reportGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
    marginBottom: 12,
  },
  reportStatCard: {
    width: '48.5%',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
  },
  reportStatVal: {
    fontSize: 20,
    fontWeight: '800',
    color: '#17212F',
    marginTop: 4,
  },
  reportStatSub: {
    fontSize: 10.5,
    color: '#64748B',
    marginTop: 3,
    fontWeight: '500',
  },
  escalationStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  escalationStripText: {
    fontSize: 11.5,
    color: '#475569',
    fontWeight: '500',
  },
  escalationStripBold: {
    fontWeight: '800',
    color: '#17212F',
  },
  reportEmptyNote: {
    fontSize: 12,
    color: '#94A3B8',
    paddingVertical: 10,
    textAlign: 'center',
  },
  catBarItem: {
    marginBottom: 10,
  },
  catBarTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
    gap: 8,
  },
  catBarCounts: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '600',
  },
  catProgressTrack: {
    width: '100%',
    height: 7,
    backgroundColor: '#E2E8F0',
    borderRadius: 4,
    overflow: 'hidden',
  },
  catProgressFill: {
    height: '100%',
    borderRadius: 4,
  },
  reportTabSwitcher: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    padding: 3,
    gap: 4,
    marginBottom: 10,
  },
  reportTabBtn: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  reportTabBtnActive: {
    backgroundColor: '#2878C7',
  },
  reportTabText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
  },
  reportTabTextActive: {
    color: '#FFFFFF',
  },
  reportSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 8,
  },
  reportSearchInput: {
    flex: 1,
    fontSize: 12,
    color: '#17212F',
    paddingVertical: 1,
  },
  leaderboardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 8,
  },
  leaderboardName: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#17212F',
    flex: 1,
  },
  lbSubText: {
    fontSize: 10.5,
    color: '#64748B',
    marginTop: 1,
  },
  leaderboardStats: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  lbStatNeutral: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  lbStatGreen: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803D',
  },
  lbStatRose: {
    fontSize: 11,
    fontWeight: '700',
    color: '#E11D48',
  },
});
