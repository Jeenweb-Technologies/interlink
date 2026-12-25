import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  Folder,
  GitBranch,
  History,
  Link2,
  ListChecks,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  Send,
  Square,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react-native';
import {
  ActiveTimerData,
  TaskItem,
  TaskMetadata,
  addChecklistItemApi,
  addDependencyApi,
  addTaskCommentApi,
  deleteChecklistItemApi,
  deleteDependencyApi,
  deleteTaskApi,
  deleteTimeEntryApi,
  fetchTaskByIdApi,
  fetchTaskMetadataApi,
  getActiveTimerApi,
  logManualTimeApi,
  startTimerApi,
  stopTimerApi,
  toggleChecklistItemApi,
  updateChecklistItemApi,
  updateTaskApi,
} from '../../api/taskApi';
import { fetchProjectMembers } from '../../api/projectApi';
import { usePermissionStore } from '../../store/permissionStore';
import { DateTimePickerField } from '../common/DateTimePickerField';
import { AssigneeMultiSelectDropdown } from './AssigneeMultiSelectDropdown';
import { TaskCreateModal } from './TaskCreateModal';
import { TaskLabelChips } from './TaskLabelChips';

export interface TaskDetailModalProps {
  taskId: number | null;
  isOpen: boolean;
  onClose: () => void;
  onSelectTask?: (taskId: number) => void;
  onUpdated?: () => void;
  allTasks?: TaskItem[];
  companyId?: number;
}

const STATUS_OPTIONS = [
  { value: 'backlog', label: 'Backlog' },
  { value: 'todo', label: 'To Do' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'in_review', label: 'In Review' },
  { value: 'done', label: 'Done' },
  { value: 'blocked', label: 'Blocked' },
  { value: 'cancelled', label: 'Cancelled' },
];

const PRIORITY_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
];

const getStatusColors = (status?: string) => {
  switch ((status || '').toLowerCase()) {
    case 'done':
    case 'completed':
      return { bg: '#ECFDF5', text: '#059669', border: '#A7F3D0', label: 'Done' };
    case 'in_progress':
      return { bg: '#EFF6FF', text: '#2563EB', border: '#BFDBFE', label: 'In Progress' };
    case 'in_review':
    case 'review':
      return { bg: '#FFFBEB', text: '#D97706', border: '#FDE68A', label: 'In Review' };
    case 'blocked':
      return { bg: '#FEF2F2', text: '#DC2626', border: '#FECACA', label: 'Blocked' };
    case 'cancelled':
      return { bg: '#F1F5F9', text: '#475569', border: '#CBD5E1', label: 'Cancelled' };
    case 'backlog':
      return { bg: '#F1F5F9', text: '#64748B', border: '#E2E8F0', label: 'Backlog' };
    case 'todo':
    default:
      return { bg: '#F1F5F9', text: '#475569', border: '#E2E8F0', label: 'To Do' };
  }
};

const getPriorityColors = (priority?: string) => {
  switch ((priority || '').toLowerCase()) {
    case 'urgent':
      return { bg: '#FEF2F2', text: '#DC2626', border: '#FECACA', label: 'Urgent' };
    case 'high':
      return { bg: '#FFFBEB', text: '#D97706', border: '#FDE68A', label: 'High' };
    case 'medium':
      return { bg: '#EFF6FF', text: '#2563EB', border: '#BFDBFE', label: 'Medium' };
    default:
      return { bg: '#F8FAFC', text: '#64748B', border: '#E2E8F0', label: 'Low' };
  }
};

const toDateInput = (val?: string | null): string => {
  if (!val) return '';
  const m = String(val).match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
};

const formatDateShort = (val?: string | null): string => {
  if (!val) return '—';
  const d = new Date(String(val).replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? String(val) : d.toLocaleDateString();
};

const formatElapsedTimer = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return [hrs, mins, secs].map((v) => String(v).padStart(2, '0')).join(':');
};

export const TaskDetailModal: React.FC<TaskDetailModalProps> = ({
  taskId,
  isOpen,
  onClose,
  onSelectTask,
  onUpdated,
  allTasks = [],
  companyId,
}) => {
  const insets = useSafeAreaInsets();
  const { hasModule, hasPermission } = usePermissionStore();
  const projectsEnabled = hasModule('projects');
  const canCreateTask = hasPermission('tasks', 'write');
  const canUpdateTask = hasPermission('tasks', 'update');
  const canDeleteTask = hasPermission('tasks', 'delete');

  const [task, setTask] = useState<TaskItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'comments' | 'activity'>('comments');

  // Edit Form State
  const [isEditing, setIsEditing] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editPriority, setEditPriority] = useState('medium');
  const [editStartDate, setEditStartDate] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editEstimatedHours, setEditEstimatedHours] = useState('');

  // Pickers
  const [statusPickerOpen, setStatusPickerOpen] = useState(false);
  const [editPriorityPickerOpen, setEditPriorityPickerOpen] = useState(false);
  const [assigneeEditorOpen, setAssigneeEditorOpen] = useState(false);
  const [draftAssigneeIds, setDraftAssigneeIds] = useState<number[]>([]);
  const [savingAssignees, setSavingAssignees] = useState(false);

  // Sub-task Create Modal
  const [subtaskCreateOpen, setSubtaskCreateOpen] = useState(false);

  // Checklists State
  const [newChecklistText, setNewChecklistText] = useState('');
  const [newChecklistAssignee, setNewChecklistAssignee] = useState<number | null>(null);
  const [checklistAssigneeTarget, setChecklistAssigneeTarget] = useState<
    'new' | { itemId: number } | null
  >(null);

  // Dependencies State
  const [showDepPicker, setShowDepPicker] = useState(false);
  const [selectedPredId, setSelectedPredId] = useState<number | null>(null);

  // Comments State
  const [commentText, setCommentText] = useState('');
  const [sendingComment, setSendingComment] = useState(false);

  // Time Tracking State
  const [activeTimer, setActiveTimer] = useState<ActiveTimerData | null>(null);
  const [timerElapsedSec, setTimerElapsedSec] = useState(0);
  const [showManualLogger, setShowManualLogger] = useState(false);
  const [manualDate, setManualDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [manualStartTime, setManualStartTime] = useState('09:00');
  const [manualEndTime, setManualEndTime] = useState('10:00');
  const [savingManualTime, setSavingManualTime] = useState(false);

  // Metadata & Users
  const [metadata, setMetadata] = useState<TaskMetadata>({
    projects: [],
    users: [],
    labels: [],
    statuses: [],
    priorities: [],
  });
  const [projectMembers, setProjectMembers] = useState<Array<{ id: number; name: string; email?: string; username?: string }>>([]);

  const fetchDetail = useCallback(
    async (id: number) => {
      try {
        setLoading(true);
        const res = await fetchTaskByIdApi(id, companyId);
        if (res.success && res.data) {
          setTask(res.data);
        } else {
          Alert.alert('Error', res.message || 'Task not found');
        }
      } catch (err: any) {
        Alert.alert('Error', err?.message || 'Error loading task');
      } finally {
        setLoading(false);
      }
    },
    [companyId]
  );

  const loadActiveTimer = useCallback(async () => {
    try {
      const res = await getActiveTimerApi(companyId);
      const timerData = res?.data;
      if (res.success && timerData && (timerData.taskId || timerData.task_id)) {
        const startIso = timerData.startTime || timerData.start_time;
        const baseSecs =
          typeof timerData.elapsedSeconds === 'number'
            ? timerData.elapsedSeconds
            : startIso
              ? Math.max(0, Math.floor((Date.now() - new Date(startIso).getTime()) / 1000))
              : 0;
        setActiveTimer({
          id: Number(timerData.id),
          taskId: Number(timerData.taskId || timerData.task_id),
          taskCode: timerData.taskCode || timerData.task_code,
          taskTitle: timerData.taskTitle || timerData.task_title,
          startTime: startIso,
          isPaused: Boolean(timerData.isPaused),
          elapsedSeconds: baseSecs,
        });
        setTimerElapsedSec(baseSecs);
      } else {
        setActiveTimer(null);
        setTimerElapsedSec(0);
      }
    } catch {
      // ignore timer poll error
    }
  }, [companyId]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    fetchTaskMetadataApi(companyId)
      .then((res) => {
        if (active && res.success && res.data) {
          setMetadata({
            projects: Array.isArray(res.data.projects) ? res.data.projects : [],
            users: (res.data.users || []).map((u: any) => ({
              ...u,
              id: Number(u.id || u.user_id),
            })),
            labels: Array.isArray(res.data.labels) ? res.data.labels : [],
            statuses: Array.isArray(res.data.statuses) ? res.data.statuses : [],
            priorities: Array.isArray(res.data.priorities) ? res.data.priorities : [],
          });
        }
      })
      .catch(() => {});

    loadActiveTimer();
    return () => {
      active = false;
    };
  }, [isOpen, companyId, loadActiveTimer]);

  useEffect(() => {
    setIsEditing(false);
    setAssigneeEditorOpen(false);
    setShowDepPicker(false);
    setShowManualLogger(false);
    if (isOpen && taskId) {
      fetchDetail(taskId);
    } else {
      setTask(null);
    }
  }, [isOpen, taskId, fetchDetail]);

  // Live 1s timer tick when activeTimer is running
  useEffect(() => {
    if (!isOpen || !activeTimer || activeTimer.isPaused) return;
    const interval = setInterval(() => {
      setTimerElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [isOpen, activeTimer]);

  // Fetch project members if task belongs to a project
  useEffect(() => {
    if (!isOpen || !projectsEnabled || !task?.project_id) {
      setProjectMembers([]);
      return;
    }
    let active = true;
    fetchProjectMembers(task.project_id)
      .then((res) => {
        if (active && res.success && Array.isArray(res.data)) {
          setProjectMembers(
            res.data.map((m: any) => ({
              id: Number(m.user_id || m.id),
              name: m.name,
              email: m.email,
              username: m.username,
            }))
          );
        }
      })
      .catch(() => {
        if (active) setProjectMembers([]);
      });
    return () => {
      active = false;
    };
  }, [isOpen, projectsEnabled, task?.project_id]);

  const normalizedTaskAssignees = useMemo(() => {
    return (task?.assignees || [])
      .map((a) => ({
        ...a,
        id: Number(a.id || a.user_id),
      }))
      .filter((a) => Boolean(a.id));
  }, [task?.assignees]);

  const availableUsers = useMemo(() => {
    const base =
      projectsEnabled && task?.project_id
        ? projectMembers.length > 0
          ? projectMembers
          : metadata.users
        : metadata.users;
    const map = new Map<number, { id: number; name: string; email?: string; username?: string }>();
    for (const u of base) {
      const uid = Number((u as any).id || (u as any).user_id);
      if (uid) {
        map.set(uid, { id: uid, name: u.name, email: u.email, username: u.username });
      }
    }
    for (const a of normalizedTaskAssignees) {
      if (!map.has(a.id)) {
        map.set(a.id, { id: a.id, name: a.name, email: a.email, username: a.username });
      }
    }
    return Array.from(map.values());
  }, [projectsEnabled, task?.project_id, projectMembers, metadata.users, normalizedTaskAssignees]);

  const manualCalculatedMinutes = useMemo(() => {
    if (!manualDate || !manualStartTime || !manualEndTime) return 0;
    const start = new Date(`${manualDate}T${manualStartTime}:00`);
    const end = new Date(`${manualDate}T${manualEndTime}:00`);
    const diff = Math.round((end.getTime() - start.getTime()) / 60000);
    return diff > 0 ? diff : 0;
  }, [manualDate, manualStartTime, manualEndTime]);

  const openTaskById = (nextId: number) => {
    if (onSelectTask) {
      onSelectTask(nextId);
    } else {
      fetchDetail(nextId);
    }
  };

  const handleStatusChange = async (newStatus: string) => {
    if (!task) return;
    setStatusPickerOpen(false);
    if (newStatus === 'done' && task.active_blockers && task.active_blockers.length > 0) {
      Alert.alert(
        'Blocked Task',
        `Cannot complete task: Blocked by ${task.active_blockers.length} incomplete predecessor task(s).`
      );
      return;
    }
    const res = await updateTaskApi(task.id, { status: newStatus }, companyId);
    if (res.success) {
      await fetchDetail(task.id);
      onUpdated?.();
    } else {
      Alert.alert('Error', res.message || 'Failed to update status');
    }
  };

  const handleStartEdit = () => {
    if (!task || !canUpdateTask) return;
    setEditTitle(task.title || '');
    setEditDescription(task.description || '');
    setEditPriority((task.priority || 'medium').toLowerCase());
    setEditStartDate(toDateInput(task.start_date));
    setEditDueDate(toDateInput(task.due_date));
    setEditEstimatedHours(
      task.estimated_hours !== undefined && task.estimated_hours !== null
        ? String(task.estimated_hours)
        : ''
    );
    setIsEditing(true);
  };

  const handleSaveEdit = async () => {
    if (!task) return;
    if (!editTitle.trim()) {
      Alert.alert('Required Field', 'Task title is required.');
      return;
    }
    if (editStartDate && editDueDate && editDueDate < editStartDate) {
      Alert.alert('Invalid Dates', 'Due date cannot be earlier than start date.');
      return;
    }
    if (editEstimatedHours !== '' && parseFloat(editEstimatedHours) < 0) {
      Alert.alert('Invalid Hours', 'Estimated hours cannot be negative.');
      return;
    }
    try {
      setSavingEdit(true);
      const res = await updateTaskApi(
        task.id,
        {
          title: editTitle.trim(),
          description: editDescription,
          priority: editPriority,
          start_date: editStartDate ? `${editStartDate} 09:00:00` : null,
          due_date: editDueDate ? `${editDueDate} 18:00:00` : null,
          estimated_hours: editEstimatedHours !== '' ? parseFloat(editEstimatedHours) : 0,
        },
        companyId
      );
      if (res.success) {
        setIsEditing(false);
        await fetchDetail(task.id);
        onUpdated?.();
      } else {
        Alert.alert('Error', res.message || 'Failed to update task');
      }
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSaveAssignees = async () => {
    if (!task) return;
    try {
      setSavingAssignees(true);
      const res = await updateTaskApi(task.id, { assignees: draftAssigneeIds }, companyId);
      if (res.success) {
        setAssigneeEditorOpen(false);
        await fetchDetail(task.id);
        onUpdated?.();
      } else {
        Alert.alert('Error', res.message || 'Failed to update assignees');
      }
    } finally {
      setSavingAssignees(false);
    }
  };

  const handleToggleChecklist = async (itemId: number, currentVal: boolean | number) => {
    if (!task || !canUpdateTask) return;
    const res = await toggleChecklistItemApi(itemId, !currentVal, companyId);
    if (res.success) {
      await fetchDetail(task.id);
      onUpdated?.();
    } else {
      Alert.alert('Error', res.message || 'Failed to update checklist');
    }
  };

  const handleAddChecklist = async () => {
    if (!task || !newChecklistText.trim()) return;
    const res = await addChecklistItemApi(
      task.id,
      { title: newChecklistText.trim(), assigned_to: newChecklistAssignee },
      companyId
    );
    if (res.success) {
      setNewChecklistText('');
      setNewChecklistAssignee(null);
      await fetchDetail(task.id);
      onUpdated?.();
    } else {
      Alert.alert('Error', res.message || 'Failed to add checklist item');
    }
  };

  const handleAssignChecklistItem = async (itemId: number, userId: number | null) => {
    if (!task) return;
    setChecklistAssigneeTarget(null);
    const res = await updateChecklistItemApi(itemId, { assigned_to: userId }, companyId);
    if (res.success) {
      await fetchDetail(task.id);
      onUpdated?.();
    } else {
      Alert.alert('Error', res.message || 'Failed to assign checklist item');
    }
  };

  const handleDeleteChecklist = (itemId: number) => {
    if (!task) return;
    Alert.alert('Remove Item', 'Delete this checklist item?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const res = await deleteChecklistItemApi(itemId, companyId);
          if (res.success) {
            await fetchDetail(task.id);
            onUpdated?.();
          }
        },
      },
    ]);
  };

  const handleAddDepLink = async () => {
    if (!task || !selectedPredId) return;
    const res = await addDependencyApi(
      {
        predecessor_id: Number(selectedPredId),
        successor_id: task.id,
        dependency_type: 'FS',
        lag_days: 0,
      },
      companyId
    );
    if (res.success) {
      setSelectedPredId(null);
      setShowDepPicker(false);
      await fetchDetail(task.id);
      onUpdated?.();
    } else {
      Alert.alert('Error', res.message || 'Failed to link dependency');
    }
  };

  const handleDeleteDep = (depId: number) => {
    if (!task) return;
    Alert.alert('Remove Dependency', 'Remove this dependency link?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          const res = await deleteDependencyApi(depId, companyId);
          if (res.success) {
            await fetchDetail(task.id);
            onUpdated?.();
          }
        },
      },
    ]);
  };

  const handleStartTimer = async () => {
    if (!task) return;
    const res = await startTimerApi(task.id, companyId);
    if (res.success) {
      await loadActiveTimer();
      onUpdated?.();
    } else {
      Alert.alert('Error', res.message || 'Failed to start timer');
    }
  };

  const handleStopTimer = async () => {
    if (!task) return;
    const res = await stopTimerApi({}, companyId);
    if (res.success) {
      setActiveTimer(null);
      setTimerElapsedSec(0);
      await fetchDetail(task.id);
      onUpdated?.();
    } else {
      Alert.alert('Error', res.message || 'Failed to stop timer');
    }
  };

  const handleLogManualTime = async () => {
    if (!task) return;
    if (!manualDate || !manualStartTime || !manualEndTime || manualCalculatedMinutes <= 0) {
      Alert.alert('Invalid Time', 'End time must be after start time.');
      return;
    }
    try {
      setSavingManualTime(true);
      const res = await logManualTimeApi(
        task.id,
        {
          start_time: `${manualDate}T${manualStartTime}:00`,
          end_time: `${manualDate}T${manualEndTime}:00`,
        },
        companyId
      );
      if (res.success) {
        setShowManualLogger(false);
        await fetchDetail(task.id);
        onUpdated?.();
      } else {
        Alert.alert('Error', res.message || 'Failed to log time');
      }
    } finally {
      setSavingManualTime(false);
    }
  };

  const handleDeleteTimeEntry = (entryId: number) => {
    if (!task) return;
    Alert.alert('Delete Time Entry', 'Remove this logged time interval?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const res = await deleteTimeEntryApi(entryId, companyId);
          if (res.success) {
            await fetchDetail(task.id);
            onUpdated?.();
          }
        },
      },
    ]);
  };

  const handleAddComment = async () => {
    if (!task || !commentText.trim()) return;
    try {
      setSendingComment(true);
      const res = await addTaskCommentApi(task.id, commentText.trim(), companyId);
      if (res.success) {
        setCommentText('');
        await fetchDetail(task.id);
        onUpdated?.();
      } else {
        Alert.alert('Error', res.message || 'Failed to post comment');
      }
    } finally {
      setSendingComment(false);
    }
  };

  const handleDeleteTask = () => {
    if (!task) return;
    Alert.alert('Delete Task', `Are you sure you want to delete ${task.task_code || 'this task'}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const res = await deleteTaskApi(task.id, companyId);
          if (res.success) {
            onClose();
            onUpdated?.();
          } else {
            Alert.alert('Error', res.message || 'Failed to delete task');
          }
        },
      },
    ]);
  };

  const statusCfg = getStatusColors(task?.status);
  const priorityCfg = getPriorityColors(task?.priority);
  const subtasks = task?.subtasks || [];
  const completedSubtasks = subtasks.filter((s) => s.status === 'done').length;
  const checklists = task?.checklists || [];
  const completedChecklists = checklists.filter((c) => Boolean(c.is_completed)).length;
  const isOverdue = Boolean(
    task?.due_date &&
      new Date(task.due_date) < new Date() &&
      task.status !== 'done' &&
      task.status !== 'cancelled'
  );
  const timeProgressPct = Math.min(
    100,
    ((Number(task?.actual_hours) || 0) / (Number(task?.estimated_hours) || 1)) * 100
  );

  return (
    <Modal visible={isOpen} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.root}
      >
        {/* Top Header */}
        <View style={[styles.header, { paddingTop: Math.max(insets.top, 14) + 6 }]}>
          <View style={styles.headerLeft}>
            <View style={styles.codePill}>
              <Text style={styles.codePillText}>
                {task?.task_code || (taskId ? `#TSK-${taskId}` : 'TASK')}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.headerTitle} numberOfLines={1}>
                Task Details & Execution
              </Text>
              {Boolean(task?.owner_name) && (
                <Text style={styles.headerSubtitle} numberOfLines={1}>
                  Owner: {task?.owner_name}
                </Text>
              )}
            </View>
          </View>

          <View style={styles.headerActions}>
            {canUpdateTask && task && !isEditing && (
              <TouchableOpacity style={styles.headerIconBtn} onPress={handleStartEdit}>
                <Pencil size={17} color="#E2E8F0" />
              </TouchableOpacity>
            )}
            {canDeleteTask && task && (
              <TouchableOpacity style={styles.headerIconBtn} onPress={handleDeleteTask}>
                <Trash2 size={17} color="#FCA5A5" />
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.headerIconBtn} onPress={onClose}>
              <X size={20} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        </View>

        {loading || !task ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color="#17365D" />
            <Text style={styles.loadingText}>Loading task details...</Text>
          </View>
        ) : (
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={[
              styles.scrollContent,
              { paddingBottom: Math.max(insets.bottom, 20) + 16 },
            ]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* Parent Task Breadcrumb */}
            {Boolean(task.parent_task_id) && (
              <View style={styles.parentBreadcrumb}>
                <View style={styles.parentBreadcrumbLeft}>
                  <GitBranch size={14} color="#2878C7" />
                  <Text style={styles.parentBreadcrumbText} numberOfLines={1}>
                    Sub-task of{' '}
                    <Text style={styles.parentBreadcrumbCode}>
                      #{task.parent_task_code || task.parent_task_id}
                    </Text>{' '}
                    {task.parent_task_title || ''}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => openTaskById(Number(task.parent_task_id))}>
                  <Text style={styles.parentOpenLink}>Open Parent →</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Blocked Work Warning Banner */}
            {Boolean(task.is_blocked && task.active_blockers && task.active_blockers.length > 0) && (
              <View style={styles.blockedBanner}>
                <View style={styles.blockedBannerHeader}>
                  <AlertTriangle size={16} color="#DC2626" />
                  <Text style={styles.blockedBannerTitle}>Blocked Work Warning</Text>
                </View>
                <Text style={styles.blockedBannerDesc}>
                  Cannot complete this task while these prerequisite task(s) remain incomplete:
                </Text>
                {task.active_blockers?.map((b) => {
                  const bId = Number(b.id || b.blocking_task_id);
                  return (
                    <View key={b.dep_id || bId} style={styles.blockerRow}>
                      <Text style={styles.blockerRowText} numberOfLines={1}>
                        #{b.task_code || b.blocking_task_code}: {b.title || b.blocking_task_title}
                      </Text>
                      {bId > 0 && (
                        <TouchableOpacity onPress={() => openTaskById(bId)}>
                          <Text style={styles.blockerOpenLink}>Open</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                })}
              </View>
            )}

            {/* Main Task Details Card */}
            <View style={styles.card}>
              <View style={styles.statusPriorityRow}>
                <TouchableOpacity
                  style={[
                    styles.statusDropdownBtn,
                    { backgroundColor: statusCfg.bg, borderColor: statusCfg.border },
                  ]}
                  disabled={!canUpdateTask}
                  onPress={() => setStatusPickerOpen(true)}
                >
                  <Text style={[styles.statusDropdownText, { color: statusCfg.text }]}>
                    {statusCfg.label}
                  </Text>
                  {canUpdateTask && <ChevronDown size={14} color={statusCfg.text} />}
                </TouchableOpacity>

                <View style={styles.rightPills}>
                  <View
                    style={[
                      styles.badgePill,
                      { backgroundColor: priorityCfg.bg, borderColor: priorityCfg.border },
                    ]}
                  >
                    <Text style={[styles.badgePillText, { color: priorityCfg.text }]}>
                      {priorityCfg.label}
                    </Text>
                  </View>

                  {projectsEnabled && Boolean(task.project_code) && (
                    <View style={styles.projectPill}>
                      <Folder size={12} color="#475569" />
                      <Text style={styles.projectPillText}>{task.project_code}</Text>
                      {Number(task.project_total_logged_hours || 0) > 0 && (
                        <Text style={styles.projectHoursText}>
                          ({task.project_total_logged_hours}h)
                        </Text>
                      )}
                    </View>
                  )}
                </View>
              </View>

              {isEditing ? (
                <View style={styles.editForm}>
                  <Text style={styles.formLabel}>TITLE</Text>
                  <TextInput
                    style={styles.input}
                    value={editTitle}
                    onChangeText={setEditTitle}
                    placeholder="Task title"
                    placeholderTextColor="#94A3B8"
                  />

                  <Text style={styles.formLabel}>DESCRIPTION</Text>
                  <TextInput
                    style={[styles.input, styles.textArea]}
                    value={editDescription}
                    onChangeText={setEditDescription}
                    placeholder="Task description"
                    placeholderTextColor="#94A3B8"
                    multiline
                    numberOfLines={3}
                  />

                  <View style={styles.twoColRow}>
                    <View style={styles.colHalf}>
                      <Text style={styles.formLabel}>PRIORITY</Text>
                      <TouchableOpacity
                        style={styles.selectBox}
                        onPress={() => setEditPriorityPickerOpen(true)}
                      >
                        <Text style={styles.selectBoxText}>
                          {getPriorityColors(editPriority).label}
                        </Text>
                        <ChevronDown size={14} color="#64748B" />
                      </TouchableOpacity>
                    </View>
                    <View style={styles.colHalf}>
                      <Text style={styles.formLabel}>EST. HOURS</Text>
                      <TextInput
                        style={styles.input}
                        value={editEstimatedHours}
                        onChangeText={setEditEstimatedHours}
                        keyboardType="decimal-pad"
                        placeholder="0"
                        placeholderTextColor="#94A3B8"
                      />
                    </View>
                  </View>

                  <View style={styles.twoColRow}>
                    <View style={styles.colHalf}>
                      <DateTimePickerField
                        label="START DATE"
                        mode="date"
                        value={editStartDate}
                        onChange={setEditStartDate}
                        placeholder="Start date"
                      />
                    </View>
                    <View style={styles.colHalf}>
                      <DateTimePickerField
                        label="DUE DATE"
                        mode="date"
                        value={editDueDate}
                        onChange={setEditDueDate}
                        placeholder="Due date"
                      />
                    </View>
                  </View>

                  <View style={styles.editBtnRow}>
                    <TouchableOpacity
                      style={styles.cancelEditBtn}
                      onPress={() => setIsEditing(false)}
                    >
                      <Text style={styles.cancelEditText}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.saveEditBtn}
                      onPress={handleSaveEdit}
                      disabled={savingEdit}
                    >
                      <Text style={styles.saveEditText}>
                        {savingEdit ? 'Saving...' : 'Save Changes'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : (
                <>
                  <Text style={styles.taskTitle}>{task.title}</Text>
                  {Boolean(task.description) && (
                    <View style={styles.descBox}>
                      <Text style={styles.descText}>{task.description}</Text>
                    </View>
                  )}

                  {/* 4-cell Meta Grid matching TaskDetailDrawer */}
                  <View style={styles.metaGrid}>
                    <View style={styles.metaCell}>
                      <Text style={styles.metaLabel}>Start Date</Text>
                      <Text style={styles.metaValue}>{formatDateShort(task.start_date)}</Text>
                    </View>
                    <View style={styles.metaCell}>
                      <Text style={styles.metaLabel}>Due Date</Text>
                      <Text style={[styles.metaValue, isOverdue && styles.metaValueOverdue]}>
                        {formatDateShort(task.due_date)}
                      </Text>
                    </View>
                    <View style={styles.metaCell}>
                      <Text style={styles.metaLabel}>Estimated</Text>
                      <Text style={styles.metaValue}>{task.estimated_hours || 0} hrs</Text>
                    </View>
                    <View style={styles.metaCell}>
                      <Text style={styles.metaLabel}>Logged Time</Text>
                      <Text style={[styles.metaValue, { color: '#059669' }]}>
                        {task.actual_hours || 0} hrs
                      </Text>
                    </View>
                  </View>
                </>
              )}

              {/* Assigned Members */}
              <View style={styles.subDivider}>
                <View style={styles.subSectionHeader}>
                  <View style={styles.subSectionTitleRow}>
                    <Users size={14} color="#475569" />
                    <Text style={styles.subSectionLabel}>
                      Assigned Members ({normalizedTaskAssignees.length})
                    </Text>
                  </View>
                  {canUpdateTask && (
                    <TouchableOpacity
                      onPress={() => {
                        setDraftAssigneeIds(normalizedTaskAssignees.map((a) => a.id));
                        setAssigneeEditorOpen(!assigneeEditorOpen);
                      }}
                    >
                      <Text style={styles.linkAction}>
                        {assigneeEditorOpen ? 'Done' : '+ Manage'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                {normalizedTaskAssignees.length === 0 ? (
                  <Text style={styles.emptyHint}>No assignees yet.</Text>
                ) : (
                  <View style={styles.chipsWrap}>
                    {normalizedTaskAssignees.map((a) => (
                      <View key={a.id} style={styles.memberChip}>
                        <View style={styles.memberAvatar}>
                          <Text style={styles.memberAvatarText}>
                            {(a.name || 'U')[0].toUpperCase()}
                          </Text>
                        </View>
                        <Text style={styles.memberChipName}>{a.name}</Text>
                      </View>
                    ))}
                  </View>
                )}

                {assigneeEditorOpen && canUpdateTask && (
                  <View style={styles.inlineEditorBox}>
                    <AssigneeMultiSelectDropdown
                      users={availableUsers}
                      selectedUserIds={draftAssigneeIds}
                      onChange={setDraftAssigneeIds}
                      placeholder={
                        projectsEnabled && task.project_id
                          ? 'Select project members...'
                          : 'Select company members...'
                      }
                      hintText={
                        projectsEnabled && task.project_id
                          ? 'Only members enrolled in this project can be assigned.'
                          : 'Standalone task: all company members are available.'
                      }
                    />
                    <TouchableOpacity
                      style={styles.saveSmallBtn}
                      onPress={handleSaveAssignees}
                      disabled={savingAssignees}
                    >
                      <Text style={styles.saveSmallBtnText}>
                        {savingAssignees ? 'Saving...' : 'Save Assignees'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}

                {Boolean(task.labels && task.labels.length > 0) && (
                  <View style={{ marginTop: 10 }}>
                    <TaskLabelChips labels={task.labels} />
                  </View>
                )}
              </View>
            </View>

            {/* Sub-Tasks Card */}
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <View style={styles.cardTitleGroup}>
                  <View style={[styles.cardIconBox, { backgroundColor: '#EEF2FF' }]}>
                    <GitBranch size={14} color="#4F46E5" />
                  </View>
                  <Text style={styles.cardTitle}>
                    Sub-Tasks ({completedSubtasks}/{subtasks.length} Done)
                  </Text>
                </View>
                {canCreateTask && (
                  <TouchableOpacity
                    style={styles.newSubtaskBtn}
                    onPress={() => setSubtaskCreateOpen(true)}
                  >
                    <Plus size={13} color="#FFFFFF" />
                    <Text style={styles.newSubtaskBtnText}>New Sub-Task</Text>
                  </TouchableOpacity>
                )}
              </View>

              {subtasks.length === 0 ? (
                <Text style={styles.emptyHint}>
                  No sub-tasks yet. Break this task into independent child tasks with their own
                  assignees.
                </Text>
              ) : (
                <View style={styles.listGap}>
                  {subtasks.map((sub) => {
                    const subSt = getStatusColors(sub.status);
                    const subPr = getPriorityColors(sub.priority);
                    return (
                      <TouchableOpacity
                        key={sub.id}
                        style={styles.subtaskRowCard}
                        activeOpacity={0.75}
                        onPress={() => openTaskById(sub.id)}
                      >
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <View style={styles.subtaskTopRow}>
                            <Text style={styles.subtaskCode}>
                              #{sub.task_code || sub.id}
                            </Text>
                            <Text
                              style={[
                                styles.subtaskTitle,
                                sub.status === 'done' && styles.strikeText,
                              ]}
                              numberOfLines={1}
                            >
                              {sub.title}
                            </Text>
                          </View>

                          <View style={styles.subtaskBadgesRow}>
                            <View
                              style={[
                                styles.tinyBadge,
                                { backgroundColor: subSt.bg, borderColor: subSt.border },
                              ]}
                            >
                              <Text style={[styles.tinyBadgeText, { color: subSt.text }]}>
                                {subSt.label}
                              </Text>
                            </View>
                            <View
                              style={[
                                styles.tinyBadge,
                                { backgroundColor: subPr.bg, borderColor: subPr.border },
                              ]}
                            >
                              <Text style={[styles.tinyBadgeText, { color: subPr.text }]}>
                                {subPr.label}
                              </Text>
                            </View>
                            {Boolean(sub.due_date) && (
                              <Text style={styles.subtaskDueText}>
                                Due {formatDateShort(sub.due_date)}
                              </Text>
                            )}
                          </View>
                        </View>

                        <View style={styles.subtaskRight}>
                          {Boolean(sub.assignees && sub.assignees.length > 0) && (
                            <View style={styles.subtaskAvatar}>
                              <Text style={styles.subtaskAvatarText}>
                                {(sub.assignees![0].name || 'U')[0].toUpperCase()}
                              </Text>
                            </View>
                          )}
                          <ChevronRight size={15} color="#94A3B8" />
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </View>

            {/* Time Tracking & Timesheet Card */}
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <View style={styles.cardTitleGroup}>
                  <View style={[styles.cardIconBox, { backgroundColor: '#ECFDF5' }]}>
                    <Clock size={14} color="#059669" />
                  </View>
                  <Text style={styles.cardTitle}>Time Tracking</Text>
                </View>
                <Text style={styles.timeRatioText}>
                  {task.actual_hours || 0}h / {task.estimated_hours || 0}h
                </Text>
              </View>

              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${timeProgressPct}%` }]} />
              </View>

              {canUpdateTask && (
                <View style={styles.timerControlsRow}>
                  <View style={styles.timerLeft}>
                    {activeTimer?.taskId === task.id ? (
                      <>
                        <Text style={styles.timerActiveDigits}>
                          {formatElapsedTimer(timerElapsedSec)}
                        </Text>
                        <TouchableOpacity style={styles.stopTimerBtn} onPress={handleStopTimer}>
                          <Square size={11} color="#FFFFFF" fill="#FFFFFF" />
                          <Text style={styles.timerBtnText}>Stop & Log</Text>
                        </TouchableOpacity>
                      </>
                    ) : (
                      <>
                        <Text style={styles.timerIdleDigits}>00:00:00</Text>
                        <TouchableOpacity style={styles.startTimerBtn} onPress={handleStartTimer}>
                          <Play size={11} color="#FFFFFF" fill="#FFFFFF" />
                          <Text style={styles.timerBtnText}>
                            {activeTimer ? 'Switch Timer' : 'Start Timer'}
                          </Text>
                        </TouchableOpacity>
                      </>
                    )}
                  </View>

                  <TouchableOpacity
                    style={styles.logTimeToggleBtn}
                    onPress={() => setShowManualLogger(!showManualLogger)}
                  >
                    <Text style={styles.logTimeToggleText}>
                      {showManualLogger ? 'Close' : '+ Log Exact Time'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              {showManualLogger && (
                <View style={styles.manualLoggerBox}>
                  <DateTimePickerField
                    label="WORK DATE"
                    mode="date"
                    value={manualDate}
                    onChange={setManualDate}
                  />
                  <View style={styles.twoColRow}>
                    <View style={styles.colHalf}>
                      <DateTimePickerField
                        label="START TIME"
                        mode="time"
                        value={manualStartTime}
                        onChange={setManualStartTime}
                      />
                    </View>
                    <View style={styles.colHalf}>
                      <DateTimePickerField
                        label="END TIME"
                        mode="time"
                        value={manualEndTime}
                        onChange={setManualEndTime}
                      />
                    </View>
                  </View>
                  <TouchableOpacity
                    style={styles.saveSmallBtn}
                    onPress={handleLogManualTime}
                    disabled={savingManualTime || manualCalculatedMinutes <= 0}
                  >
                    <Text style={styles.saveSmallBtnText}>
                      {savingManualTime
                        ? 'Saving...'
                        : `Save Interval (${manualCalculatedMinutes} mins)`}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              {Boolean(task.time_entries && task.time_entries.length > 0) && (
                <View style={styles.timeEntriesList}>
                  {task.time_entries!.map((entry) => {
                    const startDt = entry.start_time ? new Date(entry.start_time) : null;
                    const endDt = entry.end_time ? new Date(entry.end_time) : null;
                    const range =
                      startDt && endDt
                        ? `${startDt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} → ${endDt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                        : '';
                    return (
                      <View key={entry.id} style={styles.timeEntryRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.timeEntryTitle}>
                            {formatDateShort(entry.start_time)} {range}
                          </Text>
                          <Text style={styles.timeEntrySub}>
                            Logged by {entry.user_name || 'User'}
                          </Text>
                        </View>
                        <Text style={styles.timeEntryMins}>{entry.duration_minutes}m</Text>
                        {canUpdateTask && (
                          <TouchableOpacity onPress={() => handleDeleteTimeEntry(entry.id)}>
                            <X size={14} color="#94A3B8" />
                          </TouchableOpacity>
                        )}
                      </View>
                    );
                  })}
                </View>
              )}
            </View>

            {/* Checklists Card */}
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <View style={styles.cardTitleGroup}>
                  <View style={[styles.cardIconBox, { backgroundColor: '#EFF6FF' }]}>
                    <ListChecks size={14} color="#2878C7" />
                  </View>
                  <Text style={styles.cardTitle}>
                    Checklists ({completedChecklists}/{checklists.length} Done)
                  </Text>
                </View>
              </View>

              {checklists.length === 0 ? (
                <Text style={styles.emptyHint}>No checklist items yet.</Text>
              ) : (
                <View style={styles.listGap}>
                  {checklists.map((item) => {
                    const done = Boolean(item.is_completed);
                    return (
                      <View key={item.id} style={styles.checklistRow}>
                        <TouchableOpacity
                          style={styles.checklistCheckTouch}
                          disabled={!canUpdateTask}
                          onPress={() => handleToggleChecklist(item.id, item.is_completed)}
                        >
                          <CheckSquare size={16} color={done ? '#059669' : '#94A3B8'} />
                          <Text
                            style={[styles.checklistTitle, done && styles.strikeText]}
                            numberOfLines={2}
                          >
                            {item.title}
                          </Text>
                        </TouchableOpacity>

                        {canUpdateTask ? (
                          <TouchableOpacity
                            style={styles.checklistAssignPill}
                            onPress={() => setChecklistAssigneeTarget({ itemId: item.id })}
                          >
                            <Text style={styles.checklistAssignText} numberOfLines={1}>
                              {item.assigned_to_name || 'Assign'}
                            </Text>
                          </TouchableOpacity>
                        ) : item.assigned_to_name ? (
                          <View style={styles.checklistAssignPill}>
                            <Text style={styles.checklistAssignText}>{item.assigned_to_name}</Text>
                          </View>
                        ) : null}

                        {canUpdateTask && (
                          <TouchableOpacity onPress={() => handleDeleteChecklist(item.id)}>
                            <X size={14} color="#94A3B8" />
                          </TouchableOpacity>
                        )}
                      </View>
                    );
                  })}
                </View>
              )}

              {canUpdateTask && (
                <View style={styles.addChecklistBox}>
                  <TextInput
                    style={styles.addChecklistInput}
                    placeholder="+ Add checklist item..."
                    placeholderTextColor="#94A3B8"
                    value={newChecklistText}
                    onChangeText={setNewChecklistText}
                  />
                  <TouchableOpacity
                    style={styles.checklistAssignPill}
                    onPress={() => setChecklistAssigneeTarget('new')}
                  >
                    <UserPlus size={13} color="#475569" />
                    <Text style={styles.checklistAssignText} numberOfLines={1}>
                      {availableUsers.find((u) => u.id === newChecklistAssignee)?.name || 'Assignee'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.addSmallBtn} onPress={handleAddChecklist}>
                    <Text style={styles.addSmallBtnText}>Add</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>

            {/* Dependencies Card */}
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <View style={styles.cardTitleGroup}>
                  <View style={[styles.cardIconBox, { backgroundColor: '#FFFBEB' }]}>
                    <Link2 size={14} color="#D97706" />
                  </View>
                  <Text style={styles.cardTitle}>Dependencies (FS)</Text>
                </View>
                {canUpdateTask && (
                  <TouchableOpacity onPress={() => setShowDepPicker(!showDepPicker)}>
                    <Text style={styles.linkAction}>
                      {showDepPicker ? 'Cancel' : '+ Link Blocker'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>

              {showDepPicker && (
                <View style={styles.inlineEditorBox}>
                  <Text style={styles.inlineEditorHint}>
                    Select prerequisite task that must finish before this task:
                  </Text>
                  <ScrollView style={{ maxHeight: 150 }} nestedScrollEnabled>
                    {allTasks
                      .filter((t) => t.id !== task.id)
                      .slice(0, 25)
                      .map((t) => {
                        const chosen = selectedPredId === t.id;
                        return (
                          <TouchableOpacity
                            key={t.id}
                            style={[styles.depPickRow, chosen && styles.depPickRowSelected]}
                            onPress={() => setSelectedPredId(t.id)}
                          >
                            <Text style={styles.depPickText} numberOfLines={1}>
                              #{t.task_code || t.id}: {t.title}
                            </Text>
                            {chosen && <Check size={14} color="#2878C7" />}
                          </TouchableOpacity>
                        );
                      })}
                  </ScrollView>
                  <TouchableOpacity
                    style={[styles.saveSmallBtn, !selectedPredId && { opacity: 0.5 }]}
                    disabled={!selectedPredId}
                    onPress={handleAddDepLink}
                  >
                    <Text style={styles.saveSmallBtnText}>Link Blocker</Text>
                  </TouchableOpacity>
                </View>
              )}

              <Text style={styles.depGroupHeading}>Blocked By (Predecessors)</Text>
              {(task.predecessors || []).length === 0 ? (
                <Text style={styles.emptyHint}>No prerequisite dependencies.</Text>
              ) : (
                task.predecessors?.map((p) => (
                  <View key={p.dep_id} style={styles.depItemRow}>
                    <TouchableOpacity
                      style={{ flex: 1 }}
                      onPress={() => openTaskById(p.id)}
                    >
                      <Text style={styles.depItemText} numberOfLines={1}>
                        #{p.task_code}: {p.title}
                      </Text>
                    </TouchableOpacity>
                    {canUpdateTask && (
                      <TouchableOpacity onPress={() => handleDeleteDep(p.dep_id)}>
                        <X size={14} color="#94A3B8" />
                      </TouchableOpacity>
                    )}
                  </View>
                ))
              )}

              <Text style={[styles.depGroupHeading, { marginTop: 10 }]}>
                Blocks Downstream (Successors)
              </Text>
              {(task.successors || []).length === 0 ? (
                <Text style={styles.emptyHint}>No downstream tasks blocked.</Text>
              ) : (
                task.successors?.map((s) => (
                  <TouchableOpacity
                    key={s.dep_id}
                    style={styles.depItemRow}
                    onPress={() => openTaskById(s.id)}
                  >
                    <Text style={styles.depItemText} numberOfLines={1}>
                      #{s.task_code}: {s.title}
                    </Text>
                    <ChevronRight size={14} color="#94A3B8" />
                  </TouchableOpacity>
                ))
              )}
            </View>

            {/* Comments & Activity Tabs Card */}
            <View style={styles.card}>
              <View style={styles.tabsBar}>
                <TouchableOpacity
                  style={[styles.tabBtn, activeTab === 'comments' && styles.tabBtnActive]}
                  onPress={() => setActiveTab('comments')}
                >
                  <MessageSquare
                    size={13}
                    color={activeTab === 'comments' ? '#17365D' : '#64748B'}
                  />
                  <Text
                    style={[
                      styles.tabBtnText,
                      activeTab === 'comments' && styles.tabBtnTextActive,
                    ]}
                  >
                    Comments ({task.comments?.length || 0})
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.tabBtn, activeTab === 'activity' && styles.tabBtnActive]}
                  onPress={() => setActiveTab('activity')}
                >
                  <History
                    size={13}
                    color={activeTab === 'activity' ? '#17365D' : '#64748B'}
                  />
                  <Text
                    style={[
                      styles.tabBtnText,
                      activeTab === 'activity' && styles.tabBtnTextActive,
                    ]}
                  >
                    Activity ({task.activities?.length || 0})
                  </Text>
                </TouchableOpacity>
              </View>

              {activeTab === 'comments' ? (
                <View style={styles.tabBody}>
                  {(task.comments || []).length === 0 ? (
                    <Text style={styles.emptyHint}>No comments yet. Start the conversation!</Text>
                  ) : (
                    task.comments?.map((c) => (
                      <View key={c.id} style={styles.commentCard}>
                        <View style={styles.commentHeader}>
                          <Text style={styles.commentAuthor}>{c.user_name || 'User'}</Text>
                          <Text style={styles.commentTime}>
                            {new Date(c.created_at).toLocaleString()}
                          </Text>
                        </View>
                        <Text style={styles.commentBody}>{c.comment_text}</Text>
                      </View>
                    ))
                  )}

                  <View style={styles.commentComposer}>
                    <TextInput
                      style={styles.commentInput}
                      placeholder="Write a comment..."
                      placeholderTextColor="#94A3B8"
                      value={commentText}
                      onChangeText={setCommentText}
                    />
                    <TouchableOpacity
                      style={[
                        styles.commentSendBtn,
                        (!commentText.trim() || sendingComment) && { opacity: 0.5 },
                      ]}
                      disabled={!commentText.trim() || sendingComment}
                      onPress={handleAddComment}
                    >
                      <Send size={15} color="#FFFFFF" />
                    </TouchableOpacity>
                  </View>
                </View>
              ) : (
                <View style={styles.tabBody}>
                  {(task.activities || []).length === 0 ? (
                    <Text style={styles.emptyHint}>No recorded activities.</Text>
                  ) : (
                    task.activities?.map((act) => (
                      <View key={act.id} style={styles.activityRow}>
                        <Text style={styles.activityText}>
                          <Text style={styles.activityAuthor}>{act.user_name || 'System'}: </Text>
                          {act.description}
                        </Text>
                        <Text style={styles.activityTime}>
                          {new Date(act.created_at).toLocaleString()}
                        </Text>
                      </View>
                    ))
                  )}
                </View>
              )}
            </View>
          </ScrollView>
        )}

        {/* Status Picker Modal */}
        <Modal
          visible={statusPickerOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setStatusPickerOpen(false)}
        >
          <TouchableOpacity
            style={styles.pickerOverlay}
            activeOpacity={1}
            onPress={() => setStatusPickerOpen(false)}
          >
            <View style={styles.pickerCard}>
              <Text style={styles.pickerTitle}>Update Status</Text>
              {STATUS_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={opt.value}
                  style={styles.pickerOption}
                  onPress={() => handleStatusChange(opt.value)}
                >
                  <Text style={styles.pickerOptionText}>{opt.label}</Text>
                  {task?.status === opt.value && <Check size={16} color="#2878C7" />}
                </TouchableOpacity>
              ))}
            </View>
          </TouchableOpacity>
        </Modal>

        {/* Edit Priority Picker Modal */}
        <Modal
          visible={editPriorityPickerOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setEditPriorityPickerOpen(false)}
        >
          <TouchableOpacity
            style={styles.pickerOverlay}
            activeOpacity={1}
            onPress={() => setEditPriorityPickerOpen(false)}
          >
            <View style={styles.pickerCard}>
              <Text style={styles.pickerTitle}>Select Priority</Text>
              {PRIORITY_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={opt.value}
                  style={styles.pickerOption}
                  onPress={() => {
                    setEditPriority(opt.value);
                    setEditPriorityPickerOpen(false);
                  }}
                >
                  <Text style={styles.pickerOptionText}>{opt.label}</Text>
                  {editPriority === opt.value && <Check size={16} color="#2878C7" />}
                </TouchableOpacity>
              ))}
            </View>
          </TouchableOpacity>
        </Modal>

        {/* Checklist Assignee Picker Modal */}
        <Modal
          visible={Boolean(checklistAssigneeTarget)}
          transparent
          animationType="fade"
          onRequestClose={() => setChecklistAssigneeTarget(null)}
        >
          <TouchableOpacity
            style={styles.pickerOverlay}
            activeOpacity={1}
            onPress={() => setChecklistAssigneeTarget(null)}
          >
            <View style={styles.pickerCard}>
              <Text style={styles.pickerTitle}>Assign Checklist Item</Text>
              <ScrollView style={{ maxHeight: 260 }}>
                <TouchableOpacity
                  style={styles.pickerOption}
                  onPress={() => {
                    if (checklistAssigneeTarget === 'new') {
                      setNewChecklistAssignee(null);
                      setChecklistAssigneeTarget(null);
                    } else if (checklistAssigneeTarget) {
                      handleAssignChecklistItem(checklistAssigneeTarget.itemId, null);
                    }
                  }}
                >
                  <Text style={styles.pickerOptionText}>Unassigned</Text>
                </TouchableOpacity>
                {availableUsers.map((u) => (
                  <TouchableOpacity
                    key={u.id}
                    style={styles.pickerOption}
                    onPress={() => {
                      if (checklistAssigneeTarget === 'new') {
                        setNewChecklistAssignee(u.id);
                        setChecklistAssigneeTarget(null);
                      } else if (checklistAssigneeTarget) {
                        handleAssignChecklistItem(checklistAssigneeTarget.itemId, u.id);
                      }
                    }}
                  >
                    <Text style={styles.pickerOptionText}>{u.name}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          </TouchableOpacity>
        </Modal>

        {/* Nested Sub-Task Create Modal */}
        {subtaskCreateOpen && task && (
          <TaskCreateModal
            isOpen={subtaskCreateOpen}
            onClose={() => setSubtaskCreateOpen(false)}
            parentTask={{
              id: task.id,
              task_code: task.task_code,
              title: task.title,
              project_id: task.project_id,
            }}
            defaultProjectId={task.project_id || null}
            existingTasks={allTasks}
            companyId={companyId}
            onCreated={() => {
              fetchDetail(task.id);
              onUpdated?.();
            }}
          />
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F3F6FD' },
  header: {
    backgroundColor: '#17365D',
    paddingHorizontal: 14,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  codePill: {
    backgroundColor: 'rgba(255,255,255,0.14)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  codePillText: { color: '#93C5FD', fontWeight: '800', fontSize: 11 },
  headerTitle: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  headerSubtitle: { color: '#CBD5E1', fontSize: 11, marginTop: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loadingText: { fontSize: 13, color: '#64748B', fontWeight: '600' },
  scroll: { flex: 1 },
  scrollContent: { padding: 14, gap: 12 },
  parentBreadcrumb: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  parentBreadcrumbLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  parentBreadcrumbText: { flex: 1, fontSize: 12, color: '#17365D', fontWeight: '600' },
  parentBreadcrumbCode: { fontWeight: '800', color: '#2878C7' },
  parentOpenLink: { fontSize: 12, fontWeight: '800', color: '#2878C7' },
  blockedBanner: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1.5,
    borderColor: '#EF4444',
    borderRadius: 14,
    padding: 12,
    gap: 6,
  },
  blockedBannerHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  blockedBannerTitle: { fontSize: 13, fontWeight: '800', color: '#DC2626' },
  blockedBannerDesc: { fontSize: 12, color: '#7F1D1D' },
  blockerRow: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  blockerRowText: { flex: 1, fontSize: 12, fontWeight: '600', color: '#1E293B' },
  blockerOpenLink: { fontSize: 12, fontWeight: '800', color: '#2878C7' },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 10,
  },
  statusPriorityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  statusDropdownBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  statusDropdownText: { fontSize: 12, fontWeight: '800' },
  rightPills: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badgePill: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  badgePillText: { fontSize: 11, fontWeight: '800' },
  projectPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  projectPillText: { fontSize: 11, fontWeight: '800', color: '#334155' },
  projectHoursText: { fontSize: 10.5, fontWeight: '700', color: '#059669' },
  taskTitle: { fontSize: 17, fontWeight: '800', color: '#0F172A', lineHeight: 23 },
  descBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
  },
  descText: { fontSize: 13, color: '#475569', lineHeight: 19 },
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  metaCell: {
    width: '48%',
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 9,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  metaLabel: { fontSize: 10.5, fontWeight: '700', color: '#64748B' },
  metaValue: { fontSize: 13, fontWeight: '800', color: '#0F172A', marginTop: 2 },
  metaValueOverdue: { color: '#DC2626' },
  subDivider: { paddingTop: 10, borderTopWidth: 1, borderTopColor: '#F1F5F9', gap: 6 },
  subSectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  subSectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  subSectionLabel: { fontSize: 12, fontWeight: '800', color: '#334155' },
  linkAction: { fontSize: 12, fontWeight: '800', color: '#2878C7' },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  memberChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F1F5F9',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  memberAvatar: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#17365D',
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberAvatarText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  memberChipName: { fontSize: 12, fontWeight: '600', color: '#1E293B' },
  inlineEditorBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 10,
    gap: 8,
    marginTop: 4,
  },
  inlineEditorHint: { fontSize: 11, color: '#64748B', fontWeight: '600' },
  pickUserChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  pickUserChipActive: { backgroundColor: '#17365D', borderColor: '#17365D' },
  pickUserText: { fontSize: 12, fontWeight: '600', color: '#334155' },
  pickUserTextActive: { color: '#FFFFFF' },
  saveSmallBtn: {
    backgroundColor: '#17365D',
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
  },
  saveSmallBtnText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardTitleGroup: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  cardIconBox: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 13.5, fontWeight: '800', color: '#0F172A' },
  newSubtaskBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#17365D',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  newSubtaskBtnText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' },
  emptyHint: { fontSize: 12, color: '#94A3B8', fontStyle: 'italic' },
  listGap: { gap: 8 },
  subtaskRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 10,
  },
  subtaskTopRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  subtaskCode: { fontSize: 11, fontWeight: '800', color: '#17365D' },
  subtaskTitle: { flex: 1, fontSize: 13, fontWeight: '700', color: '#0F172A' },
  strikeText: { textDecorationLine: 'line-through', color: '#94A3B8' },
  subtaskBadgesRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 5, flexWrap: 'wrap' },
  tinyBadge: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  tinyBadgeText: { fontSize: 10, fontWeight: '700' },
  subtaskDueText: { fontSize: 10.5, color: '#64748B', fontWeight: '600' },
  subtaskRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  subtaskAvatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#17365D',
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtaskAvatarText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  timeRatioText: { fontSize: 12, fontWeight: '800', color: '#334155' },
  progressTrack: { height: 7, backgroundColor: '#F1F5F9', borderRadius: 999, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: '#10B981' },
  timerControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  timerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  timerIdleDigits: { fontSize: 15, fontWeight: '800', color: '#64748B' },
  timerActiveDigits: { fontSize: 15, fontWeight: '800', color: '#059669' },
  startTimerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#059669',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  stopTimerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#DC2626',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  timerBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  logTimeToggleBtn: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  logTimeToggleText: { color: '#1D4ED8', fontSize: 12, fontWeight: '700' },
  manualLoggerBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 10,
    gap: 10,
  },
  timeEntriesList: { gap: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  timeEntryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 9,
  },
  timeEntryTitle: { fontSize: 12, fontWeight: '700', color: '#0F172A' },
  timeEntrySub: { fontSize: 10.5, color: '#64748B' },
  timeEntryMins: { fontSize: 12, fontWeight: '800', color: '#059669' },
  checklistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  checklistCheckTouch: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  checklistTitle: { flex: 1, fontSize: 12.5, fontWeight: '600', color: '#1E293B' },
  checklistAssignPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 4,
    maxWidth: 96,
  },
  checklistAssignText: { fontSize: 10.5, fontWeight: '700', color: '#475569' },
  addChecklistBox: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 4 },
  addChecklistInput: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12.5,
    color: '#0F172A',
  },
  addSmallBtn: {
    backgroundColor: '#17365D',
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  addSmallBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  depGroupHeading: { fontSize: 11, fontWeight: '800', color: '#64748B', textTransform: 'uppercase' },
  depItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  depItemText: { fontSize: 12, fontWeight: '700', color: '#1E293B' },
  depPickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  depPickRowSelected: { backgroundColor: '#EFF6FF' },
  depPickText: { flex: 1, fontSize: 12, fontWeight: '600', color: '#0F172A' },
  tabsBar: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#E2E8F0' },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabBtnActive: { borderBottomColor: '#2878C7' },
  tabBtnText: { fontSize: 12.5, fontWeight: '700', color: '#64748B' },
  tabBtnTextActive: { color: '#17365D' },
  tabBody: { gap: 10, paddingTop: 4 },
  commentCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  commentHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  commentAuthor: { fontSize: 12, fontWeight: '800', color: '#0F172A' },
  commentTime: { fontSize: 10, color: '#94A3B8' },
  commentBody: { fontSize: 12.5, color: '#334155', lineHeight: 18 },
  commentComposer: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  commentInput: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    color: '#0F172A',
  },
  commentSendBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#17365D',
    alignItems: 'center',
    justifyContent: 'center',
  },
  activityRow: {
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingBottom: 8,
    gap: 2,
  },
  activityText: { fontSize: 12, color: '#334155' },
  activityAuthor: { fontWeight: '800', color: '#0F172A' },
  activityTime: { fontSize: 10.5, color: '#94A3B8' },
  editForm: { gap: 8 },
  formLabel: { fontSize: 11, fontWeight: '800', color: '#64748B', marginTop: 4 },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: '#0F172A',
  },
  textArea: { minHeight: 74, textAlignVertical: 'top' },
  twoColRow: { flexDirection: 'row', gap: 10 },
  colHalf: { flex: 1 },
  selectBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectBoxText: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  editBtnRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  cancelEditBtn: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  cancelEditText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  saveEditBtn: {
    flex: 1,
    backgroundColor: '#17365D',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  saveEditText: { fontSize: 13, fontWeight: '800', color: '#FFFFFF' },
  pickerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.5)',
    justifyContent: 'center',
    padding: 24,
  },
  pickerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    gap: 6,
  },
  pickerTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A', marginBottom: 6 },
  pickerOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  pickerOptionText: { fontSize: 13.5, fontWeight: '600', color: '#1E293B' },
});
